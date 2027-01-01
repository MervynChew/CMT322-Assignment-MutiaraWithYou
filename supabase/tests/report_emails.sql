-- Tests for the emails to admins about new citizen reports (migration create_report_emails).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end, so nothing stays in the
-- database. No email is sent: this file only looks at the waiting list.
--
-- Who we test: a guest and these people:
--   citizen A  sends reports, and has the email switch on
--   citizen B  sends one report too
--   admin D    wants emails
--   admin E    email switch OFF
--   admin F    wants emails, but never confirmed the email address

begin;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}', now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}', now()),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}', now()),
  ('eeeeeeee-0000-4000-8000-000000000005', 'admin-e@rls-test.invalid', '{"full_name": "Admin E"}', now()),
  ('ffffffff-0000-4000-8000-000000000006', 'admin-f@rls-test.invalid', '{"full_name": "Admin F"}', null);
update public.profiles set role = 'admin'
where id in ('dddddddd-0000-4000-8000-000000000004', 'eeeeeeee-0000-4000-8000-000000000005', 'ffffffff-0000-4000-8000-000000000006');
update public.profiles set notify_email = id <> 'eeeeeeee-0000-4000-8000-000000000005'
where id in (select id from auth.users where email like '%@rls-test.invalid');

insert into public.roadblocks (id, road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, phase_index, description)
select ('11111111-0000-4000-8000-00000000000' || n)::uuid, 'Mail test road ' || n, 'jelutong',
  extensions.st_setsrid(extensions.st_makepoint(100.3262, 5.388), 4326), 'full', '{car}', 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.'
from generate_series(1, 6) n;

-- A citizen sends a report about test road 1 to 6, as on the website.
create function pg_temp.report(who uuid, road_no int, category text default 'safety-hazard') returns jsonb language plpgsql as $$
declare answer jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', 'aal1', 'email', 'someone@rls-test.invalid')::text, true);
  set local role authenticated;
  answer := public.submit_report(('11111111-0000-4000-8000-00000000000' || road_no)::uuid, category, now() - interval '1 hour', 'The barrier has fallen on the road.');
  reset role;
  return answer;
end $$;
create function pg_temp.a() returns uuid language sql as $$ select 'aaaaaaaa-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.d() returns uuid language sql as $$ select 'dddddddd-0000-4000-8000-000000000004'::uuid $$;
-- What our server gets when it asks for work, as "D safety-hazard: road". Only our test people: on the
-- live database there can be real lines and real admins too.
create function pg_temp.take(how_many int default 100) returns text language plpgsql as $$
declare got text;
begin
  set local role service_role;
  select string_agg(upper(substr(t.email, 7, 1)) || ' ' || t.category || ': ' || t.road, ', ' order by t.email, t.road) into got
  from public.take_report_emails(how_many) t where t.email like '%@rls-test.invalid';
  reset role;
  return coalesce(got, 'nothing');
end $$;
-- The lines of D on the waiting list.
create function pg_temp.lines() returns uuid[] language sql as $$
  select coalesce(array_agg(id), '{}') from private.report_emails where user_id = pg_temp.d();
$$;
create function pg_temp.finish(sent uuid[], failed uuid[]) returns void language plpgsql as $$
begin
  set local role service_role;
  perform public.finish_report_emails(sent, failed);
  reset role;
end $$;
create function pg_temp.must_be(rule text, got text, wanted text) returns void language plpgsql as $$
begin
  if got is distinct from wanted then raise exception 'FAIL %: got "%", wanted "%"', rule, got, wanted; end if;
end $$;

-- 1. A new report: only D gets an email. Not E (switch off), F (address not confirmed), and no citizen.
select pg_temp.report(pg_temp.a(), 1);
select pg_temp.must_be('1', pg_temp.take(), 'D safety-hazard: Mail test road 1');

-- 2. What is being sent now is not given out again. After it was sent, no line is left.
select pg_temp.must_be('2a', pg_temp.take(), 'nothing');
select pg_temp.finish(pg_temp.lines(), '{}');
select pg_temp.must_be('2b', cardinality(pg_temp.lines())::text, '0');

-- 3. An update of the same report sends no email.
select pg_temp.must_be('3a', pg_temp.report(pg_temp.a(), 1, 'congestion') ->> 'update', 'true');
select pg_temp.must_be('3b', pg_temp.take(), 'nothing');

-- 4. Another citizen's report about the same road is a new report, so it sends one.
select pg_temp.report('bbbbbbbb-0000-4000-8000-000000000002', 1, 'other');
select pg_temp.must_be('4', pg_temp.take(), 'D other: Mail test road 1');
select pg_temp.finish(pg_temp.lines(), '{}');

-- 5. Updated before the email went out: still one email, about the first text.
select pg_temp.report(pg_temp.a(), 2, 'wrong-period');
select pg_temp.report(pg_temp.a(), 2, 'congestion');
select pg_temp.must_be('5', pg_temp.take(), 'D wrong-period: Mail test road 2');

