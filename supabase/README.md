# Database (Supabase)

## Folders

- `migrations/`: every change to the database, as SQL files, in time order. The number at the start of each file name is the version Supabase recorded when the change was applied. Never edit a file that teammates already have: add a new migration instead.
- `tests/`: SQL tests for the database rules (Row Level Security). Each test file runs inside one transaction and rolls back, so it leaves nothing behind.

## Run a test

1. Open the Supabase dashboard, then **SQL Editor**.
2. Paste the whole test file, for example `tests/profiles_rls.sql`, and press **Run**.
3. No error means every test passed. An error that starts with `FAIL` names the rule that broke.

## Accounts and roles

Every new account gets a row in `public.profiles` with the role `public` (citizen). This happens automatically inside the database, and nobody can choose another role when they sign up. A user cannot change their own role either.

### Make someone an admin

Only someone with access to the Supabase dashboard can do this.

1. The person needs an account first. Until our sign-up page works: **Authentication**, then **Users**, then **Add user**, then **Create new user**. Enter their email and a strong password, and tick **Auto Confirm User**.
2. In the **SQL Editor**, run this with their real email:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = (select id from auth.users where email = 'their.email@example.com');
   ```

   It should say `1 row affected`. To undo it, run the same command with `'public'`.

Do this only in the dashboard. Never put a real email in a migration or anywhere in this repository, because the repository is public.

## The LRT line

The maps, the home page and the admin dashboard read the line from two tables:

- `stations`: one row per station. Its name, its place, what is nearby and its construction stage.
- `station_links`: one row per piece of line between two stations, with the curves.

An admin changes only the stage, on the dashboard. The rest is changed here, in the **SQL Editor**. The website shows it after about one minute, when you reload the page.

Places are written **longitude first, then latitude** (for Penang: 100.3, then 5.4). The database refuses a place outside Penang, so a swapped pair does not get in. Change the values in these examples before you run them.

### Move a station

The line moves with it, so this is all you need for a small move. After a big move, draw the pieces on both sides again (see "Change the line").

```sql
update public.stations
set location = extensions.st_setsrid(extensions.st_makepoint(100.3290, 5.4022), 4326)
where code = 'S18';
```

### Change the name or the places nearby

```sql
update public.stations
set name = 'New name', nearby = array['First place', 'Second place']
where code = 'S18';
```

### Change the line between two stations

Write the points in order, from `from_station` to `to_station`. The website always starts and ends the piece at the two stations, so only the points in between matter.

```sql
update public.station_links
set path = extensions.st_geomfromtext('LINESTRING(100.3290 5.4022, 100.3274 5.3998, 100.3241 5.3961)', 4326)
where from_station = 'S18' and to_station = 'S17';
```

### Add a station between two others

The order numbers go up in steps of 10, so there is room in between. This puts S99 between S18 (50) and S17 (60):

```sql
insert into public.stations (code, name, sort_order, location)
values ('S99', 'New station', 55, extensions.st_setsrid(extensions.st_makepoint(100.3265, 5.3988), 4326));

update public.station_links
set to_station = 'S99', path = extensions.st_geomfromtext('LINESTRING(100.3290 5.4022, 100.3274 5.3998, 100.3265 5.3988)', 4326)
where from_station = 'S18' and to_station = 'S17';

insert into public.station_links (sort_order, from_station, to_station, route, path)
values (55, 'S99', 'S17', 'main', extensions.st_geomfromtext('LINESTRING(100.3265 5.3988, 100.3247 5.3969, 100.3241 5.3961)', 4326));
```

The wide diagram on the home page is drawn by hand, so also give the new station a spot in `WIDE` in `src/components/modules/dashboard/station-line.tsx`. Until then it only leaves that station out.
