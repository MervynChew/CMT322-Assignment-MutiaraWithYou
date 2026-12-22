-- Tests for public.profiles: who can see and change which rows.
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the two test users never stay in the database.

begin;

-- Two citizens, created the way a sign-up creates them.
-- Citizen B also tries to become admin by sending "role": "admin" with the sign-up.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid',
   '{"full_name": "  Citizen A  ", "phone": "+60 12-345 6789"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid',
   '{"full_name": "Citizen B", "role": "admin"}');

-- 1. Every new user gets a profile with the role "public", even if they ask for admin.
do $$
begin
  if (select count(*) from public.profiles
      where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002')
        and role = 'public') <> 2 then
    raise exception 'FAIL 1: sign-up did not give both users a public profile';
  end if;
end $$;

-- 2. The name and phone come from the sign-up form, without extra spaces.
do $$
begin
  if not exists (select 1 from public.profiles
                 where id = 'aaaaaaaa-0000-4000-8000-000000000001'
                   and full_name = 'Citizen A' and phone = '+60 12-345 6789') then
    raise exception 'FAIL 2: name or phone was not copied from the sign-up';
  end if;
end $$;

-- 3. A guest (not signed in) cannot read any profile.
set local role anon;
do $$
begin
  perform 1 from public.profiles;
  raise exception 'FAIL 3: a guest could read profiles';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;
reset role;

-- From here on we act as citizen A: signed in, with A's user id inside the login token.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);

-- 4. A sees exactly one profile: their own.
do $$
begin
  if (select count(*) from public.profiles) <> 1
     or not exists (select 1 from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001') then
    raise exception 'FAIL 4: citizen A does not see exactly their own profile';
  end if;
end $$;

-- 5. A cannot read B's profile.
do $$
begin
  if exists (select 1 from public.profiles where id = 'bbbbbbbb-0000-4000-8000-000000000002') then
    raise exception 'FAIL 5: citizen A can read citizen B''s profile';
  end if;
end $$;

-- 6. A can change their own name and phone.
do $$
declare changed int;
begin
  update public.profiles set full_name = 'Citizen A Updated', phone = null
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 6: citizen A could not update their own name and phone';
  end if;
end $$;

-- 7. A cannot make themself admin.
do $$
begin
  update public.profiles set role = 'admin' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 7: citizen A changed their own role';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- 8. A cannot change B's name (the row is invisible to A, so nothing is updated).
do $$
declare changed int;
begin
  update public.profiles set full_name = 'Hacked' where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 8: citizen A changed citizen B''s profile';
  end if;
end $$;

-- 9. A cannot add a profile row, for example a fake admin.
do $$
begin
  insert into public.profiles (id, full_name, role)
  values ('cccccccc-0000-4000-8000-000000000003', 'Fake Admin', 'admin');
  raise exception 'FAIL 9: citizen A added a profile';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- 10. A cannot delete a profile.
do $$
begin
  delete from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  raise exception 'FAIL 10: citizen A deleted a profile';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- Back to the database owner, to check what really happened.
reset role;

-- 11. B's profile is unchanged after A's attempts.
do $$
begin
  if (select full_name from public.profiles where id = 'bbbbbbbb-0000-4000-8000-000000000002') <> 'Citizen B' then
    raise exception 'FAIL 11: citizen B''s name was changed';
  end if;
end $$;

-- 12. Deleting an account in Supabase Auth also deletes its profile.
delete from auth.users where id = 'bbbbbbbb-0000-4000-8000-000000000002';
do $$
begin
  if exists (select 1 from public.profiles where id = 'bbbbbbbb-0000-4000-8000-000000000002') then
    raise exception 'FAIL 12: a deleted account left its profile behind';
  end if;
end $$;

rollback;
