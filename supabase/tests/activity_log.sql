-- Tests for the log behind "Recent activity" on the admin dashboard (migration create_activity_log).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end, so nothing stays in the
-- database. The live log has real lines, so we only look at the lines of our test people.
--
-- Who we test: a guest, citizen A, and two admins (D and E), with and without the 6-digit code.

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Log Test D"}'),
  ('eeeeeeee-0000-4000-8000-000000000005', 'admin-e@rls-test.invalid', '{"full_name": "Log Test E"}');
update public.profiles set role = 'admin' where id in ('dddddddd-0000-4000-8000-000000000004', 'eeeeeeee-0000-4000-8000-000000000005');

create function pg_temp.a() returns uuid language sql as $$ select 'aaaaaaaa-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.d() returns uuid language sql as $$ select 'dddddddd-0000-4000-8000-000000000004'::uuid $$;
create function pg_temp.e() returns uuid language sql as $$ select 'eeeeeeee-0000-4000-8000-000000000005'::uuid $$;

-- Runs one command as a signed-in person, as the website does. aal2 = typed the 6-digit code.
create function pg_temp.run(who uuid, level text, command text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true);
  set local role authenticated;
  execute command;
  reset role;
  perform set_config('request.jwt.claims', '', true); -- nobody is signed in any more
end $$;

-- A change of a roadblock, sent as the Post tab sends it.
create function pg_temp.post(who uuid, kind text, extra jsonb default '{}') returns void language plpgsql as $$
declare
  target uuid := (select id from public.roadblocks where road like 'Log test road%');
  road jsonb := '{"road": "Log test road", "area_id": "jelutong", "pin": {"type": "Point", "coordinates": [100.3262, 5.388]},
    "closure": "full", "modes": ["car"], "radius_m": 250, "status": "active", "start_date": "2026-12-01", "end_date": "2027-12-01",
    "phase_index": 1, "description": "Piling works.", "detour_note": "", "detour_roads": [], "photo": 1, "segments": []}';
begin
  perform pg_temp.run(who, 'aal2', format('select public.publish_post(''[]'', %L::jsonb)',
    jsonb_build_array(jsonb_build_object('kind', kind, 'id', target, 'roadblock', road || extra))));
end $$;

-- The lines of our test people that we have not looked at yet, oldest first.
create temp table seen as select coalesce(max(id), 0) as last_id from public.activity_log;
create function pg_temp.news() returns text language plpgsql as $$
declare lines text;
begin
  select string_agg(l.subject || ' ' || l.action || ': ' || l.title || coalesce(' (' || l.stage || ')', '') || ', ' || l.admin_name, ' | ' order by l.id) into lines
  from public.activity_log l, seen where l.id > seen.last_id and l.admin_name like 'Log Test%';
  update seen set last_id = (select coalesce(max(id), 0) from public.activity_log);
  return coalesce(lines, 'nothing');
end $$;
create function pg_temp.must_be(rule text, got text, wanted text) returns void language plpgsql as $$
begin
  if got is distinct from wanted then raise exception 'FAIL %: got "%", wanted "%"', rule, got, wanted; end if;
end $$;

-- ===== What is written =====

-- 1. Everything an admin can do with a roadblock gives one line, with the name of that admin.
select pg_temp.post(pg_temp.d(), 'add');
select pg_temp.must_be('1a', pg_temp.news(), 'roadblock added: Log test road, Log Test D');
select pg_temp.post(pg_temp.e(), 'edit', '{"radius_m": 400}');
select pg_temp.must_be('1b', pg_temp.news(), 'roadblock edited: Log test road, Log Test E');
select pg_temp.post(pg_temp.d(), 'done', '{"status": "completed"}');
select pg_temp.must_be('1c', pg_temp.news(), 'roadblock done: Log test road, Log Test D');
select pg_temp.post(pg_temp.e(), 'restore');
select pg_temp.must_be('1d', pg_temp.news(), 'roadblock restored: Log test road, Log Test E');
select pg_temp.post(pg_temp.d(), 'remove');
select pg_temp.must_be('1e', pg_temp.news(), 'roadblock removed: Log test road, Log Test D');
select pg_temp.post(pg_temp.d(), 'restore', '{"road": "Log test road 2"}');
select pg_temp.must_be('1f', pg_temp.news(), 'roadblock restored: Log test road 2, Log Test D');

