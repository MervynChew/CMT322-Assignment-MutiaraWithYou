-- Tests for citizen reports, their texts, the public count and the function submit_report
-- (migration create_reports), and the oldest time a citizen may give (migration observed_not_too_old).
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

-- Four roadblocks: two on the map, one that is finished, and one that is off the map.
insert into public.roadblocks (id, road, area_id, pin, closure, modes, radius_m, status, start_date, end_date,
  phase_index, description, archive_reason) values
  ('11111111-0000-4000-8000-000000000001', 'Report test: Jalan Satu', 'jelutong',
    extensions.st_setsrid(extensions.st_makepoint(100.3262, 5.388), 4326), 'full', array['car'], 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.', null),
  ('11111111-0000-4000-8000-000000000002', 'Report test: Jalan Dua', 'gelugor',
    extensions.st_setsrid(extensions.st_makepoint(100.3105, 5.366), 4326), 'full', array['car'], 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.', null),
  ('11111111-0000-4000-8000-000000000003', 'Report test: finished road', 'gelugor',
    extensions.st_setsrid(extensions.st_makepoint(100.3105, 5.366), 4326), 'full', array['car'], 250, 'completed', '2026-12-01', '2027-12-01', 4, 'Piling works.', null),
  ('11111111-0000-4000-8000-000000000004', 'Report test: past road', 'gelugor',
    extensions.st_setsrid(extensions.st_makepoint(100.3105, 5.366), 4326), 'full', array['car'], 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.', 'removed');

-- ===== Citizen A sends a report =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "email": "citizen-a@rls-test.invalid"}', true);

-- 1. The first text makes a new report. The database fills in who, the road and the area.
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'safety-hazard', now() - interval '1 hour', 'The barrier fell on the road.');
  perform set_config('test.report', answer ->> 'id', true);
  if (answer ->> 'id')::bigint < 1001 or (answer ->> 'update')::boolean then
    raise exception 'FAIL 1a: a first report gave %', answer;
  end if;
  if not exists (
    select 1 from public.reports
    where id = (answer ->> 'id')::bigint and citizen_id = 'aaaaaaaa-0000-4000-8000-000000000001'
      and reporter_name = 'Citizen A' and reporter_email = 'citizen-a@rls-test.invalid'
      and road = 'Report test: Jalan Satu' and area_id = 'jelutong' and viewed_at is null
  ) then
    raise exception 'FAIL 1b: the report was not saved with the right person and road';
  end if;
  if (select string_agg(entry_no || ':' || category || ':' || note, '|') from public.report_entries)
     is distinct from '0:safety-hazard:The barrier fell on the road.' then
    raise exception 'FAIL 1c: the text was not saved';
  end if;
end $$;

-- 2. A second text about the same roadblock is an update of the same report.
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'congestion', now(), 'Now there is a long queue too.');
  if answer ->> 'id' <> current_setting('test.report') or not (answer ->> 'update')::boolean then
    raise exception 'FAIL 2a: the update gave %', answer;
  end if;
  if (select count(*) from public.reports) <> 1 or (select max(entry_no) from public.report_entries) <> 1 then
    raise exception 'FAIL 2b: the update made a new report, or got the wrong number';
  end if;
end $$;

-- 3. A second open report about the same roadblock is refused, also without our function.
do $$
begin
  insert into public.reports (roadblock_id) values ('11111111-0000-4000-8000-000000000001');
  raise exception 'FAIL 3: citizen A has two open reports about one roadblock';
exception when unique_violation then null; -- expected
end $$;

-- 4. A cannot choose who sent it, the copied details, or that it was viewed.
do $$
begin
  insert into public.reports (roadblock_id, citizen_id)
  values ('11111111-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002');
  raise exception 'FAIL 4a: citizen A reported in the name of citizen B';
exception when insufficient_privilege then null; -- expected: permission denied for that column
end $$;

do $$
begin
  insert into public.reports (roadblock_id, reporter_name) values ('11111111-0000-4000-8000-000000000002', 'The Mayor');
  raise exception 'FAIL 4b: citizen A wrote a different reporter name';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  -- Only an admin may change this (migration review_reports). For a citizen no row matches, so no error.
  update public.reports set viewed_at = now();
  if found then raise exception 'FAIL 4c: citizen A marked a report as viewed'; end if;
end $$;

-- 5. A cannot rewrite or delete what was sent.
do $$
begin
  update public.report_entries set note = 'Something completely different.';
  raise exception 'FAIL 5a: citizen A rewrote a text';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  delete from public.reports;
  raise exception 'FAIL 5b: citizen A deleted a report';
exception when insufficient_privilege then null; -- expected
end $$;

-- 6. Only a roadblock that is on the map and not finished can be reported.
do $$
declare target uuid;
begin
  foreach target in array array['11111111-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000004',
                                '99999999-0000-4000-8000-000000000009']::uuid[] loop
    begin
      perform public.submit_report(target, 'other', now(), 'This road should be refused.');
      raise exception 'FAIL 6a: a report about roadblock % was saved', target;
    exception when no_data_found then null; -- expected
    end;
  end loop;
end $$;

