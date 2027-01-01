-- Tests for the follower numbers on the admin dashboard (migration create_follower_counts).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end, so nothing stays in the
-- database. The live database has real followers, so we only look at how much the numbers change.
--
-- Who we test: a guest and these people:
--   citizen A  follows Jelutong and Gelugor
--   citizen B  follows Jelutong
--   admin D    before and after typing the 6-digit code

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';
update public.profiles set smart_location = true where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002');

create function pg_temp.a() returns uuid language sql as $$ select 'aaaaaaaa-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.b() returns uuid language sql as $$ select 'bbbbbbbb-0000-4000-8000-000000000002'::uuid $$;
create function pg_temp.d() returns uuid language sql as $$ select 'dddddddd-0000-4000-8000-000000000004'::uuid $$;

-- What a signed-in person gets, as on the website. aal2 = typed the 6-digit code.
create function pg_temp.ask(who uuid, level text) returns jsonb language plpgsql as $$
declare answer jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true);
  set local role authenticated;
  answer := public.follower_counts();
  reset role;
  return answer;
end $$;

-- The numbers before our test people follow anything.
create temp table before_test as select pg_temp.ask(pg_temp.d(), 'aal2') as counts;

-- How much the numbers went up since then, as "jelutong people", for example "2 2".
create function pg_temp.more(area text) returns text language sql as $$
  select ((now_counts -> 'areas' ->> area)::int - (counts -> 'areas' ->> area)::int) || ' ' || ((now_counts ->> 'people')::int - (counts ->> 'people')::int)
  from before_test, pg_temp.ask(pg_temp.d(), 'aal2') as now_counts;
$$;
create function pg_temp.must_be(rule text, got text, wanted text) returns void language plpgsql as $$
begin
  if got is distinct from wanted then raise exception 'FAIL %: got "%", wanted "%"', rule, got, wanted; end if;
end $$;

-- 1. The answer is one total and one number for each of the 11 areas, also for an area without followers.
select pg_temp.must_be('1a', (select string_agg(key, ', ' order by key) from before_test, jsonb_object_keys(counts) as key), 'areas, people');
select pg_temp.must_be('1b', (select string_agg(key, ', ' order by key) from before_test, jsonb_object_keys(counts -> 'areas') as key),
  (select string_agg(id, ', ' order by id) from public.areas));

-- 2. A follows two areas and B follows one of them. Each person counts once in the total: 2 people, not 3.
insert into public.area_subscriptions (user_id, area_id) values (pg_temp.a(), 'jelutong'), (pg_temp.a(), 'gelugor'), (pg_temp.b(), 'jelutong');
select pg_temp.must_be('2a', pg_temp.more('jelutong'), '2 2');
select pg_temp.must_be('2b', pg_temp.more('gelugor'), '1 2');
select pg_temp.must_be('2c', pg_temp.more('queensbay'), '0 2');

-- 3. Only numbers come out: no id of a person, no email, no name.
do $$
declare answer jsonb := pg_temp.ask(pg_temp.d(), 'aal2');
begin
  if exists (select 1 from jsonb_each(answer -> 'areas') where jsonb_typeof(value) <> 'number') or jsonb_typeof(answer -> 'people') <> 'number' then
    raise exception 'FAIL 3a: something else than a number came out: %', answer;
  end if;
  if answer::text ~ '(aaaaaaaa|bbbbbbbb|Citizen|rls-test)' then
    raise exception 'FAIL 3b: the answer says who follows an area: %', answer;
  end if;
end $$;

-- 4. B switches smart location off: no alerts, so B does not count. B's area stays saved, and counts
-- again after B switches it back on.
update public.profiles set smart_location = false where id = pg_temp.b();
select pg_temp.must_be('4a', pg_temp.more('jelutong'), '1 1');
select pg_temp.must_be('4b', (select count(*)::text from public.area_subscriptions where user_id = pg_temp.b()), '1');
update public.profiles set smart_location = true where id = pg_temp.b();
select pg_temp.must_be('4c', pg_temp.more('jelutong'), '2 2');

-- 5. The email switch makes no difference: the alert under the bell still arrives.
update public.profiles set notify_email = false where id = pg_temp.b();
select pg_temp.must_be('5', pg_temp.more('jelutong'), '2 2');

-- 6. B becomes an admin. Admins get no alerts, so they do not count.
update public.profiles set role = 'admin' where id = pg_temp.b();
select pg_temp.must_be('6', pg_temp.more('jelutong'), '1 1');
update public.profiles set role = 'public' where id = pg_temp.b();

-- 7. A stops following one area, but still follows the other: the total stays the same.
delete from public.area_subscriptions where user_id = pg_temp.a() and area_id = 'gelugor';
select pg_temp.must_be('7', pg_temp.more('gelugor'), '0 2');

-- 8. Only an admin who typed the 6-digit code gets the numbers.
do $$
declare
  who record;
begin
  for who in select * from (values
    ('a citizen', pg_temp.a(), 'aal1'),
    ('a citizen with a 6-digit code', pg_temp.a(), 'aal2'),
    ('an admin who did not type the code', pg_temp.d(), 'aal1'),
    ('somebody without an account', 'eeeeeeee-0000-4000-8000-000000000005'::uuid, 'aal2')) as people(name, id, level) loop
    begin
      perform pg_temp.ask(who.id, who.level);
      raise exception 'FAIL 8: % can see the numbers', who.name;
    exception when insufficient_privilege then null; -- expected; this also undoes the "set role"
    end;
  end loop;
end $$;

-- 9. A guest may not even call it. And there is no way around it through the function behind it.
do $$
declare
  command text;
begin
  perform set_config('request.jwt.claims', '', true);
  foreach command in array array['select public.follower_counts()', 'select private.count_followers()'] loop
    begin
      set local role anon;
      execute command;
      raise exception 'FAIL 9a: a guest may run: %', command;
    exception when insufficient_privilege then null; -- expected
    end;
  end loop;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.a(), 'role', 'authenticated', 'aal', 'aal1')::text, true);
  begin
    set local role authenticated;
    perform private.count_followers();
    raise exception 'FAIL 9b: a citizen gets the numbers from private.count_followers';
  exception when insufficient_privilege then null; -- expected
  end;
  if has_function_privilege('anon', 'public.follower_counts()', 'execute') or has_function_privilege('anon', 'private.count_followers()', 'execute') then
    raise exception 'FAIL 9c: guests have the right to call a function that is not for them';
  end if;
end $$;

-- 10. The admin still cannot see who follows an area: the list itself stays closed.
do $$
declare seen int;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.d(), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into seen from public.area_subscriptions;
  reset role;
  if seen <> 0 then raise exception 'FAIL 10: the admin can read % lines of who follows what', seen; end if;
end $$;

-- 11. Deleted accounts do not count: everything is as before the test.
delete from auth.users where id in (pg_temp.a(), pg_temp.b());
select pg_temp.must_be('11', pg_temp.more('jelutong'), '0 0');

rollback;