-- 2. An announcement: published, edited, deleted. The line stays after the announcement is gone.
select pg_temp.run(pg_temp.d(), 'aal2', $$insert into public.announcements (title, body, priority) values ('Log test notice', 'Lanes close for piling works.', 'info')$$);
select pg_temp.must_be('2a', pg_temp.news(), 'announcement published: Log test notice, Log Test D');
select pg_temp.run(pg_temp.e(), 'aal2', $$update public.announcements set title = 'Log test notice 2' where title = 'Log test notice'$$);
select pg_temp.must_be('2b', pg_temp.news(), 'announcement edited: Log test notice 2, Log Test E');
select pg_temp.run(pg_temp.e(), 'aal2', $$update public.announcements set title = 'Log test notice 2' where title = 'Log test notice 2'$$);
select pg_temp.must_be('2c (saved without a change)', pg_temp.news(), 'nothing');
select pg_temp.run(pg_temp.e(), 'aal2', $$delete from public.announcements where title = 'Log test notice 2'$$);
select pg_temp.must_be('2d', pg_temp.news(), 'announcement deleted: Log test notice 2, Log Test E');

-- 3. A station: the new stage is in the line. The same stage again is no change.
update public.stations set stage = null where code = (select min(code) from public.stations);
select pg_temp.must_be('3a (the owner of the database is not an admin at work)', pg_temp.news(), 'nothing');
select pg_temp.run(pg_temp.d(), 'aal2', $$update public.stations set stage = 1 where code = (select min(code) from public.stations)$$);
select pg_temp.must_be('3b', pg_temp.news(), (select 'station stage: ' || name || ' (1), Log Test D' from public.stations where code = (select min(code) from public.stations)));
select pg_temp.run(pg_temp.e(), 'aal2', $$update public.stations set stage = 1 where code = (select min(code) from public.stations)$$);
select pg_temp.must_be('3c', pg_temp.news(), 'nothing');
select pg_temp.run(pg_temp.e(), 'aal2', $$update public.stations set stage = null where code = (select min(code) from public.stations)$$);
select pg_temp.must_be('3d', pg_temp.news(), (select 'station cleared: ' || name || ', Log Test E' from public.stations where code = (select min(code) from public.stations)));

-- 4. One post with an announcement and a roadblock gives two lines.
select pg_temp.run(pg_temp.d(), 'aal2', format('select public.publish_post(%L::jsonb, %L::jsonb)',
  '[{"title": "Log test: from a post", "body": "Two roads close on Monday.", "priority": "info", "area_ids": ["jelutong"]}]',
  (select jsonb_build_array(jsonb_build_object('kind', 'remove', 'id', id)) from public.roadblocks where road = 'Log test road 2')));
select pg_temp.must_be('4', pg_temp.news(), 'announcement published: Log test: from a post, Log Test D | roadblock removed: Log test road 2, Log Test D');

-- 5. A post that fails halfway saves nothing, so it also writes no line.
do $$
begin
  perform pg_temp.run(pg_temp.d(), 'aal2', format('select public.publish_post(%L::jsonb, %L::jsonb)',
    '[{"title": "Log test: fails", "body": "This post has a mistake.", "priority": "info", "area_ids": ["jelutong"]}]',
    '[{"kind": "remove", "id": "99999999-0000-4000-8000-000000000009"}]'));
  raise exception 'FAIL 5a: a post about an unknown roadblock was saved';
exception when no_data_found then null; -- expected
end $$;
select pg_temp.must_be('5b', pg_temp.news(), 'nothing');

