-- Tests for the photos of citizen reports: the table report_images, the private bucket
-- 'report-photos' and the photos in submit_report (migration report_photos).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users, reports and photo rows never stay in the database. No real file is stored.
--
-- Who we test: a guest, citizen A, citizen B, admin D before the 6-digit code (aal1) and after it (aal2).

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}');

-- Only the database owner can give the admin role (see supabase/README.md).
update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';

insert into public.roadblocks (id, road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, phase_index, description) values
  ('11111111-0000-4000-8000-000000000001', 'Photo test: Jalan Satu', 'jelutong',
    extensions.st_setsrid(extensions.st_makepoint(100.3262, 5.388), 4326), 'full', array['car'], 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.');

-- 1. The bucket is private, holds JPG photos only, and at most 1 MB each.
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'report-photos' and not public
                 and file_size_limit = 1048576 and allowed_mime_types = array['image/jpeg']) then
    raise exception 'FAIL 1: the report-photos bucket is missing or has the wrong settings';
  end if;
end $$;

-- ===== Citizen A =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "email": "citizen-a@rls-test.invalid"}', true);

-- 2. A can store photos in their own folder, under a random name.
insert into storage.objects (bucket_id, name) values
  ('report-photos', 'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000001.jpg'),
  ('report-photos', 'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000002.jpg'),
  ('report-photos', 'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000003.jpg');

-- 3. But not in someone else's folder, and not under a name someone typed.
do $$
declare wrong text;
begin
  foreach wrong in array array[
    'bbbbbbbb-0000-4000-8000-000000000002/a1a1a1a1-0000-4000-8000-000000000009.jpg', -- the folder of B
    'a1a1a1a1-0000-4000-8000-000000000009.jpg',                                      -- no folder
    'aaaaaaaa-0000-4000-8000-000000000001/holiday.jpg',                              -- a typed name
    'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000009.html', -- not a photo
    'aaaaaaaa-0000-4000-8000-000000000001/x/a1a1a1a1-0000-4000-8000-000000000009.jpg'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('report-photos', wrong);
      raise exception 'FAIL 3: citizen A stored a photo as %', wrong;
    exception when insufficient_privilege then null; -- expected: refused by the storage rule
    end;
  end loop;
end $$;

-- 4. A sends a report with two photos. They are saved with the text, in the same order.
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'safety-hazard', now(), 'The barrier fell on the road.',
    array['aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000002.jpg',
          'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000001.jpg']);
  perform set_config('test.report', answer ->> 'id', true);
  if (select string_agg(entry_no || '.' || photo_no || ':' || right(path, 5), ',' order by photo_no) from public.report_images)
     is distinct from '0.1:2.jpg,0.2:1.jpg' then
    raise exception 'FAIL 4: the photos were not saved in order';
  end if;
end $$;

-- 5. A report without photos still works, also the way the app called it before this migration.
do $$
declare answer jsonb;
begin
  answer := public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'An update without any photo.');
  if not (answer ->> 'update')::boolean or (select count(*) from public.report_images) <> 2 then
    raise exception 'FAIL 5: the update without photos gave %', answer;
  end if;
end $$;

-- 6. Wrong photos are refused, and the text is then not saved either.
do $$
declare before int := (select count(*) from public.report_entries);
begin
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'A photo that was never uploaded.',
      array['aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000008.jpg']);
    raise exception 'FAIL 6a: a photo that does not exist was saved';
  exception when insufficient_privilege then null; end;
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'A photo that is used already.',
      array['aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000001.jpg']);
    raise exception 'FAIL 6b: one photo was used two times';
  exception when unique_violation then null; end;
  begin
    -- Five real, different files. The error below also takes these five files away again.
    insert into storage.objects (bucket_id, name)
    select 'report-photos', 'aaaaaaaa-0000-4000-8000-000000000001/a5a5a5a5-0000-4000-8000-00000000000' || n || '.jpg' from generate_series(1, 5) n;
    perform public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'Five photos with one text.',
      (select array_agg('aaaaaaaa-0000-4000-8000-000000000001/a5a5a5a5-0000-4000-8000-00000000000' || n || '.jpg') from generate_series(1, 5) n));
    raise exception 'FAIL 6c: five photos were saved';
  exception when check_violation then null; end;
  if (select count(*) from public.report_entries) <> before then
    raise exception 'FAIL 6d: a refused photo left its text behind';
  end if;
end $$;

-- 7. A photo number above 4 is refused, also without our function.
do $$
begin
  insert into public.report_images (report_id, entry_no, photo_no, path)
  values (current_setting('test.report')::bigint, 0, 5, 'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000003.jpg');
  raise exception 'FAIL 7: a fifth photo was saved';
exception when check_violation then null; -- expected
end $$;

-- 8. A cannot change or delete a saved photo row.
do $$
begin
  begin
    update public.report_images set photo_no = 4;
    raise exception 'FAIL 8a: citizen A changed a photo row';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.report_images;
    raise exception 'FAIL 8b: citizen A deleted a photo row';
  exception when insufficient_privilege then null; end;
end $$;

-- 9. A can delete a file that no report uses (our server does this when saving failed), but never one
-- that a report uses.
do $$
declare changed int;
begin
  -- Act like the Storage API, which turns this setting on before it deletes.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'report-photos';
  get diagnostics changed = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  if changed <> 1 or (select count(*) from storage.objects where bucket_id = 'report-photos') <> 2 then
    raise exception 'FAIL 9: % files were deleted, only the unused one may go', changed;
  end if;
end $$;
insert into storage.objects (bucket_id, name) values
  ('report-photos', 'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000003.jpg');
