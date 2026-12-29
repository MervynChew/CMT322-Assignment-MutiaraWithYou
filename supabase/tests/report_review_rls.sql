-- Tests for the admin side of citizen reports: viewed, starred, and the log
-- (migrations review_reports and star_needs_view).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users, roadblocks and reports never stay in the database.
--
-- Who we test: a guest, citizen A, citizen B, admin D before the 6-digit code (aal1) and after it (aal2).

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

insert into public.roadblocks (id, road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, phase_index, description) values
  ('11111111-0000-4000-8000-000000000001', 'Review test: Jalan Satu', 'jelutong',
    extensions.st_setsrid(extensions.st_makepoint(100.3262, 5.388), 4326), 'full', array['car'], 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.');

-- Citizen A sends one report.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "email": "citizen-a@rls-test.invalid"}', true);
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'The first report of citizen A.');
  perform set_config('test.report', answer ->> 'id', true);
end $$;

-- 1. A citizen cannot mark or star a report, also not their own.
do $$
begin
  update public.reports set viewed_at = now();
  if found then raise exception 'FAIL 1a: citizen A marked a report as viewed'; end if;
  update public.reports set focused_at = now();
  if found then raise exception 'FAIL 1b: citizen A starred a report'; end if;
end $$;

-- ===== Admin D before the 6-digit code (aal1) =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1", "email": "admin-d@rls-test.invalid"}', true);

-- 2. With only a password, an admin changes nothing.
do $$
begin
  update public.reports set viewed_at = now(), focused_at = now();
  if found then raise exception 'FAIL 2: an admin without the 6-digit code changed a report'; end if;
end $$;
reset role;

do $$
begin
  if exists (select 1 from public.reports where id = current_setting('test.report')::bigint
             and (viewed_at is not null or focused_at is not null)) then
    raise exception 'FAIL 2b: the report was changed by someone who may not';
  end if;
  if exists (select 1 from public.report_logs where report_id = current_setting('test.report')::bigint) then
    raise exception 'FAIL 2c: a refused change is in the log';
  end if;
end $$;

-- ===== Admin D after two-step sign-in (aal2) =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2", "email": "admin-d@rls-test.invalid"}', true);

-- 3. A pending report can't get a star, and the refused star leaves no line in the log.
do $$
begin
  begin
    update public.reports set focused_at = now() where id = current_setting('test.report')::bigint;
    raise exception 'FAIL 3a: a report that nobody viewed has a star';
  exception when check_violation then null; end;
  if exists (select 1 from public.report_logs where report_id = current_setting('test.report')::bigint) then
    raise exception 'FAIL 3b: a refused star is in the log';
  end if;
end $$;

-- 4. Viewing works, also together with a star. The database writes the time itself, whatever time was sent.
do $$
declare saved public.reports;
begin
  update public.reports set viewed_at = '2001-01-01', focused_at = '2099-01-01'
  where id = current_setting('test.report')::bigint returning * into saved;
  if saved.viewed_at is distinct from now() or saved.focused_at is distinct from now() then
    raise exception 'FAIL 4: the admin chose the time: % and %', saved.viewed_at, saved.focused_at;
  end if;
end $$;

-- 5. Each change is one line in the log, with the admin's real name.
do $$
begin
  if (select string_agg(action || ':' || admin_name, ',' order by action) from public.report_logs
      where report_id = current_setting('test.report')::bigint) is distinct from 'focused:Admin D,viewed:Admin D' then
    raise exception 'FAIL 5: the log is not right';
  end if;
end $$;

-- 6. Marking it again changes nothing: no new line, and the first time stays.
do $$
begin
  update public.reports set viewed_at = '2001-01-01' where id = current_setting('test.report')::bigint;
  if (select count(*) from public.report_logs where report_id = current_setting('test.report')::bigint) <> 2 then
    raise exception 'FAIL 6a: marking twice gave a second line in the log';
  end if;
  if (select viewed_at from public.reports where id = current_setting('test.report')::bigint) is distinct from now() then
    raise exception 'FAIL 6b: the time of the first view was changed';
  end if;
end $$;

-- 7. An admin cannot change anything else in a report.
do $$
declare what text;
begin
  foreach what in array array['reporter_name = ''Someone Else''', 'road = ''Another road''', 'created_at = now()',
                              'citizen_id = ''dddddddd-0000-4000-8000-000000000004'''] loop
    begin
      execute 'update public.reports set ' || what;
      raise exception 'FAIL 7a: an admin changed a report: %', what;
    exception when insufficient_privilege then null; -- expected: no right to that column
    end;
  end loop;
  begin
    update public.report_entries set note = 'Something completely different.';
    raise exception 'FAIL 7b: an admin rewrote the text of a citizen';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.reports;
    raise exception 'FAIL 7c: an admin deleted a report';
  exception when insufficient_privilege then null; end;