-- 6. It failed: the next time our server gets it again. After 3 tries it stops.
select pg_temp.finish('{}', pg_temp.lines());
select pg_temp.must_be('6a', pg_temp.take(), 'D wrong-period: Mail test road 2');
select pg_temp.finish('{}', pg_temp.lines());
select pg_temp.must_be('6b', pg_temp.take(), 'D wrong-period: Mail test road 2');
select pg_temp.finish('{}', pg_temp.lines());
select pg_temp.must_be('6c', pg_temp.take(), 'nothing');

-- 7. An admin viewed the report before the email went out: no email, and the line is gone.
select pg_temp.report(pg_temp.a(), 3);
update public.reports set viewed_at = now() where road = 'Mail test road 3';
select pg_temp.must_be('7a', pg_temp.take(), 'nothing');
select pg_temp.must_be('7b', cardinality(pg_temp.lines())::text, '0');

-- 8. Checked again at the moment of sending: the switch went off, or D is not an admin any more.
select pg_temp.report(pg_temp.a(), 4);
update public.profiles set notify_email = false where id = pg_temp.d();
select pg_temp.must_be('8a', pg_temp.take(), 'nothing');
update public.profiles set notify_email = true, role = 'public' where id = pg_temp.d();
select pg_temp.must_be('8b', pg_temp.take(), 'nothing');
update public.profiles set role = 'admin' where id = pg_temp.d();

-- 9. Our server crashed while sending: after 10 minutes the line is given out again.
select pg_temp.must_be('9a', pg_temp.take(), 'D safety-hazard: Mail test road 4');
update private.report_emails set taken_at = now() - interval '9 minutes' where id = any (pg_temp.lines());
select pg_temp.must_be('9b', pg_temp.take(), 'nothing');
update private.report_emails set taken_at = now() - interval '11 minutes' where id = any (pg_temp.lines());
select pg_temp.must_be('9c', pg_temp.take(), 'D safety-hazard: Mail test road 4');

-- 10. After a day the line is deleted: the admin has seen the report on the website by then.
update private.report_emails set taken_at = null, tries = 0, created_at = now() - interval '25 hours' where id = any (pg_temp.lines());
select pg_temp.must_be('10a', pg_temp.take(), 'nothing');
select pg_temp.must_be('10b', cardinality(pg_temp.lines())::text, '0');

-- 11. Only what the email needs is given out: nothing about the citizen and nothing they wrote.
select pg_temp.must_be('11', (select string_agg(name, ', ' order by name) from pg_proc p, unnest(p.proargnames, p.proargmodes) as a(name, mode)
  where p.oid = 'public.take_report_emails(int)'::regprocedure and mode = 't'), 'area_id, category, email, id, observed_at, photos, report_id, road');

-- 12. Never more than the server asks for.
select pg_temp.report(pg_temp.a(), 5);
select pg_temp.report(pg_temp.a(), 6);
do $$
declare got int;
begin
  set local role service_role;
  select count(*) into got from public.take_report_emails(1);
  reset role;
  if got <> 1 then raise exception 'FAIL 12: asked for 1 email, got %', got; end if;
end $$;

-- 13. Only our server may use the list: not a guest, not a citizen, not an admin with the 6-digit code.
-- The functions give out the email addresses of the admins.
do $$
declare
  who record;
  command text;
begin
  for who in select * from (values
    ('guest', 'anon', null),
    ('citizen', 'authenticated', '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal1"}'),
    ('admin', 'authenticated', '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}')) as people(name, db_role, claims) loop
    perform set_config('request.jwt.claims', coalesce(who.claims, ''), true);
    foreach command in array array['select * from public.take_report_emails(1)', 'select public.finish_report_emails(''{}'', ''{}'')',
      'select * from private.report_emails', 'delete from private.report_emails'] loop
      begin
        execute 'set local role ' || who.db_role;
        execute command;
        raise exception 'FAIL 13: a % may run: %', who.name, command;
      exception when insufficient_privilege then null; -- expected; this also undoes the "set role"
      end;
    end loop;
  end loop;
end $$;

-- 14. An announcement never uses this list, and a report never uses the list of the announcements.
do $$
begin
  if exists (select 1 from private.alert_emails e join auth.users u on u.id = e.user_id where u.email like '%@rls-test.invalid') then
    raise exception 'FAIL 14: a report put somebody on the list of the announcements';
  end if;
end $$;

-- 15. Deleting the citizen's account (and so the reports), or the admin's, also takes the waiting emails away.
select pg_temp.must_be('15a', cardinality(pg_temp.lines())::text, '2');
delete from auth.users where id = pg_temp.a();
select pg_temp.must_be('15b', cardinality(pg_temp.lines())::text, '0');
select pg_temp.report('bbbbbbbb-0000-4000-8000-000000000002', 5);
select pg_temp.must_be('15c', cardinality(pg_temp.lines())::text, '1');
delete from auth.users where id = pg_temp.d();
select pg_temp.must_be('15d', cardinality(pg_temp.lines())::text, '0');

rollback;
