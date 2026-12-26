-- Tests for public.announcements and the 'announcement-pdfs' bucket (migration create_announcements).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users, announcements and files never stay in the database.
--
-- Who we test: a guest, citizen A, citizen B, admin D before the 6-digit code (aal1),
-- and admin D after it (aal2). Only the last one may add, change or delete anything.

begin;

-- Two citizens and one admin, created the way a sign-up creates them.
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

-- 1. The bucket is public (the PDFs are public notices), holds PDFs only, and at most 5 MB each.
do $$
begin
  if not exists (select 1 from storage.buckets
                 where id = 'announcement-pdfs' and public
                   and file_size_limit = 5242880
                   and allowed_mime_types = array['application/pdf']) then
    raise exception 'FAIL 1: the announcement-pdfs bucket is missing or has the wrong settings';
  end if;
end $$;

-- ===== Admin D after two-step sign-in (aal2) =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 2. A verified admin can publish, and the database fills in who wrote it.
do $$
begin
  insert into public.announcements (title, body, priority, period_start, period_end)
  values ('RLS test: night closure', 'Lane closed from 11 pm to 5 am for piling works.', 'urgent', '2027-01-05', '2027-01-10');
  if not exists (select 1 from public.announcements
                 where title = 'RLS test: night closure'
                   and created_by = 'dddddddd-0000-4000-8000-000000000004'
                   and author_name = 'Admin D') then
    raise exception 'FAIL 2: the admin could not publish, or the author was not filled in';
  end if;
end $$;

-- 3. Nobody can choose the author name: the database always uses the signed-in admin's own name.
do $$
begin
  insert into public.announcements (title, body, author_name)
  values ('RLS test: fake author', 'Posted in someone else''s name.', 'Someone Else');
  raise exception 'FAIL 3: the admin chose the author name';
exception when insufficient_privilege then null; -- expected: permission denied for that column
end $$;

-- 4. Nobody can post in another person's account (created_by).
do $$
begin
  insert into public.announcements (title, body, created_by)
  values ('RLS test: fake account', 'Posted as citizen A.', 'aaaaaaaa-0000-4000-8000-000000000001');
  raise exception 'FAIL 4: the admin chose created_by';
exception when insufficient_privilege then null; -- expected: permission denied for that column
end $$;

-- 5. The period cannot end before it starts.
do $$
begin
  insert into public.announcements (title, body, period_start, period_end)
  values ('RLS test: bad period', 'Ends before it starts.', '2027-01-10', '2027-01-05');
  raise exception 'FAIL 5: a period that ends before it starts was saved';
exception when check_violation then null; -- expected
end $$;

-- 6. Priority is only info, important or urgent.
do $$
begin
  insert into public.announcements (title, body, priority)
  values ('RLS test: bad priority', 'Not one of the three.', 'panic');
  raise exception 'FAIL 6: an unknown priority was saved';
exception when check_violation then null; -- expected
end $$;

-- 7. Title and details have a minimum and maximum length.
do $$
begin
  insert into public.announcements (title, body) values ('Hi', 'Too short a title here.');
  raise exception 'FAIL 7: a 2-letter title was saved';
exception when check_violation then null; -- expected
end $$;

-- 8. A PDF path is always a random id + ".pdf" (never a name someone typed), and comes with its file name.
do $$
begin
  insert into public.announcements (title, body, pdf_path, pdf_name)
  values ('RLS test: bad path', 'Path someone typed.', '../other-bucket/plan.pdf', 'plan.pdf');
  raise exception 'FAIL 8a: a PDF path that is not a random id was saved';
exception when check_violation then null; -- expected
end $$;

do $$
begin
  insert into public.announcements (title, body, pdf_name)
  values ('RLS test: name only', 'A file name without a file.', 'plan.pdf');
  raise exception 'FAIL 8b: a PDF name without a PDF path was saved';
exception when check_violation then null; -- expected
end $$;

-- 9. A verified admin can edit the title, details, dates and priority.
do $$
declare changed int;
begin
  update public.announcements set priority = 'important', body = 'Lane closed from 11 pm to 6 am for piling works.'
  where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 9: the admin could not edit an announcement';
  end if;
end $$;

-- 10. Even a verified admin cannot change who wrote it.
do $$
begin
  update public.announcements set author_name = 'Someone Else' where title = 'RLS test: night closure';
  raise exception 'FAIL 10: the admin changed the author name';
exception when insufficient_privilege then null; -- expected: permission denied for that column
end $$;

-- 11. A verified admin can store a PDF whose name is a random id + ".pdf".
do $$
begin
  insert into storage.objects (bucket_id, name)
  values ('announcement-pdfs', '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b.pdf');
exception when insufficient_privilege then
  raise exception 'FAIL 11: the admin could not store a PDF';
end $$;

-- 12. ...but not a file with any other name.
do $$
begin
  insert into storage.objects (bucket_id, name) values ('announcement-pdfs', 'notes/plan.exe');
  raise exception 'FAIL 12: the admin stored a file whose name is not a random id + ".pdf"';
exception when insufficient_privilege then null; -- expected: refused by the bucket rule
end $$;

