-- Tests for roadblocks, their drawn road lines, and the function publish_post
-- (migrations create_roadblocks and roadblock_phases).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users, announcements and roadblocks never stay in the database.
--
-- Who we test: a guest, citizen A, citizen B, admin D before the 6-digit code (aal1) and after it (aal2).

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

-- What the tests send, kept in two settings for this transaction: one good announcement, and one
-- good roadblock with two drawn lines and a detour. Map points are longitude first, then latitude.
select set_config('test.news', '[{"title": "RB test notice", "body": "Lanes close for piling works.",
  "priority": "info", "area_ids": ["jelutong"]}]', true);
select set_config('test.road', '{
  "road": "RB test: Jalan Satu", "area_id": "jelutong",
  "pin": {"type": "Point", "coordinates": [100.3262, 5.388]},
  "closure": "full", "modes": ["car", "motorcycle"], "radius_m": 250, "status": "active",
  "start_date": "2027-01-05", "end_date": "2027-02-05", "closes_at": null, "reopens_at": null,
  "phase_index": 2, "description": "Piling works.", "detour_note": "Use Jalan Dua.",
  "detour_path": {"type": "LineString", "coordinates": [[100.325, 5.387], [100.327, 5.389]]},
  "detour_roads": ["Jalan Dua", "Jalan Tiga"], "photo": 1,
  "segments": [
    {"kind": "full", "road": "Jalan Satu", "path": {"type": "LineString", "coordinates": [[100.326, 5.388], [100.3265, 5.3885]]}, "modes": ["car"]},
    {"kind": "partial", "road": "Lorong Satu", "path": {"type": "LineString", "coordinates": [[100.3265, 5.3885], [100.327, 5.388]]}}
  ]}', true);

-- ===== Admin D after two-step sign-in (aal2) =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 1. One post saves its announcement and its roadblocks, with every field and line as sent.
do $$
declare
  good jsonb := current_setting('test.road')::jsonb;
  plain jsonb := good - 'segments' || '{"road": "RB test: Jalan Dua", "closure": "partial", "status": "scheduled",
    "closes_at": "22:00", "reopens_at": "06:00", "detour_path": null, "detour_roads": []}';
begin
  perform public.publish_post(current_setting('test.news')::jsonb, jsonb_build_array(
    jsonb_build_object('kind', 'add', 'roadblock', good),
    jsonb_build_object('kind', 'add', 'roadblock', plain)));

  if not exists (select 1 from public.announcements where title = 'RB test notice' and area_ids = array['jelutong']) then
    raise exception 'FAIL 1a: the announcement was not saved';
  end if;
  if not exists (
    select 1 from public.roadblocks
    where road = 'RB test: Jalan Satu' and area_id = 'jelutong' and closure = 'full' and modes = array['car', 'motorcycle']
      and radius_m = 250 and status = 'active' and start_date = '2027-01-05' and end_date = '2027-02-05'
      and closes_at is null and phase_index = 2 and description = 'Piling works.' and detour_note = 'Use Jalan Dua.'
      and detour_roads = array['Jalan Dua', 'Jalan Tiga'] and photo = 1 and archive_reason is null
      and extensions.st_x(pin) = 100.3262 and extensions.st_y(pin) = 5.388
      and extensions.st_astext(detour_path) = 'LINESTRING(100.325 5.387,100.327 5.389)'
  ) then
    raise exception 'FAIL 1b: the roadblock was not saved as sent';
  end if;
  if (select string_agg(s.kind || ':' || s.road || ':' || coalesce(s.modes::text, '-') || ':' || extensions.st_npoints(s.path), ' | ' order by s.sort_order)
      from public.roadblock_segments s join public.roadblocks r on r.id = s.roadblock_id
      where r.road = 'RB test: Jalan Satu')
     is distinct from 'full:Jalan Satu:{car}:2 | partial:Lorong Satu:-:2' then
    raise exception 'FAIL 1c: the drawn lines were not saved as sent, in order';
  end if;
  if not exists (
    select 1 from public.roadblocks
    where road = 'RB test: Jalan Dua' and closes_at = '22:00' and reopens_at = '06:00' and detour_path is null
  ) then
    raise exception 'FAIL 1d: a roadblock with daily hours and no lines was not saved';
  end if;
end $$;

