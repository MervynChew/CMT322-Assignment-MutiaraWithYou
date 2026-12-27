-- Tests for public.areas and public.area_subscriptions (migration create_areas).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users and the areas they follow never stay in the database.
--
-- Who we test: a guest, citizen A, citizen B, and admin D after two-step sign-in (aal2).

begin;

-- Two citizens and one admin, created the way a sign-up creates them.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

-- ===== A guest (not signed in) =====
set local role anon;

-- 1. A guest can read the 11 areas.
do $$
begin
  if (select count(*) from public.areas) <> 11 then
    raise exception 'FAIL 1: a guest does not see the 11 areas';
  end if;
end $$;

-- 2. A guest cannot see who follows what.
do $$
begin
  perform 1 from public.area_subscriptions;
  raise exception 'FAIL 2: a guest could read who follows which area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- 3. A guest cannot follow an area.
do $$
begin
  insert into public.area_subscriptions (area_id) values ('jelutong');
  raise exception 'FAIL 3: a guest could follow an area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- 4. A guest cannot change the area list.
do $$
begin
  update public.areas set name = 'Hacked' where id = 'jelutong';
  raise exception 'FAIL 4: a guest could rename an area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;
reset role;

-- ===== Citizen A: signed in, with A's user id inside the login token =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);

-- 5. A can follow two areas, and the database fills in that it is A.
do $$
begin
  insert into public.area_subscriptions (area_id) values ('jelutong'), ('gelugor');
  if (select count(*) from public.area_subscriptions
      where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') <> 2 then
    raise exception 'FAIL 5: citizen A could not follow areas, or the wrong person was filled in';
  end if;
end $$;

-- 6. A cannot follow the same area twice.
do $$
begin
  insert into public.area_subscriptions (area_id) values ('jelutong');
  raise exception 'FAIL 6: citizen A follows the same area twice';
exception when unique_violation then null; -- expected
end $$;

-- 7. A cannot follow an area that does not exist.
do $$
begin
  insert into public.area_subscriptions (area_id) values ('kuala-lumpur');
  raise exception 'FAIL 7: citizen A follows an area that does not exist';
exception when foreign_key_violation then null; -- expected
end $$;

-- 8. A cannot follow an area in B's name.
do $$
begin
  insert into public.area_subscriptions (user_id, area_id)
  values ('bbbbbbbb-0000-4000-8000-000000000002', 'jelutong');
  raise exception 'FAIL 8: citizen A followed an area for citizen B';
exception when insufficient_privilege then null; -- expected: permission denied for that column
end $$;

-- 9. A cannot hand their row over to B: rows cannot be edited at all.
do $$
begin
  update public.area_subscriptions set user_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  raise exception 'FAIL 9: citizen A changed who a row belongs to';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- 10. A citizen cannot add, rename or delete an area.
do $$
begin
  insert into public.areas (id, name, sort_order) values ('new-area', 'New Area', 99);
  raise exception 'FAIL 10a: a citizen added an area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

do $$
begin
  update public.areas set name = 'Hacked' where id = 'jelutong';
  raise exception 'FAIL 10b: a citizen renamed an area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

do $$
begin
  delete from public.areas where id = 'queensbay';
  raise exception 'FAIL 10c: a citizen deleted an area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- ===== Citizen B =====
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated"}', true);

-- 11. B sees none of A's areas.
do $$
begin
  if exists (select 1 from public.area_subscriptions) then
    raise exception 'FAIL 11: citizen B can see the areas of citizen A';
  end if;
end $$;

-- 12. B cannot remove A's areas (the rows are invisible to B, so nothing is deleted).
do $$
declare removed int;
begin
  delete from public.area_subscriptions where user_id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics removed = row_count;
  if removed <> 0 then
    raise exception 'FAIL 12: citizen B removed the areas of citizen A';
  end if;
end $$;

-- 13. B can follow an area that A follows too.
do $$
begin
  insert into public.area_subscriptions (area_id) values ('jelutong');
  if (select count(*) from public.area_subscriptions) <> 1 then
    raise exception 'FAIL 13: citizen B could not follow the same area as citizen A';
  end if;
end $$;

-- ===== Admin D, after two-step sign-in =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 14. An admin cannot follow an area.
do $$
begin
  insert into public.area_subscriptions (area_id) values ('jelutong');
  raise exception 'FAIL 14: an admin followed an area';
exception when insufficient_privilege then null; -- expected: the row rule refuses it
end $$;

-- 15. An admin cannot see who follows which area.
do $$
begin
  if exists (select 1 from public.area_subscriptions) then
    raise exception 'FAIL 15: an admin can see who follows which area';
  end if;
end $$;

-- 16. An admin cannot change the area list through the website either.
do $$
begin
  update public.areas set name = 'Hacked' where id = 'jelutong';
  raise exception 'FAIL 16: an admin renamed an area';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

-- ===== Citizen A again =====
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);

-- 17. A can stop following one area; the other one stays.
do $$
begin
  delete from public.area_subscriptions where area_id = 'gelugor';
  if (select string_agg(area_id, ',') from public.area_subscriptions) is distinct from 'jelutong' then
    raise exception 'FAIL 17: citizen A does not follow exactly jelutong after stopping gelugor';
  end if;
end $$;

-- Back to the database owner, to check what really happened.
reset role;

-- 18. A's delete did not touch B's row, and nothing else was saved.
do $$
begin
  if (select count(*) from public.area_subscriptions
      where user_id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002',
                        'dddddddd-0000-4000-8000-000000000004')) <> 2 then
    raise exception 'FAIL 18: there should be exactly one row for A and one for B';
  end if;
end $$;

-- 19. An area that people follow cannot be deleted by mistake, not even by the owner.
do $$
begin
  delete from public.areas where id = 'jelutong';
  raise exception 'FAIL 19: an area with followers was deleted';
exception when foreign_key_violation or restrict_violation then null; -- expected
end $$;

-- 20. "Remove all areas": even a delete with no filter removes only A's own rows.
set local role authenticated;
do $$
declare removed int;
begin
  delete from public.area_subscriptions;
  get diagnostics removed = row_count;
  if removed <> 1 then
    raise exception 'FAIL 20a: citizen A removed % rows instead of only their own 1', removed;
  end if;
  -- A follows one area again, so the next test has something to delete.
  insert into public.area_subscriptions (area_id) values ('queensbay');
end $$;
reset role;

do $$
begin
  if (select count(*) from public.area_subscriptions
      where user_id = 'bbbbbbbb-0000-4000-8000-000000000002') <> 1 then
    raise exception 'FAIL 20b: citizen A removed the areas of citizen B';
  end if;
end $$;

-- 21. Deleting an account also deletes what it followed.
do $$
begin
  delete from auth.users where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if exists (select 1 from public.area_subscriptions
             where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') then
    raise exception 'FAIL 21: the areas of a deleted account are still saved';
  end if;
end $$;

rollback;