-- 13. A verified admin can see the stored PDFs (the Storage API needs this to delete one).
do $$
begin
  if (select count(*) from storage.objects where bucket_id = 'announcement-pdfs'
      and name = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b.pdf') <> 1 then
    raise exception 'FAIL 13: the admin cannot see the stored PDF';
  end if;
end $$;

-- ===== Admin D before the 6-digit code (aal1): password only =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1"}', true);

-- 14. Without the code, the admin cannot publish.
do $$
begin
  insert into public.announcements (title, body) values ('RLS test: no code', 'Admin without the 6-digit code.');
  raise exception 'FAIL 14: an admin without the 6-digit code published';
exception when insufficient_privilege then null; -- expected: refused by the row rule
end $$;

-- 15. Without the code, the admin cannot edit or delete (nothing changes).
do $$
declare changed int;
begin
  update public.announcements set title = 'RLS test: changed without code' where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 15a: an admin without the 6-digit code edited an announcement';
  end if;
  delete from public.announcements where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 15b: an admin without the 6-digit code deleted an announcement';
  end if;
end $$;

-- 16. Without the code, the admin cannot store a PDF.
do $$
begin
  insert into storage.objects (bucket_id, name) values ('announcement-pdfs', '2c5f39cb-3fb2-4e4c-b4f6-f02ac6b8744c.pdf');
  raise exception 'FAIL 16: an admin without the 6-digit code stored a PDF';
exception when insufficient_privilege then null; -- expected
end $$;

-- ===== Citizen A =====
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal1"}', true);

-- 17. A citizen can read announcements.
do $$
begin
  if not exists (select 1 from public.announcements where title = 'RLS test: night closure') then
    raise exception 'FAIL 17: citizen A cannot read announcements';
  end if;
end $$;

-- 18. A citizen cannot publish, edit or delete.
do $$
begin
  insert into public.announcements (title, body) values ('RLS test: citizen post', 'A citizen trying to post.');
  raise exception 'FAIL 18a: citizen A published an announcement';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
declare changed int;
begin
  update public.announcements set title = 'RLS test: changed by A' where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 18b: citizen A edited an announcement';
  end if;
  delete from public.announcements where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 18c: citizen A deleted an announcement';
  end if;
end $$;

-- 19. A citizen cannot store a PDF, list the stored ones, or delete one.
do $$
begin
  insert into storage.objects (bucket_id, name) values ('announcement-pdfs', '3d6a4adc-4ac3-4f5d-85a7-a13bd7c9855d.pdf');
  raise exception 'FAIL 19a: citizen A stored a PDF';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
declare changed int;
begin
  if (select count(*) from storage.objects where bucket_id = 'announcement-pdfs') <> 0 then
    raise exception 'FAIL 19b: citizen A can list the stored PDFs';
  end if;
  -- Act like the Storage API, which turns this setting on before it deletes.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'announcement-pdfs';
  get diagnostics changed = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  if changed <> 0 then
    raise exception 'FAIL 19c: citizen A deleted a stored PDF';
  end if;
end $$;

-- 20. Even with a two-step token, a citizen is still not an admin.
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "aal": "aal2"}', true);
do $$
begin
  insert into public.announcements (title, body) values ('RLS test: citizen with 2FA', 'A citizen with two-step sign-in.');
  raise exception 'FAIL 20: citizen A with a two-step token published';
exception when insufficient_privilege then null; -- expected
end $$;

-- ===== Citizen B =====
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "aal": "aal1"}', true);

-- 21. Citizen B reads the same announcements as A, and cannot change them either.
do $$
declare changed int;
begin
  if not exists (select 1 from public.announcements where title = 'RLS test: night closure') then
    raise exception 'FAIL 21a: citizen B cannot read announcements';
  end if;
  update public.announcements set title = 'RLS test: changed by B' where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 21b: citizen B edited an announcement';
  end if;
  delete from public.announcements where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'FAIL 21c: citizen B deleted an announcement';
  end if;
end $$;

-- ===== Guest (not signed in) =====
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

-- 22. A guest can read announcements.
do $$
begin
  if not exists (select 1 from public.announcements where title = 'RLS test: night closure') then
    raise exception 'FAIL 22: a guest cannot read announcements';
  end if;
end $$;

-- 23. A guest cannot publish, edit or delete (guests have no right to write at all).
do $$
begin
  insert into public.announcements (title, body) values ('RLS test: guest post', 'A guest trying to post.');
  raise exception 'FAIL 23a: a guest published an announcement';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  update public.announcements set title = 'RLS test: changed by guest';
  raise exception 'FAIL 23b: a guest edited an announcement';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  delete from public.announcements;
  raise exception 'FAIL 23c: a guest deleted an announcement';
exception when insufficient_privilege then null; -- expected
end $$;

-- 24. A guest cannot store a PDF or list the stored ones.
do $$
begin
  insert into storage.objects (bucket_id, name) values ('announcement-pdfs', '4e7b5bed-5bd4-4a6e-96b8-b24ce8daa66e.pdf');
  raise exception 'FAIL 24a: a guest stored a PDF';
exception when insufficient_privilege then null; -- expected
end $$;

do $$
begin
  if (select count(*) from storage.objects where bucket_id = 'announcement-pdfs') <> 0 then
    raise exception 'FAIL 24b: a guest can list the stored PDFs';
  end if;
end $$;

-- ===== Admin D after two-step sign-in again: clean up through the rules =====
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2"}', true);

-- 25. A verified admin can delete a stored PDF and an announcement.
do $$
declare changed int;
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'announcement-pdfs' and name = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b.pdf';
  get diagnostics changed = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  if changed <> 1 then
    raise exception 'FAIL 25a: the admin could not delete a stored PDF';
  end if;
  delete from public.announcements where title = 'RLS test: night closure';
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'FAIL 25b: the admin could not delete an announcement';
  end if;
end $$;

reset role;
rollback;