-- 2. The app reads shapes as GeoJSON: longitude first.
do $$
begin
  if (select to_json(r) #>> '{pin,coordinates}' from (select pin from public.roadblocks where road = 'RB test: Jalan Satu') r)
     is distinct from '[100.3262,5.388]' then
    raise exception 'FAIL 2: the pin is not given out as GeoJSON, longitude first';
  end if;
end $$;

-- 3. All or nothing: one bad roadblock stops the whole post.
do $$
declare good jsonb := current_setting('test.road')::jsonb;
begin
  begin
    perform public.publish_post(
      '[{"title": "RB test half post", "body": "This must not be saved.", "priority": "info", "area_ids": []}]',
      jsonb_build_array(
        jsonb_build_object('kind', 'add', 'roadblock', good || '{"road": "RB test: good one"}'),
        jsonb_build_object('kind', 'add', 'roadblock', good || '{"road": "RB test: bad one", "area_id": "kuala-lumpur"}')));
    raise exception 'FAIL 3a: a post with an unknown area was saved';
  exception when foreign_key_violation then null; -- expected
  end;
  if exists (select 1 from public.announcements where title = 'RB test half post')
     or exists (select 1 from public.roadblocks where road = 'RB test: good one') then
    raise exception 'FAIL 3b: half of a post was saved';
  end if;
end $$;

-- 4. A post may have only roadblocks, but never nothing at all.
do $$
declare
  news text;
  nothing text;
  one_road jsonb := jsonb_build_array(jsonb_build_object('kind', 'add', 'roadblock',
    current_setting('test.road')::jsonb || '{"road": "RB test: no notice"}'));
begin
  begin
    perform public.publish_post('[]', one_road);
    if not exists (select 1 from public.roadblocks where road = 'RB test: no notice') then
      raise exception 'FAIL 4a: a roadblock without an announcement was not saved';
    end if;
    raise exception 'undo' using errcode = 'ZZ001'; -- the next tests must not find this roadblock
  exception when sqlstate 'ZZ001' then null;
  end;

  -- The list of announcements may be empty, but it must be a list.
  foreach news in array array['{}', '"none"', null] loop
    begin
      perform public.publish_post(news::jsonb, one_road);
      raise exception 'FAIL 4b: a post without a list of announcements was saved (%)', news;
    exception when check_violation then null; -- expected
    end;
  end loop;

  foreach nothing in array array['[]', null] loop
    begin
      perform public.publish_post('[]', nothing::jsonb);
      raise exception 'FAIL 4c: an empty post was saved (%)', nothing;
    exception when check_violation then null; -- expected
    end;
  end loop;
end $$;

-- 5. Wrong details are refused. Each line below changes one thing in the good roadblock.
do $$
declare bad record;
begin
  for bad in
    select * from (values
      ('a pin outside Penang', '{"pin": {"type": "Point", "coordinates": [101.69, 3.14]}}'),
      ('latitude and longitude swapped', '{"pin": {"type": "Point", "coordinates": [5.388, 100.3262]}}'),
      ('no pin', '{"pin": null}'),
      ('an empty road name', '{"road": ""}'),
      ('an unknown kind of traffic', '{"modes": ["car", "boat"]}'),
      ('the same traffic twice', '{"modes": ["car", "car"]}'),
      ('an empty value in the traffic list', '{"modes": ["car", null]}'),
      ('nobody blocked', '{"modes": []}'),
      ('an unknown closure', '{"closure": "half"}'),
      ('an unknown status', '{"status": "paused"}'),
      ('the end before the start', '{"end_date": "2027-01-04"}'),
      ('a zone that is too small', '{"radius_m": 49}'),
      ('a zone that is too big', '{"radius_m": 1001}'),
      ('a closing time but no opening time', '{"closes_at": "22:00"}'),
      ('a phase that does not exist', '{"phase_index": 5}'),
      ('no reason for the closure', '{"description": " "}'),
      ('no description at all', '{"description": null}'),
      ('a detour outside Penang', '{"detour_path": {"type": "LineString", "coordinates": [[100.32, 5.38], [101.69, 3.14]]}}'),
      ('detour roads but no detour', '{"detour_path": null}'),
      ('a line outside Penang', '{"segments": [{"kind": "full", "road": "X", "path": {"type": "LineString", "coordinates": [[100.32, 5.38], [101.69, 3.14]]}}]}'),
      ('an unknown kind of line', '{"segments": [{"kind": "half", "road": "X", "path": {"type": "LineString", "coordinates": [[100.32, 5.38], [100.33, 5.38]]}}]}'),
      ('a line with unknown traffic', '{"segments": [{"kind": "full", "road": "X", "path": {"type": "LineString", "coordinates": [[100.32, 5.38], [100.33, 5.38]]}, "modes": ["boat"]}]}'),
      ('a line with no shape', '{"segments": [{"kind": "full", "road": "X"}]}')
    ) as v (what, patch)
  loop
    begin
      perform public.publish_post(current_setting('test.news')::jsonb, jsonb_build_array(
        jsonb_build_object('kind', 'add', 'roadblock', current_setting('test.road')::jsonb || bad.patch::jsonb)));
      raise exception 'FAIL 5: saved with %', bad.what;
    exception when check_violation or not_null_violation then null; -- expected
    end;
  end loop;

  begin
    perform public.publish_post(current_setting('test.news')::jsonb, jsonb_build_array(
      jsonb_build_object('kind', 'explode', 'roadblock', current_setting('test.road')::jsonb)));
    raise exception 'FAIL 5: an unknown kind of change was accepted';
  exception when check_violation then null; -- expected
  end;
end $$;

-- 6. Edit: the new details replace the old ones, and so do the drawn lines.
do $$
declare
  target uuid := (select id from public.roadblocks where road = 'RB test: Jalan Satu');
begin
  perform public.publish_post(current_setting('test.news')::jsonb, jsonb_build_array(jsonb_build_object(
    'kind', 'edit', 'id', target, 'roadblock', current_setting('test.road')::jsonb || '{"radius_m": 400,
      "segments": [{"kind": "partial", "road": "Only line", "path": {"type": "LineString", "coordinates": [[100.326, 5.388], [100.327, 5.389]]}}]}')));
  if (select radius_m from public.roadblocks where id = target) <> 400
     or (select array_agg(road) from public.roadblock_segments where roadblock_id = target) is distinct from array['Only line'] then
    raise exception 'FAIL 6: the edit did not replace the details and the lines';
  end if;
end $$;

-- 7. Remove: it leaves the public map but stays saved, with who did it (filled in by the database).
do $$
declare
  target uuid := (select id from public.roadblocks where road = 'RB test: Jalan Satu');
begin
  perform public.publish_post(current_setting('test.news')::jsonb,
    jsonb_build_array(jsonb_build_object('kind', 'remove', 'id', target)));
  if not exists (
    select 1 from public.roadblocks
    where id = target and archive_reason = 'removed' and archived_at is not null and archived_by_name = 'Admin D' and radius_m = 400
  ) then
    raise exception 'FAIL 7: the removed roadblock was not kept with who removed it';
  end if;
end $$;

-- 8. Done: only when the works are completed.
do $$
declare
  target uuid := (select id from public.roadblocks where road = 'RB test: Jalan Dua');
  good jsonb := current_setting('test.road')::jsonb || '{"road": "RB test: Jalan Dua"}';
begin
  begin
    perform public.publish_post(current_setting('test.news')::jsonb,
      jsonb_build_array(jsonb_build_object('kind', 'done', 'id', target, 'roadblock', good)));
    raise exception 'FAIL 8a: works that are still active were marked done';
  exception when check_violation then null; -- expected
  end;
  perform public.publish_post(current_setting('test.news')::jsonb, jsonb_build_array(jsonb_build_object(
    'kind', 'done', 'id', target, 'roadblock', good || '{"status": "completed", "phase_index": 4}')));
  if not exists (select 1 from public.roadblocks where id = target and archive_reason = 'done' and status = 'completed') then
    raise exception 'FAIL 8b: the finished roadblock was not kept as done';
  end if;
end $$;

-- 9. A change to a roadblock that is not where the admin thinks it is (another admin was faster)
--    stops the whole post, with its own error code (P0002).
do $$
declare
  past uuid := (select id from public.roadblocks where road = 'RB test: Jalan Satu');
  change jsonb;
begin
  foreach change in array array[
    jsonb_build_object('kind', 'edit', 'id', past, 'roadblock', current_setting('test.road')::jsonb),
    jsonb_build_object('kind', 'remove', 'id', past),
    jsonb_build_object('kind', 'remove', 'id', gen_random_uuid()),
    jsonb_build_object('kind', 'remove')
  ] loop
    begin
      perform public.publish_post(current_setting('test.news')::jsonb, jsonb_build_array(change));
      raise exception 'FAIL 9: changed a roadblock that is not on the map: %', change ->> 'kind';
    exception when no_data_found then null; -- expected
    end;
  end loop;
end $$;

-- 10. Restore: it is back on the public map, and only once.
do $$
declare
  target uuid := (select id from public.roadblocks where road = 'RB test: Jalan Satu');
  change jsonb := jsonb_build_array(jsonb_build_object('kind', 'restore', 'id', target, 'roadblock', current_setting('test.road')::jsonb));
begin
  perform public.publish_post(current_setting('test.news')::jsonb, change);
  if not exists (
    select 1 from public.roadblocks where id = target and archive_reason is null and archived_at is null and archived_by_name is null
  ) then
    raise exception 'FAIL 10a: the roadblock did not come back';
  end if;
  begin
    perform public.publish_post(current_setting('test.news')::jsonb, change);
    raise exception 'FAIL 10b: a roadblock already on the map was restored again';
  exception when no_data_found then null; -- expected
  end;
end $$;

-- 11. Nobody deletes a roadblock, and nobody writes the columns the database fills in.
do $$
declare
  statement text;
begin
  foreach statement in array array[
    'delete from public.roadblocks',
    'update public.roadblocks set archived_by_name = ''Someone else''',
    'update public.roadblocks set created_by = null',
    'update public.roadblocks set updated_at = ''2020-01-01''',
    'update public.roadblock_segments set road = ''Renamed'''
  ] loop
    begin
      execute statement;
      raise exception 'FAIL 11: the admin was allowed to run: %', statement;
    exception when insufficient_privilege then null; -- expected: permission denied
    end;
  end loop;
end $$;

-- ===== People who may not post: "Jalan Satu" is on the map now, "Jalan Dua" is a past one =====

-- 12. Admin D before the 6-digit code (aal1), citizen A and citizen B: they see the public map only,
--     and cannot change anything, through the function or directly.
do $$
declare
  who record;
  changed int;
begin
  for who in
    select * from (values
      ('admin D without the code', '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1"}'),
      ('citizen A', '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal1"}'),
      ('citizen B', '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal2"}')
    ) as v (name, claims)
  loop
    perform set_config('request.jwt.claims', who.claims, true);

    if (select array_agg(road) from public.roadblocks where road like 'RB test:%') is distinct from array['RB test: Jalan Satu'] then
      raise exception 'FAIL 12a: % does not see exactly the public map', who.name;
    end if;
    if exists (select 1 from public.roadblock_segments s where not exists (select 1 from public.roadblocks r where r.id = s.roadblock_id)) then
      raise exception 'FAIL 12b: % sees the lines of a past roadblock', who.name;
    end if;

    begin
      perform public.publish_post(current_setting('test.news')::jsonb,
        jsonb_build_array(jsonb_build_object('kind', 'add', 'roadblock', current_setting('test.road')::jsonb)));
      raise exception 'FAIL 12c: % published a post', who.name;
    exception when insufficient_privilege then null; -- expected
    end;

    begin
      insert into public.roadblocks (road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, phase_index, description)
      values ('RB test: direct', 'jelutong', extensions.st_setsrid(extensions.st_makepoint(100.32, 5.38), 4326), 'full', '{car}', 100, 'active', '2027-01-01', '2027-01-02', 0, 'Test');
      raise exception 'FAIL 12d: % added a roadblock directly', who.name;
    exception when insufficient_privilege then null; -- expected: refused by the row rules
    end;

    begin
      insert into public.roadblock_segments (roadblock_id, sort_order, kind, road, path)
      select id, 99, 'full', 'Drawn by someone', extensions.st_setsrid(extensions.st_makeline(extensions.st_makepoint(100.32, 5.38), extensions.st_makepoint(100.33, 5.38)), 4326)
      from public.roadblocks where road = 'RB test: Jalan Satu';
      raise exception 'FAIL 12e: % drew a line directly', who.name;
    exception when insufficient_privilege then null; -- expected
    end;

    update public.roadblocks set archive_reason = 'removed' where road = 'RB test: Jalan Satu';
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'FAIL 12f: % took a roadblock off the map', who.name; end if;

    delete from public.roadblock_segments;
    get diagnostics changed = row_count;
    if changed <> 0 then raise exception 'FAIL 12g: % deleted drawn lines', who.name; end if;
  end loop;
end $$;

-- 13. A guest: sees the public map and its lines, and has no other right at all.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
do $$
declare
  statement text;
begin
  if (select array_agg(road) from public.roadblocks where road like 'RB test:%') is distinct from array['RB test: Jalan Satu'] then
    raise exception 'FAIL 13a: a guest does not see exactly the public map';
  end if;
  if (select count(*) from public.roadblock_segments s join public.roadblocks r on r.id = s.roadblock_id where r.road = 'RB test: Jalan Satu') <> 2 then
    raise exception 'FAIL 13b: a guest does not see the drawn lines';
  end if;
  foreach statement in array array[
    'select public.publish_post(''[]'', ''[]'')',
    'select created_by from public.roadblocks',
    'insert into public.roadblocks (road) values (''RB test: guest'')',
    'update public.roadblocks set archive_reason = ''removed''',
    'delete from public.roadblocks',
    'insert into public.roadblock_segments (road) values (''RB test: guest'')',
    'delete from public.roadblock_segments'
  ] loop
    begin
      execute statement;
      raise exception 'FAIL 13c: a guest was allowed to run: %', statement;
    exception when insufficient_privilege then null; -- expected: permission denied
    end;
  end loop;
end $$;

-- 14. As the database owner: the database recorded who made each roadblock.
reset role;
do $$
begin
  if exists (
    select 1 from public.roadblocks
    where road like 'RB test:%' and created_by is distinct from 'dddddddd-0000-4000-8000-000000000004'
  ) then
    raise exception 'FAIL 14: the database did not record who made the roadblock';
  end if;
end $$;

rollback;