-- 6. A citizen cannot change anything, so there is no line either.
select pg_temp.run(pg_temp.a(), 'aal1', $$update public.announcements set title = 'Hacked by a citizen'$$);
select pg_temp.must_be('6', (select count(*)::text from public.activity_log where title = 'Hacked by a citizen'), '0');

-- ===== Who may read it =====

-- 7. Only an admin who typed the 6-digit code sees the lines.
create function pg_temp.lines_for(who uuid, level text) returns text language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true);
  set local role authenticated;
  select count(id) into n from public.activity_log;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return case when n = 0 then 'none' when n = (select count(*) from public.activity_log) then 'all' else n::text end;
end $$;
select pg_temp.must_be('7a (a citizen)', pg_temp.lines_for(pg_temp.a(), 'aal1'), 'none');
select pg_temp.must_be('7b (a citizen with a 6-digit code)', pg_temp.lines_for(pg_temp.a(), 'aal2'), 'none');
select pg_temp.must_be('7c (an admin without the code)', pg_temp.lines_for(pg_temp.d(), 'aal1'), 'none');
select pg_temp.must_be('7d (an admin, also the lines of the other admin)', pg_temp.lines_for(pg_temp.e(), 'aal2'), 'all');

-- 8. A guest may not read it. Nobody can write, change or delete a line, also not an admin with the
-- code. And nobody can read the account id of an admin, or call the function behind it.
do $$
declare
  who record;
  command text;
begin
  for who in select * from (values
    ('guest', 'anon', ''),
    ('citizen', 'authenticated', jsonb_build_object('sub', pg_temp.a(), 'role', 'authenticated', 'aal', 'aal1')::text),
    ('admin', 'authenticated', jsonb_build_object('sub', pg_temp.d(), 'role', 'authenticated', 'aal', 'aal2')::text)) as people(name, db_role, claims) loop
    perform set_config('request.jwt.claims', who.claims, true);
    foreach command in array array[
      $q$insert into public.activity_log (subject, action, title, admin_name) values ('roadblock', 'added', 'Made up', 'Somebody')$q$,
      $q$update public.activity_log set admin_name = 'Somebody else'$q$,
      'delete from public.activity_log',
      'truncate public.activity_log',
      'select admin_id from public.activity_log',
      'select private.log_activity()'] || case when who.name = 'guest' then array['select id from public.activity_log'] else '{}' end loop
      begin
        execute 'set local role ' || who.db_role;
        execute command;
        raise exception 'FAIL 8: a % may run: %', who.name, command;
      exception when insufficient_privilege then null; -- expected; this also undoes the "set role"
      end;
    end loop;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;

-- ===== Later =====

-- 9. Reviewing a citizen's report is not in this log: each report has its own.
insert into public.reports (citizen_id, roadblock_id, reporter_name, reporter_email, road, area_id)
  select pg_temp.a(), id, 'Citizen A', 'citizen-a@rls-test.invalid', road, area_id from public.roadblocks where road = 'Log test road 2';
select pg_temp.news();
select pg_temp.run(pg_temp.d(), 'aal2', $$update public.reports set viewed_at = now() where road = 'Log test road 2'$$);
select pg_temp.must_be('9', pg_temp.news(), 'nothing');

-- 10. An admin's account is deleted: the lines stay, with the name. And it is not an edit of everything
-- that this admin made.
create temp table lines_before as select count(*) as n from public.activity_log;
delete from auth.users where id = pg_temp.d();
select pg_temp.must_be('10a', (select count(*)::text from public.activity_log), (select n::text from lines_before));
select pg_temp.must_be('10b', (select count(*)::text from public.activity_log where admin_name = 'Log Test D' and admin_id is not null), '0');
select pg_temp.must_be('10c', (select (count(*) > 0)::text from public.activity_log where admin_name = 'Log Test D'), 'true');

rollback;
