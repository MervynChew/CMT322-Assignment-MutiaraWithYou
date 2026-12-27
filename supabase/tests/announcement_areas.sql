-- Tests for the column public.announcements.area_ids (migration add_announcement_areas).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users and announcements never stay in the database.
--
-- Who we test: a guest, citizen A, citizen B, admin D before the 6-digit code (aal1) and after it (aal2).

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

-- ===== Admin D after two-step sign-in (aal2) =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 1. A verified admin can publish for two areas, and one for all areas, in the same insert.
do $$
begin
  insert into public.announcements (title, body, area_ids) values
    ('Area test: two areas', 'Lane closed for piling works.', array['jelutong', 'gelugor']),
    ('Area test: all areas', 'The hotline number has changed.', '{}');
  if (select area_ids from public.announcements where title = 'Area test: two areas')
     is distinct from array['jelutong', 'gelugor'] then
    raise exception 'FAIL 1: the areas were not saved as sent';
  end if;
end $$;

-- 2. An announcement saved without the column (an older version of the app) is for all areas.
do $$
begin
  insert into public.announcements (title, body) values ('Area test: no column', 'Sent by an older version.');
  if (select cardinality(area_ids) from public.announcements where title = 'Area test: no column') <> 0 then
    raise exception 'FAIL 2: a missing location did not become "all areas"';
  end if;
end $$;

-- 3. An area that does not exist is refused, even next to a real one.
do $$
begin
  insert into public.announcements (title, body, area_ids)
  values ('Area test: unknown', 'An area that does not exist.', array['jelutong', 'kuala-lumpur']);
  raise exception 'FAIL 3: an unknown area was saved';
exception when check_violation then null; -- expected
end $$;

-- 4. The same area twice is refused.
do $$
begin
  insert into public.announcements (title, body, area_ids)
  values ('Area test: twice', 'The same area two times.', array['jelutong', 'jelutong']);
  raise exception 'FAIL 4: the same area was saved twice';
exception when check_violation then null; -- expected
end $$;

-- 5. An empty value (null) is refused, inside the list and instead of the list.
do $$
begin
  insert into public.announcements (title, body, area_ids)
  values ('Area test: null inside', 'An empty value in the list.', array['jelutong', null]);
  raise exception 'FAIL 5a: an empty value inside the list was saved';
exception when check_violation then null; -- expected
end $$;

do $$
begin
  insert into public.announcements (title, body, area_ids) values ('Area test: null', 'No list at all.', null);
  raise exception 'FAIL 5b: an empty value instead of a list was saved';
exception when not_null_violation or check_violation then null; -- expected
end $$;

-- 6. A list of lists is refused (the app could not read it).
do $$
begin
  insert into public.announcements (title, body, area_ids)
  values ('Area test: nested', 'A list inside a list.', array[array['jelutong', 'gelugor']]);
  raise exception 'FAIL 6: a list of lists was saved';
exception when check_violation then null; -- expected
end $$;

-- 7. If one announcement in a post has a wrong area, none of the post is saved.
do $$
begin
  begin
    insert into public.announcements (title, body, area_ids) values
      ('Area test: good one', 'This one is fine by itself.', array['queensbay']),
      ('Area test: bad one', 'This one has an unknown area.', array['kuala-lumpur']);
  exception when check_violation then null; -- expected
  end;
  if exists (select 1 from public.announcements where title in ('Area test: good one', 'Area test: bad one')) then
    raise exception 'FAIL 7: half of a post was saved';
  end if;
end $$;

-- 8. A verified admin can change the areas, but not to an unknown one.
do $$
declare changed int;
begin
  update public.announcements set area_ids = array['batu-maung'] where title = 'Area test: two areas';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 8a: the admin could not change the areas';
  end if;
end $$;

do $$
begin
  update public.announcements set area_ids = array['kuala-lumpur'] where title = 'Area test: two areas';
  raise exception 'FAIL 8b: the areas were changed to an unknown area';
exception when check_violation then null; -- expected
end $$;

-- ===== People who may not change the areas: nothing changes =====

-- 9. Admin D before the 6-digit code (aal1).
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1"}', true);
do $$
declare changed int;
begin
  update public.announcements set area_ids = '{}' where title = 'Area test: two areas';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 9: an admin without the 6-digit code changed the areas';
  end if;
end $$;

-- 10. Citizen A: can read the areas, cannot change them.
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated"}', true);
do $$
declare changed int;
begin
  if (select area_ids from public.announcements where title = 'Area test: two areas')
     is distinct from array['batu-maung'] then
    raise exception 'FAIL 10a: citizen A cannot read the areas';
  end if;
  update public.announcements set area_ids = '{}' where title = 'Area test: two areas';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 10b: citizen A changed the areas';
  end if;
end $$;

-- 11. Citizen B: the same.
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated"}', true);
do $$
declare changed int;
begin
  update public.announcements set area_ids = '{}' where title = 'Area test: two areas';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 11: citizen B changed the areas';
  end if;
end $$;

-- 12. A guest: can read the areas, has no right to change them.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
do $$
begin
  if (select area_ids from public.announcements where title = 'Area test: two areas')
     is distinct from array['batu-maung'] then
    raise exception 'FAIL 12a: a guest cannot read the areas';
  end if;
end $$;

do $$
begin
  update public.announcements set area_ids = '{}';
  raise exception 'FAIL 12b: a guest changed the areas';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;

reset role;
rollback;