end $$;

-- 8. An admin cannot write, change or delete a line of the log.
do $$
begin
  begin
    insert into public.report_logs (report_id, action, admin_name) values (current_setting('test.report')::bigint, 'viewed', 'Another Admin');
    raise exception 'FAIL 8a: an admin wrote a line in the log';
  exception when insufficient_privilege then null; end;
  begin
    update public.report_logs set admin_name = 'Another Admin';
    raise exception 'FAIL 8b: an admin changed the log';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.report_logs;
    raise exception 'FAIL 8c: an admin deleted from the log';
  exception when insufficient_privilege then null; end;
  begin
    perform admin_id from public.report_logs;
    raise exception 'FAIL 8d: the id of an admin account can be read';
  exception when insufficient_privilege then null; end;
end $$;

-- ===== Citizen A again =====
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "email": "citizen-a@rls-test.invalid"}', true);

-- 9. A sees when the report was viewed and that it is starred, but never which admin did it.
do $$
begin
  if not exists (select 1 from public.reports where id = current_setting('test.report')::bigint and viewed_at is not null and focused_at is not null) then
    raise exception 'FAIL 9a: citizen A does not see that the report was viewed';
  end if;
  if exists (select 1 from public.report_logs) then
    raise exception 'FAIL 9b: citizen A can read the log';
  end if;
end $$;

-- 10. The report was viewed, so A's next one about the same road is a new report.
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'The second report of citizen A.');
  if (answer ->> 'update')::boolean then raise exception 'FAIL 10: the text went into the viewed report'; end if;
  perform set_config('test.second', answer ->> 'id', true);
end $$;

-- ===== Citizen B =====
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "email": "citizen-b@rls-test.invalid"}', true);

-- 11. B sees nothing: no report, no log.
do $$
begin
  if exists (select 1 from public.reports) or exists (select 1 from public.report_logs) then
    raise exception 'FAIL 11: citizen B sees a report or a log of citizen A';
  end if;
end $$;

-- ===== Admin D =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2", "email": "admin-d@rls-test.invalid"}', true);

-- 12. A starred report can't go back to pending, and the refused change leaves no line in the log.
do $$
declare lines int := (select count(*) from public.report_logs);
begin
  begin
    update public.reports set viewed_at = null where id = current_setting('test.report')::bigint;
    raise exception 'FAIL 12a: a starred report is pending again';
  exception when check_violation then null; end;
  if (select count(*) from public.report_logs) <> lines then
    raise exception 'FAIL 12b: a refused change is in the log';
  end if;
end $$;

-- 13. Without the star, the first report still can't go back to pending while the second one is open:
-- that would be two open reports from one person about one road.
update public.reports set focused_at = null where id = current_setting('test.report')::bigint;
do $$
declare lines int := (select count(*) from public.report_logs);
begin
  begin
    update public.reports set viewed_at = null where id = current_setting('test.report')::bigint;
    raise exception 'FAIL 13a: one person has two open reports about one road';
  exception when unique_violation then null; end;
  if (select count(*) from public.report_logs) <> lines then
    raise exception 'FAIL 13b: a refused change is in the log';
  end if;
end $$;

-- 14. Taking the star off and going back to pending work, and are in the log too.
do $$
begin
  update public.reports set viewed_at = now() where id = current_setting('test.second')::bigint;
  update public.reports set viewed_at = null where id = current_setting('test.second')::bigint;
  if (select string_agg(action, ',' order by id) from public.report_logs
      where report_id in (current_setting('test.report')::bigint, current_setting('test.second')::bigint))
     is distinct from 'viewed,focused,unfocused,viewed,unviewed' then
    raise exception 'FAIL 14a: the log says %', (select string_agg(action, ',' order by id) from public.report_logs);
  end if;
  if exists (select 1 from public.reports where id = current_setting('test.second')::bigint and viewed_at is not null) then
    raise exception 'FAIL 14b: the report is not pending again';
  end if;
end $$;
reset role;

-- ===== A guest (not signed in) =====
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

-- 15. A guest can do nothing with the log or the reports.
do $$
begin
  begin
    perform 1 from public.report_logs;
    raise exception 'FAIL 15a: a guest can read the log';
  exception when insufficient_privilege then null; end;
  begin
    update public.reports set viewed_at = now();
    raise exception 'FAIL 15b: a guest marked a report';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 16. After the admin's account is deleted, the log keeps the name.
do $$
begin
  delete from auth.users where id = 'dddddddd-0000-4000-8000-000000000004';
  if (select count(*) from public.report_logs where admin_name = 'Admin D' and admin_id is null
      and report_id in (current_setting('test.report')::bigint, current_setting('test.second')::bigint)) <> 5 then
    raise exception 'FAIL 16: the log lost a line, or the name, of a deleted admin';
  end if;
end $$;

rollback;
