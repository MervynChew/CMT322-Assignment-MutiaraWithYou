-- Tests for public.stations and public.station_links
-- (migrations create_stations, station_stages and station_places_and_line).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users and the test stages never stay in the database.
--
-- Who we test: a guest, citizen A, citizen B, and admin D before the 6-digit code (aal1) and after it (aal2).

begin;

-- Two citizens and one admin, created the way a sign-up creates them.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

-- Start from a known value, whatever the real admins have entered. The rollback puts theirs back.
update public.stations set stage = 0 where code = 'S18';

-- ===== A guest (not signed in) =====
set local role anon;

-- 1. A guest can read all 22 stations and their stage.
do $$
begin
  if (select count(*) from public.stations) <> 22
     or (select stage from public.stations where code = 'S18') is distinct from 0 then
    raise exception 'FAIL 1: a guest does not see the 22 stations with their stage';
  end if;
  -- And where they are, longitude first, with the 21 pieces of line between them.
  if (select to_json(s) #>> '{location,coordinates}' from (select location from public.stations where code = 'S18') s)
       is distinct from '[100.329001,5.402163]'
     or (select count(*) from public.station_links) <> 21 then
    raise exception 'FAIL 1: a guest does not see where the stations and the line are';
  end if;
end $$;

-- 2. A guest cannot change, add or delete a station, or see who changed one.
do $$
declare statement text;
begin
  foreach statement in array array[
    'update public.stations set stage = 4 where code = ''S18''',
    'insert into public.stations (code, name) values (''S99'', ''Fake'')',
    'delete from public.stations where code = ''S18''',
    'update public.stations set location = null',
    'update public.station_links set path = null',
    'insert into public.station_links (sort_order) values (99)',
    'delete from public.station_links',
    'select updated_by from public.stations'
  ] loop
    begin
      execute statement;
      raise exception 'FAIL 2: a guest was allowed to run: %', statement;
    exception when insufficient_privilege then null; -- expected: permission denied
    end;
  end loop;
end $$;
reset role;

-- ===== People who are signed in but may not update a station =====
-- Citizens A and B even claim "aal2", and the admin has typed only the password (aal1).
set local role authenticated;
do $$
declare who record; statement text; changed int;
begin
  for who in select * from (values
      ('citizen A', '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}'),
      ('citizen B', '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2"}'),
      ('an admin before the 6-digit code', '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1"}')
    ) as t (name, claims)
  loop
    perform set_config('request.jwt.claims', who.claims, true);

    -- 3. They can read the stations and the line, like everyone.
    if (select count(location) from public.stations) <> 22 or (select count(path) from public.station_links) <> 21 then
      raise exception 'FAIL 3: % does not see the 22 stations and the line', who.name;
    end if;

    -- 4. Their update changes nothing: the row rule hides every row from an update.
    update public.stations set stage = 4;
    get diagnostics changed = row_count;
    if changed <> 0 then
      raise exception 'FAIL 4: % changed % stations', who.name, changed;
    end if;

    -- 5. They cannot add or delete a station, or see who changed one.
    foreach statement in array array[
      'insert into public.stations (code, name) values (''S99'', ''Fake'')',
      'delete from public.stations where code = ''S18''',
      'update public.stations set location = null',
      'update public.station_links set path = null',
      'insert into public.station_links (sort_order) values (99)',
      'delete from public.station_links',
      'select updated_by from public.stations'
    ] loop
      begin
        execute statement;
        raise exception 'FAIL 5: % was allowed to run: %', who.name, statement;
      exception when insufficient_privilege then null; -- expected: permission denied
      end;
    end loop;
  end loop;
end $$;

-- ===== Admin D after two-step sign-in (aal2) =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 6. The admin can update one station, and the database writes the time.
do $$
declare changed int;
begin
  update public.stations set stage = 1 where code = 'S18';
  get diagnostics changed = row_count;
  if changed <> 1 or not exists (
    select 1 from public.stations where code = 'S18' and stage = 1 and updated_at = now()
  ) then
    raise exception 'FAIL 6: the admin could not update a station, or the time was not saved';
  end if;
end $$;

-- 7. Even the admin cannot rename, move, add or delete a station, change the line, or write the time or
--    the person by hand.
do $$
declare statement text;
begin
  foreach statement in array array[
    'update public.stations set name = ''Hacked'' where code = ''S18''',
    'update public.stations set code = ''S98'' where code = ''S18''',
    'update public.stations set location = null where code = ''S18''',
    'update public.stations set sort_order = 99 where code = ''S18''',
    'update public.stations set nearby = ''{Hacked}'' where code = ''S18''',
    'update public.stations set interchange = true, depot = true, provisional = true, opening_unknown = true',
    'update public.station_links set path = null',
    'insert into public.station_links (sort_order) values (99)',
    'delete from public.station_links',
    'update public.stations set updated_at = ''2020-01-01'' where code = ''S18''',
    'update public.stations set updated_by = null where code = ''S18''',
    'insert into public.stations (code, name) values (''S99'', ''Fake'')',
    'delete from public.stations where code = ''S18''',
    'select updated_by from public.stations'
  ] loop
    begin
      execute statement;
      raise exception 'FAIL 7: the admin was allowed to run: %', statement;
    exception when insufficient_privilege then null; -- expected: permission denied
    end;
  end loop;
end $$;

-- 8. A stage that does not exist is refused.
do $$
declare bad int;
begin
  foreach bad in array array[-1, 6] loop
    begin
      update public.stations set stage = bad where code = 'S18';
      raise exception 'FAIL 8: the database accepted stage %', bad;
    exception when check_violation then null; -- expected
    end;
  end loop;
end $$;

-- 9. Every stage from the first one (0) to Completed (5), and taking the update away again, are fine.
do $$
begin
  for s in 0..5 loop
    update public.stations set stage = s where code = 'S18';
  end loop;
  update public.stations set stage = null where code = 'S18';
  if exists (select 1 from public.stations where code = 'S18' and stage is not null) then
    raise exception 'FAIL 9: the admin could not take the update away';
  end if;
  update public.stations set stage = 1 where code = 'S18';
end $$;

-- Back to the database owner, to check what really happened.
reset role;

-- 10. The database recorded who changed the station.
do $$
begin
  if (select updated_by from public.stations where code = 'S18') is distinct from 'dddddddd-0000-4000-8000-000000000004'::uuid then
    raise exception 'FAIL 10: the database did not record who changed the station';
  end if;
end $$;

-- 11. Deleting that admin's account keeps the stage and its date; only the link to the person goes.
do $$
begin
  perform set_config('request.jwt.claims', '', true);
  -- A date in the past, to notice if the delete changes it.
  update public.stations set updated_at = '2026-01-02 03:04:05+00' where code = 'S18';
  delete from auth.users where id = 'dddddddd-0000-4000-8000-000000000004';
  if not exists (
    select 1 from public.stations
    where code = 'S18' and stage = 1 and updated_by is null and updated_at = '2026-01-02 03:04:05+00'
  ) then
    raise exception 'FAIL 11: deleting an admin changed the station';
  end if;
end $$;

-- 12. The database owner moves a station: the date of its stage stays the same, because the stage did not change.
do $$
begin
  update public.stations
  set location = extensions.st_setsrid(extensions.st_makepoint(100.3291, 5.4022), 4326), name = 'Bandar Sri Pinang (new)'
  where code = 'S18';
  if (select updated_at from public.stations where code = 'S18') is distinct from '2026-01-02 03:04:05+00'::timestamptz then
    raise exception 'FAIL 12: moving a station made its stage look newly updated';
  end if;
end $$;

-- 13. Places and pieces of line that cannot be right are refused, even for the database owner.
do $$
declare statement text;
begin
  foreach statement in array array[
    -- latitude and longitude swapped
    'update public.stations set location = extensions.st_setsrid(extensions.st_makepoint(5.4022, 100.3291), 4326) where code = ''S18''',
    'update public.stations set location = null where code = ''S18''',
    'update public.stations set sort_order = null where code = ''S18''',
    'update public.stations set nearby = array[''KTM'', null] where code = ''S18''',
    'update public.station_links set path = extensions.st_geomfromtext(''LINESTRING(5.4 100.3, 5.5 100.4)'', 4326) where sort_order = 10',
    'update public.station_links set route = ''monorail'' where sort_order = 10',
    'update public.station_links set to_station = from_station where sort_order = 10',
    'update public.station_links set to_station = ''S99'' where sort_order = 10',
    'delete from public.stations where code = ''S18''' -- the line still goes there
  ] loop
    begin
      execute statement;
      raise exception 'FAIL 13: the database accepted: %', statement;
    exception when check_violation or not_null_violation or foreign_key_violation then null; -- expected
    end;
  end loop;
end $$;

rollback;