reset role;

-- 10. A photo can only come together with its text. Here the text was sent one minute ago.
update public.report_entries set observed_at = observed_at - interval '1 minute', created_at = created_at - interval '1 minute'
where report_id = current_setting('test.report')::bigint;
set local role authenticated;
do $$
begin
  insert into public.report_images (report_id, entry_no, photo_no, path)
  values (current_setting('test.report')::bigint, 1, 1, 'aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000003.jpg');
  raise exception 'FAIL 10: a photo was added to a text that was already sent';
exception when insufficient_privilege then null; -- expected: refused by the row rule
end $$;

-- ===== Citizen B =====
select set_config('request.jwt.claims',
  '{"sub": "bbbbbbbb-0000-4000-8000-000000000002", "role": "authenticated", "email": "citizen-b@rls-test.invalid"}', true);

-- 11. B sees nothing of A's photos: not the rows and not the files. And B cannot delete a file of A.
do $$
declare changed int;
begin
  if exists (select 1 from public.report_images) then raise exception 'FAIL 11a: citizen B sees the photo rows of citizen A'; end if;
  if exists (select 1 from storage.objects where bucket_id = 'report-photos') then
    raise exception 'FAIL 11b: citizen B sees the photo files of citizen A';
  end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'report-photos';
  get diagnostics changed = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  if changed <> 0 then raise exception 'FAIL 11c: citizen B deleted a photo of citizen A'; end if;
end $$;

-- 12. B cannot use a file of A in a report of their own, and cannot add a photo to the report of A.
do $$
begin
  begin
    perform public.submit_report('11111111-0000-4000-8000-000000000001', 'other', now(), 'With a photo of someone else.',
      array['aaaaaaaa-0000-4000-8000-000000000001/a1a1a1a1-0000-4000-8000-000000000003.jpg']);
    raise exception 'FAIL 12a: citizen B used a photo of citizen A';
  exception when insufficient_privilege then null; end;
  insert into storage.objects (bucket_id, name) values
    ('report-photos', 'bbbbbbbb-0000-4000-8000-000000000002/b1b1b1b1-0000-4000-8000-000000000001.jpg');
  begin
    insert into public.report_images (report_id, entry_no, photo_no, path)
    values (current_setting('test.report')::bigint, 0, 3, 'bbbbbbbb-0000-4000-8000-000000000002/b1b1b1b1-0000-4000-8000-000000000001.jpg');
    raise exception 'FAIL 12b: citizen B put a photo in the report of citizen A';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ===== A guest (not signed in) =====
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

-- 13. A guest sees no photo and cannot store one.
do $$
begin
  begin
    perform 1 from public.report_images;
    raise exception 'FAIL 13a: a guest can read the photo rows';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from storage.objects where bucket_id = 'report-photos') then
    raise exception 'FAIL 13b: a guest sees the photo files';
  end if;
  begin
    insert into storage.objects (bucket_id, name) values
      ('report-photos', 'aaaaaaaa-0000-4000-8000-000000000001/c1c1c1c1-0000-4000-8000-000000000001.jpg');
    raise exception 'FAIL 13c: a guest stored a photo';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ===== Admin D before the 6-digit code (aal1) =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal1", "email": "admin-d@rls-test.invalid"}', true);

-- 14. With only a password, an admin sees no photo.
do $$
begin
  if exists (select 1 from public.report_images) or exists (select 1 from storage.objects where bucket_id = 'report-photos') then
    raise exception 'FAIL 14: an admin without the 6-digit code sees photos';
  end if;
end $$;

-- ===== Admin D after two-step sign-in (aal2) =====
select set_config('request.jwt.claims',
  '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated", "aal": "aal2", "email": "admin-d@rls-test.invalid"}', true);

-- 15. Now the admin sees the photos, but cannot store, change or delete one.
do $$
declare changed int;
begin
  if (select count(*) from public.report_images where report_id = current_setting('test.report')::bigint) <> 2 then
    raise exception 'FAIL 15a: the admin does not see the 2 photo rows';
  end if;
  if (select count(*) from storage.objects where bucket_id = 'report-photos' and name like 'aaaaaaaa-0000-4000-8000-000000000001/%') <> 3 then
    raise exception 'FAIL 15b: the admin does not see the files';
  end if;
  begin
    insert into storage.objects (bucket_id, name) values
      ('report-photos', 'dddddddd-0000-4000-8000-000000000004/d1d1d1d1-0000-4000-8000-000000000001.jpg');
    raise exception 'FAIL 15c: an admin stored a report photo';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.report_images;
    raise exception 'FAIL 15d: an admin deleted a photo row';
  exception when insufficient_privilege then null; end;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'report-photos';
  get diagnostics changed = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  if changed <> 0 then raise exception 'FAIL 15e: an admin deleted a photo file'; end if;
end $$;
reset role;

-- 16. After an admin has viewed the report, A still sees the photos.
update public.reports set viewed_at = now() where id = current_setting('test.report')::bigint;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "aaaaaaaa-0000-4000-8000-000000000001", "role": "authenticated", "email": "citizen-a@rls-test.invalid"}', true);
do $$
begin
  if (select count(*) from public.report_images) <> 2 then raise exception 'FAIL 16: citizen A lost the photos'; end if;
end $$;
reset role;

-- 17. Deleting an account deletes its photo rows together with its reports.
do $$
begin
  delete from auth.users where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if exists (select 1 from public.report_images where report_id = current_setting('test.report')::bigint) then
    raise exception 'FAIL 17: the photo rows of a deleted account are still saved';
  end if;
end $$;

rollback;
