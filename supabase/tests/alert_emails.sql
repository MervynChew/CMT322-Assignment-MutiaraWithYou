-- Tests for the emails about announcements (migrations create_alert_emails and edited_emails_say_updated).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end, so nothing stays in the
-- database. No email is sent: this file only looks at the waiting list.
--
-- Who we test: a guest and these people, who all follow Jelutong:
--   citizen A  wants emails
--   citizen B  email switch OFF
--   citizen C  smart location OFF
--   citizen E  wants emails, but never confirmed the email address
--   admin D    has the switches too, and typed the code (aal2)

begin;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}', now()),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}', now()),
  ('cccccccc-0000-4000-8000-000000000003', 'citizen-c@rls-test.invalid', '{"full_name": "Citizen C"}', now()),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}', now()),
  ('eeeeeeee-0000-4000-8000-000000000005', 'citizen-e@rls-test.invalid', '{"full_name": "Citizen E"}', null);
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';
update public.profiles set smart_location = id <> 'cccccccc-0000-4000-8000-000000000003', notify_email = id <> 'bbbbbbbb-0000-4000-8000-000000000002'
where id in (select id from auth.users where email like '%@rls-test.invalid');
insert into public.area_subscriptions (user_id, area_id)
select id, 'jelutong' from auth.users where email like '%@rls-test.invalid';