do $$
begin
  insert into public.reports (roadblock_id) values ('11111111-0000-4000-8000-000000000003');
  raise exception 'FAIL 6b: a finished roadblock was reported without our function';
exception when insufficient_privilege then null; -- expected: the row rule refuses it
end $$;

-- 7. A text that breaks a rule is refused, and no empty report stays behind.
do $$
declare before int := (select count(*) from public.reports);
begin
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), 'Too short');
    raise exception 'FAIL 7a: a very short text was saved';
  exception when check_violation then null; end;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), repeat(' ', 40));
    raise exception 'FAIL 7b: a text of only spaces was saved';
  exception when check_violation then null; end;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), repeat('a', 501));
    raise exception 'FAIL 7c: a text that is too long was saved';
  exception when check_violation then null; end;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000002', 'spam', now(), 'A category that does not exist.');
    raise exception 'FAIL 7d: an unknown category was saved';
  exception when check_violation then null; end;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now() + interval '1 day', 'I saw this tomorrow morning.');
    raise exception 'FAIL 7e: a time in the future was saved';
  exception when check_violation then null; end;
  if (select count(*) from public.reports) <> before then
    raise exception 'FAIL 7f: a refused text left an empty report behind';
  end if;
end $$;

-- 8. Ten updates are allowed, the eleventh is refused. (On the second roadblock, so that the first
-- report still has free numbers for the checks below.)
do $$
declare answer jsonb;
begin
  for n in 0..10 loop
    answer := public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), 'The text with number ' || n);
  end loop;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), 'One update too many.');
    raise exception 'FAIL 8a: an eleventh update was saved';
  exception when too_many_rows then null; end;
  begin
    insert into public.report_entries (report_id, entry_no, category, observed_at, note)
    values ((answer ->> 'id')::bigint, 11, 'other', now(), 'Without our function this time.');
    raise exception 'FAIL 8b: an eleventh update was saved without our function';
  exception when check_violation then null; end;
end $$;

-- ===== Citizen B =====
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "email": "citizen-b@rls-test.invalid"}', true);

-- 9. B sees nothing of A's report.
do $$
begin
  if exists (select 1 from public.reports) or exists (select 1 from public.report_entries) then
    raise exception 'FAIL 9: citizen B can see the report of citizen A';
  end if;
end $$;

-- 10. B cannot add a text to A's report.
do $$
begin
  insert into public.report_entries (report_id, entry_no, category, observed_at, note)
  values (current_setting('test.report')::bigint, 5, 'other', now(), 'Written by citizen B here.');
  raise exception 'FAIL 10: citizen B wrote in the report of citizen A';
exception when insufficient_privilege then null; -- expected: the row rule refuses it
end $$;

-- 11. B can report the same roadblock, and that is a report of B's own.
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'I saw the same barrier.');
  if answer ->> 'id' = current_setting('test.report') or (answer ->> 'update')::boolean
     or (select count(*) from public.reports) <> 1 then
    raise exception 'FAIL 11: the report of citizen B gave %', answer;
  end if;
end $$;

-- 12. A citizen cannot change the public count.
do $$
begin
  update public.roadblock_report_counts set total = 999;
  raise exception 'FAIL 12a: a citizen changed the count';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  insert into public.roadblock_report_counts (roadblock_id, total) values ('11111111-0000-4000-8000-000000000002', 5);
  raise exception 'FAIL 12b: a citizen made up a count';
exception when insufficient_privilege then null; -- expected
end $$;
reset role;

-- ===== A guest (not signed in) =====
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

-- 13. A guest sees how many reports a roadblock has: 2, and not 3 (an update is not a new report).
do $$
begin
  if (select total from public.roadblock_report_counts where roadblock_id = '11111111-0000-4000-8000-000000000001') is distinct from 2 then
    raise exception 'FAIL 13: a guest does not see that there are 2 reports';
  end if;
end $$;

-- 14. A guest cannot read a report or a text, and cannot send one.
do $$
begin
  perform 1 from public.reports;
  raise exception 'FAIL 14a: a guest can read reports';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

do $$
begin
  perform 1 from public.report_entries;
  raise exception 'FAIL 14b: a guest can read the texts';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), 'Sent by a guest, no account.');
  raise exception 'FAIL 14c: a guest sent a report';
exception when insufficient_privilege then null; -- expected
end $$;
reset role;

-- ===== Admin D before the 6-digit code (aal1) =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1", "email": "admin-d@rls-test.invalid"}', true);

-- 15. With only a password, an admin sees no reports.
do $$
begin
  if exists (select 1 from public.reports) or exists (select 1 from public.report_entries) then
    raise exception 'FAIL 15: an admin without the 6-digit code can read reports';
  end if;
end $$;

-- ===== Admin D after two-step sign-in (aal2) =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2", "email": "admin-d@rls-test.invalid"}', true);

-- 16. Now the admin sees the two reports of A and the one of B, with their texts.
do $$
begin
  if (select string_agg(reporter_name, ',' order by id) from public.reports where road like 'Report test:%') is distinct from 'Citizen A,Citizen A,Citizen B' then
    raise exception 'FAIL 16a: the admin does not see the three reports';
  end if;
  if (select count(*) from public.report_entries e join public.reports r on r.id = e.report_id where r.road like 'Report test:%') <> 14 then
    raise exception 'FAIL 16b: the admin does not see the 14 texts';
  end if;
