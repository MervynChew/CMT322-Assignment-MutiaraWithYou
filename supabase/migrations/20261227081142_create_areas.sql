-- Areas, and which citizen follows which area (FR-15).
--
-- areas: the 11 places a citizen can follow, along the LRT line. Everyone can read the list. Only
-- the database owner can change it, with a new migration. The app keeps the same list in
-- src/lib/areas.ts, and tests/areas.test.ts checks that the two are the same.
--
-- area_subscriptions: one row means "this citizen follows this area". Each person can see, add and
-- remove only their own rows. Nobody else can see them, because they hint at where a person lives.

-- ---------- The areas ----------

create table public.areas (
  -- A short readable code, for example 'bayan-baru'. It never changes, even if the name does.
  id text primary key check (id ~ '^[a-z]+(-[a-z]+)*$' and char_length(id) <= 40),
  name text not null unique check (char_length(name) between 1 and 60),
  -- The order on screen: from the mainland, along the line, to the south of the island.
  sort_order smallint not null unique
);

comment on table public.areas is 'The areas a citizen can follow. Anyone can read them; only a migration can change them.';

insert into public.areas (id, name, sort_order) values
  ('butterworth', 'Butterworth', 1),
  ('george-town', 'George Town', 2),
  ('macallum', 'Macallum', 3),
  ('jelutong', 'Jelutong', 4),
  ('gelugor', 'Gelugor', 5),
  ('sungai-dua', 'Sungai Dua', 6),
  ('sungai-nibong', 'Sungai Nibong', 7),
  ('queensbay', 'Queensbay', 8),
  ('bayan-baru', 'Bayan Baru', 9),
  ('bayan-lepas', 'Bayan Lepas', 10),
  ('batu-maung', 'Batu Maung', 11);

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.areas enable row level security;

-- Everyone may read the list. Nobody gets insert, update or delete through the website's API.
revoke all on table public.areas from anon, authenticated;
grant select on table public.areas to anon, authenticated;

create policy "Anyone can read areas"
  on public.areas for select
  to anon, authenticated
  using (true);

-- ---------- Who follows which area ----------

create table public.area_subscriptions (
  -- The database fills this in from the login token; the app cannot send it.
  -- Deleting an account also deletes what it followed.
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Only an area from the table above. An area that people still follow cannot be deleted.
  area_id text not null references public.areas (id) on delete restrict,
  created_at timestamptz not null default now(),
  -- The two together are the key, so a person can follow an area only once.
  primary key (user_id, area_id)
);

comment on table public.area_subscriptions is 'One row: this citizen follows this area. Each person sees only their own rows.';

-- The key above finds "the areas of one person" fast. This finds "the people of one area" fast,
-- which we need when an announcement is sent to an area.
create index area_subscriptions_area_id_idx on public.area_subscriptions (area_id);

alter table public.area_subscriptions enable row level security;

-- Table rights, checked before the row rules. Guests get nothing.
-- Signed-in users may read, add and remove. When they add, they may send only the area: never the
-- user id. There is no update: following is a row, and stopping removes it.
revoke all on table public.area_subscriptions from anon, authenticated;
grant select, delete on table public.area_subscriptions to authenticated;
grant insert (area_id) on table public.area_subscriptions to authenticated;

-- "(select ...)" makes Postgres work it out once per query, not once per row.
create policy "Users can see the areas they follow"
  on public.area_subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Citizens only: an admin writes the announcements and does not follow areas.
-- The role is read from the person's own profile row, which they cannot edit.
create policy "Citizens can follow areas"
  on public.area_subscriptions for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and (select role from public.profiles where id = (select auth.uid())) = 'public'
  );

create policy "Users can stop following areas"
  on public.area_subscriptions for delete
  to authenticated
  using ((select auth.uid()) = user_id);