-- The admin is signed in: the database writes the author of each announcement itself.
select set_config('request.jwt.claims', '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);
-- Publishes one announcement about Jelutong.
create function pg_temp.publish(headline text) returns void language sql as $$
  insert into public.announcements (title, body, area_ids) values (headline, 'Lane closed for piling works.', '{jelutong}');
$$;
-- What our server gets when it asks for work, as "A new: Title". Only our test people: on the live
-- database there can be real lines too.
create function pg_temp.take(how_many int default 100) returns text language plpgsql as $$
declare got text;
begin
  set local role service_role;
  select string_agg(right(t.full_name, 1) || ' ' || t.kind || ': ' || t.title, ', ' order by t.full_name, t.title) into got
  from public.take_alert_emails(how_many) t where t.email like '%@rls-test.invalid';
  reset role;
  return coalesce(got, 'nothing');
end $$;
-- The lines of A on the waiting list. (E has lines too: they wait until E confirms the address, at most a day.)
create function pg_temp.lines() returns uuid[] language sql as $$
  select coalesce(array_agg(id), '{}') from private.alert_emails where user_id = 'aaaaaaaa-0000-4000-8000-000000000001';
$$;
-- Our server reports back: these were sent, these failed.
create function pg_temp.finish(sent uuid[], failed uuid[]) returns void language plpgsql as $$
begin
  set local role service_role;
  perform public.finish_alert_emails(sent, failed);
  reset role;
end $$;
create function pg_temp.must_be(rule text, got text, wanted text) returns void language plpgsql as $$
begin
  if got is distinct from wanted then raise exception 'FAIL %: got "%", wanted "%"', rule, got, wanted; end if;
end $$;

-- 1. A new announcement: only A gets an email. Not B (email off), C (smart location off), E (address not confirmed) or the admin.
select pg_temp.publish('Mail test one');
select pg_temp.must_be('1', pg_temp.take(), 'A new: Mail test one');

-- 2. What is being sent now is not given out again, so nobody gets the same email twice.
select pg_temp.must_be('2', pg_temp.take(), 'nothing');

-- 3. After it was sent, no line is left: we keep no list of who was mailed.
select pg_temp.finish(pg_temp.lines(), '{}');
select pg_temp.must_be('3', cardinality(pg_temp.lines())::text, '0');

-- 4. An edit sends an email that says "updated". Saving without a change sends nothing.
update public.announcements set title = title where title = 'Mail test one';
select pg_temp.must_be('4a', pg_temp.take(), 'nothing');
update public.announcements set body = 'Lane closed for one more week.' where title = 'Mail test one';
select pg_temp.must_be('4b', pg_temp.take(), 'A updated: Mail test one');

-- 5. It failed: the next time our server gets it again. After 3 tries it stops.
select pg_temp.finish('{}', pg_temp.lines());
select pg_temp.must_be('5a', pg_temp.take(), 'A updated: Mail test one');
select pg_temp.finish('{}', pg_temp.lines());
select pg_temp.must_be('5b', pg_temp.take(), 'A updated: Mail test one');
select pg_temp.finish('{}', pg_temp.lines());
select pg_temp.must_be('5c', pg_temp.take(), 'nothing');

-- 6. Edited before the first email went out: still one email, with the newest text. It says "updated", like the bell.
select pg_temp.publish('Mail test two');
update public.announcements set title = 'Mail test two, better title' where title = 'Mail test two';
select pg_temp.must_be('6', pg_temp.take(), 'A updated: Mail test two, better title');

-- 7. Edited while the first email is being sent: a second one follows, also when the first reports "sent" later.
do $$
declare first_mail uuid[] := pg_temp.lines();
begin
  update public.announcements set body = 'Changed while sending.' where title = 'Mail test two, better title';
  perform pg_temp.finish(first_mail, '{}');
end $$;
select pg_temp.must_be('7', pg_temp.take(), 'A updated: Mail test two, better title');
select pg_temp.finish(pg_temp.lines(), '{}');

-- 8. Switched off after the announcement, but before sending: no email.
select pg_temp.publish('Mail test three');
update public.profiles set notify_email = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.must_be('8a', pg_temp.take(), 'nothing');
update public.profiles set notify_email = true, smart_location = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.must_be('8b', pg_temp.take(), 'nothing');
update public.profiles set smart_location = true, role = 'admin' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.must_be('8c', pg_temp.take(), 'nothing');
update public.profiles set role = 'public' where id = 'aaaaaaaa-0000-4000-8000-000000000001';

-- 9. Our server crashed while sending: after 10 minutes the line is given out again.
select pg_temp.must_be('9a', pg_temp.take(), 'A new: Mail test three');
update private.alert_emails set taken_at = now() - interval '9 minutes' where id = any (pg_temp.lines());
select pg_temp.must_be('9b', pg_temp.take(), 'nothing');
update private.alert_emails set taken_at = now() - interval '11 minutes' where id = any (pg_temp.lines());
select pg_temp.must_be('9c', pg_temp.take(), 'A new: Mail test three');

-- 10. Old news is not sent: after a day the line is deleted.
update private.alert_emails set taken_at = null, tries = 0, created_at = now() - interval '25 hours' where id = any (pg_temp.lines());
select pg_temp.must_be('10a', pg_temp.take(), 'nothing');
select pg_temp.must_be('10b', cardinality(pg_temp.lines())::text, '0');

-- 11. Never more than the server asks for. (On the live database a real line may come first, so we count ours: at most one.)
select pg_temp.publish('Mail test four');
select pg_temp.publish('Mail test five');
do $$
declare got int;
begin
  set local role service_role;
  select count(*) into got from public.take_alert_emails(1);
  reset role;
  if got <> 1 then raise exception 'FAIL 11: asked for 1 email, got %', got; end if;
end $$;

-- 12. A roadblock never puts anything on the list.
do $$
declare before int := (select count(*) from private.alert_emails);
begin
  insert into public.roadblocks (road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, phase_index, description)
  values ('Mail test road', 'jelutong', extensions.st_setsrid(extensions.st_makepoint(100.3262, 5.388), 4326), 'full', '{car}', 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.');
  update public.roadblocks set end_date = '2027-12-31' where road = 'Mail test road';
  if (select count(*) from private.alert_emails) <> before then raise exception 'FAIL 12: a roadblock gave an email'; end if;
end $$;

-- 13. Only our server may use the list: not a guest, not a citizen, not an admin with the 6-digit code.
-- The list holds who follows what, and the functions give out email addresses.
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
    foreach command in array array['select * from public.take_alert_emails(1)', 'select public.finish_alert_emails(''{}'', ''{}'')',
      'select * from private.alert_emails', 'delete from private.alert_emails'] loop
      begin
        execute 'set local role ' || who.db_role;
        execute command;
        raise exception 'FAIL 13: a % may run: %', who.name, command;
      exception when insufficient_privilege then null; -- expected; this also undoes the "set role"
      end;
    end loop;
  end loop;
end $$;

-- 14. Deleting the announcement, or the account, also takes the waiting emails away.
delete from public.announcements where title = 'Mail test four';
select pg_temp.must_be('14a', cardinality(pg_temp.lines())::text, '1');
delete from auth.users where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.must_be('14b', cardinality(pg_temp.lines())::text, '0');

rollback;
