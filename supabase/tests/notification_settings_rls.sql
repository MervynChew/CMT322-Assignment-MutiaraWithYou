-- Tests for the notification switches on public.profiles (migration add_notification_settings).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the three test users never stay in the database.

begin;

-- Two citizens and one admin, created the way a sign-up creates them.
-- Citizen A has a (made-up) phone, because WhatsApp and SMS need one (migration phone_alerts_need_phone).
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A", "phone": "012-345 6789"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

-- 1. A new account starts with: email on, WhatsApp off, SMS off, smart location off.
do $$
begin
  if not exists (select 1 from public.profiles
                 where id = 'aaaaaaaa-0000-4000-8000-000000000001'
                   and notify_email and not notify_whatsapp and not notify_sms and not smart_location) then
    raise exception 'FAIL 1: a new account does not start with the default switches';
  end if;
end $$;

-- 2. A guest (not signed in) cannot change any switch.
set local role anon;
do $$
begin
  update public.profiles set notify_sms = true;
  raise exception 'FAIL 2: a guest could change a switch';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;
reset role;

-- From here on we act as citizen A: signed in, with A's user id inside the login token.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);

-- 3. A can change all four of their own switches.
do $$
declare changed int;
begin
  update public.profiles
  set notify_email = false, notify_whatsapp = true, notify_sms = true, smart_location = true
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 3: citizen A could not change their own switches';
  end if;
end $$;

-- 4. A reads back exactly what was saved.
do $$
begin
  if not exists (select 1 from public.profiles
                 where id = 'aaaaaaaa-0000-4000-8000-000000000001'
                   and not notify_email and notify_whatsapp and notify_sms and smart_location) then
    raise exception 'FAIL 4: citizen A does not read back their saved switches';
  end if;
end $$;

-- 5. A cannot change B's switches (the row is invisible to A, so nothing is updated).
do $$
declare changed int;
begin
  update public.profiles set notify_sms = true where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 5: citizen A changed citizen B''s switches';
  end if;
end $$;

-- 6. A cannot slip a role change in with a switch change: the whole update is refused.
do $$
begin
  update public.profiles set notify_sms = false, role = 'admin'
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 6: citizen A changed their role together with a switch';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- 7. A switch is always on or off, never empty (null).
do $$
begin
  update public.profiles set notify_email = null where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 7: a switch was set to empty (null)';
exception when not_null_violation then null; -- expected: the column refuses null
end $$;

-- Now act as admin D, after two-step sign-in (aal2).
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 8. An admin can change their own switch.
do $$
declare changed int;
begin
  update public.profiles set notify_email = false where id = 'dddddddd-0000-4000-8000-000000000004';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 8: the admin could not change their own switch';
  end if;
end $$;

-- 9. An admin cannot change a citizen's switches either (nothing is updated).
do $$
declare changed int;
begin
  update public.profiles set notify_sms = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 9: the admin changed citizen A''s switches';
  end if;
end $$;

-- Back to the database owner, to check what really happened.
reset role;

-- 10. B still has the defaults, A is still a citizen, and A's switches are as A saved them.
do $$
begin
  if not exists (select 1 from public.profiles
                 where id = 'bbbbbbbb-0000-4000-8000-000000000002'
                   and notify_email and not notify_whatsapp and not notify_sms and not smart_location) then
    raise exception 'FAIL 10a: citizen B''s switches were changed';
  end if;
  if (select role from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001') <> 'public' then
    raise exception 'FAIL 10b: citizen A is no longer a citizen';
  end if;
  if not exists (select 1 from public.profiles
                 where id = 'aaaaaaaa-0000-4000-8000-000000000001' and notify_sms) then
    raise exception 'FAIL 10c: someone else changed citizen A''s switches';
  end if;
end $$;

rollback;
