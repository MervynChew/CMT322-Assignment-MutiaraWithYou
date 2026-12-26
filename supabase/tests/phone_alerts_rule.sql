-- Tests for the rule "WhatsApp and SMS need a phone number" (migration phone_alerts_need_phone).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the two test users never stay in the database.

begin;

-- Citizen A has no phone. Citizen B signed up with a phone (a made-up number).
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B", "phone": "012-345 6789"}');

-- From here on we act as citizen A: signed in, with A's user id inside the login token.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);

-- 1. A cannot turn on SMS without a phone number.
do $$
begin
  update public.profiles set notify_sms = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 1: citizen A turned on SMS with no phone number';
exception when check_violation then null; -- expected: the rule refuses it
end $$;

-- 2. A cannot turn on WhatsApp without a phone number.
do $$
begin
  update public.profiles set notify_whatsapp = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 2: citizen A turned on WhatsApp with no phone number';
exception when check_violation then null; -- expected: the rule refuses it
end $$;

-- 3. A phone made only of spaces does not count as a phone number.
do $$
begin
  update public.profiles set phone = '   ', notify_sms = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 3: a phone of only spaces was enough to turn on SMS';
exception when check_violation then null; -- expected: the rule refuses it
end $$;

-- 4. A can still turn on email and smart location, which need no phone.
do $$
declare changed int;
begin
  update public.profiles set notify_email = true, smart_location = true
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 4: citizen A could not turn on email and smart location';
  end if;
end $$;

-- Now act as citizen B, who has a phone number.
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated"}', true);

-- 5. B can turn on WhatsApp and SMS.
do $$
declare changed int;
begin
  update public.profiles set notify_whatsapp = true, notify_sms = true
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 5: citizen B (with a phone) could not turn on WhatsApp and SMS';
  end if;
end $$;

-- 6. B cannot remove the phone while WhatsApp or SMS is still on.
do $$
begin
  update public.profiles set phone = null where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  raise exception 'FAIL 6: citizen B removed the phone while WhatsApp and SMS were on';
exception when check_violation then null; -- expected: the rule refuses it
end $$;

-- 7. B can remove the phone and turn both off in the same save (what our app does).
do $$
declare changed int;
begin
  update public.profiles set phone = null, notify_whatsapp = false, notify_sms = false
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 7: citizen B could not remove the phone together with the switches';
  end if;
end $$;

-- Back to the database owner, to check what really happened.
reset role;

-- 8. Nobody ended up with WhatsApp or SMS on and no phone number.
do $$
begin
  if exists (select 1 from public.profiles
             where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002')
               and (notify_whatsapp or notify_sms)
               and btrim(coalesce(phone, '')) = '') then
    raise exception 'FAIL 8: a test user has WhatsApp or SMS on with no phone number';
  end if;
  if not exists (select 1 from public.profiles
                 where id = 'aaaaaaaa-0000-4000-8000-000000000001' and notify_email and smart_location) then
    raise exception 'FAIL 8b: citizen A''s email and smart location were not saved';
  end if;
end $$;

rollback;