end $$;

-- 17. An admin cannot send a report, and cannot write in a citizen's report.
do $$
begin
  perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now(), 'Sent by an admin account.');
  raise exception 'FAIL 17a: an admin sent a report';
exception when insufficient_privilege then null; -- expected: the row rule refuses it
end $$;

do $$
begin
  insert into public.report_entries (report_id, entry_no, category, observed_at, note)
  select id, 1, 'other', now(), 'Written by an admin here.' from public.reports where reporter_name = 'Citizen B' and road like 'Report test:%';
  raise exception 'FAIL 17b: an admin wrote in a citizen''s report';
exception when insufficient_privilege then null; -- expected
end $$;
reset role;

-- ===== After an admin has viewed the report of citizen A =====
update public.reports set viewed_at = now() where id = current_setting('test.report')::bigint;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "email": "citizen-a@rls-test.invalid"}', true);

-- 18. A cannot add to it any more, but can send a new report about the same roadblock.
do $$
declare answer jsonb;
begin
  begin
    insert into public.report_entries (report_id, entry_no, category, observed_at, note)
    values (current_setting('test.report')::bigint, 5, 'other', now(), 'Too late for this report.');
    raise exception 'FAIL 18a: citizen A wrote in a report that was viewed';
  exception when insufficient_privilege then null; end;
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'It happened again today.');
  if answer ->> 'id' = current_setting('test.report') or (answer ->> 'update')::boolean then
    raise exception 'FAIL 18b: the new report gave %', answer;
  end if;
end $$;
reset role;

-- 19. The roadblock comes off the map: A keeps the report and its road name, but the public count is hidden.
update public.roadblocks set archive_reason = 'removed' where id = '11111111-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
  if (select count(*) from public.reports where road = 'Report test: Jalan Satu') <> 2 then
    raise exception 'FAIL 19a: citizen A lost the reports, or the road name, of a past roadblock';
  end if;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'The road is not on the map.');
    raise exception 'FAIL 19b: an update was saved for a past roadblock';
  exception when no_data_found then null; end;
  begin
    insert into public.report_entries (report_id, entry_no, category, observed_at, note)
    select max(id), 1, 'other', now(), 'Without our function this time.' from public.reports;
    raise exception 'FAIL 19c: an update was saved for a past roadblock without our function';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role anon;
do $$
begin
  if exists (select 1 from public.roadblock_report_counts where roadblock_id = '11111111-0000-4000-8000-000000000001') then
    raise exception 'FAIL 19d: a guest sees the count of a past roadblock';
  end if;
end $$;
reset role;

-- 20. Deleting an account deletes its reports, and the count goes down with them.
do $$
begin
  if (select total from public.roadblock_report_counts where roadblock_id = '11111111-0000-4000-8000-000000000001') <> 3 then
    raise exception 'FAIL 20a: the count should be 3';
  end if;
  delete from auth.users where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if exists (select 1 from public.reports where citizen_id = 'aaaaaaaa-0000-4000-8000-000000000001')
     or (select count(*) from public.report_entries e where e.report_id = current_setting('test.report')::bigint) <> 0 then
    raise exception 'FAIL 20b: the reports of a deleted account are still saved';
  end if;
  if (select total from public.roadblock_report_counts where roadblock_id = '11111111-0000-4000-8000-000000000001') <> 1 then
    raise exception 'FAIL 20c: the count did not go down';
  end if;
end $$;

-- 21. A time that is far too old is refused, because our pages cannot show a date like "-infinity" or a
-- year before Christ: one such text would close the whole list for every admin. A time from 12 months
-- ago, the oldest one our form accepts, is still saved.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "email": "citizen-b@rls-test.invalid"}', true);

do $$
declare
  seen timestamptz;
  answer jsonb;
begin
  foreach seen in array array['-infinity', '0044-03-15 00:00:00+00 BC', '1990-01-01 00:00:00+00', now() - interval '401 days']::timestamptz[] loop
    begin
      perform public.submit_report('11111111-0000-4000-8000-000000000002', 'other', seen, 'I saw this a very long time ago.');
      raise exception 'FAIL 21a: the time % was saved', seen;
    exception when check_violation then null; -- expected
    end;
  end loop;

  answer := public.submit_report('11111111-0000-4000-8000-000000000002', 'other', now() - interval '366 days', 'I saw this almost a year ago.');
  if (select count(*) from public.report_entries where report_id = (answer ->> 'id')::bigint) <> 1 then
    raise exception 'FAIL 21b: a time from 12 months ago was not saved';
  end if;

  begin
    insert into public.report_entries (report_id, entry_no, category, observed_at, note)
    values ((answer ->> 'id')::bigint, 1, 'other', '-infinity', 'Without our function this time.');
    raise exception 'FAIL 21c: the time -infinity was saved without our function';
  exception when check_violation then null; -- expected
  end;
end $$;
reset role;

rollback;
