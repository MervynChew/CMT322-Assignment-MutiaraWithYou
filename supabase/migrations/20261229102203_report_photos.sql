-- Photos of citizen reports (FR-16): up to 4 with each text (the first one, or an update).
--
-- The photo files live in the private storage bucket 'report-photos'. The table report_images says
-- which file belongs to which text. submit_report() now saves the text and its photos together.
--
-- A photo has the same rules as its report: the citizen who sent it and verified admins ("aal2") can
-- see it, nobody else. There is no public link to the files. Our server fetches them for each viewer.
--
-- Known limit: deleting an account deletes its reports and photo rows, but the files stay in the
-- bucket, where only a verified admin can still see them. Remove them by hand in Supabase.

-- ---------- Which photo belongs to which text ----------

create table public.report_images (
  -- Used in the address of the photo. Random, so it says nothing about the report or the person.
  id uuid primary key default gen_random_uuid(),
  report_id bigint not null,
  entry_no smallint not null,
  -- 1 to 4, in the order the citizen added them.
  photo_no smallint not null check (photo_no between 1 and 4),
  -- The place of the file in the bucket: <citizen id>/<random id>.jpg. A file is used only once.
  path text not null unique,
  created_at timestamptz not null default now(),
  -- Not two photos with the same number. It is also the index for the foreign key below.
  unique (report_id, entry_no, photo_no),
  foreign key (report_id, entry_no) references public.report_entries (report_id, entry_no) on delete cascade
);

comment on table public.report_images is 'The photos of each report text. Visible to whoever can see the report.';

alter table public.report_images enable row level security;

-- Nobody can change or delete a saved photo.
revoke all on table public.report_images from anon, authenticated;
grant select on table public.report_images to authenticated;
grant insert (report_id, entry_no, photo_no, path) on table public.report_images to authenticated;

-- ---------- The private bucket ----------

-- public = false: a file has no open link. At most 1 MB each, and only JPG, because the browser turns
-- every photo into a small JPG first.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-photos', 'report-photos', false, 1048576, array['image/jpeg']);

-- Citizens only, only in the folder with their own id, and only with a random id + ".jpg" as the name.
create policy "Citizens can upload report photos to their own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'report-photos'
    and split_part(name, '/', 1) = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    and (select role from public.profiles where id = (select auth.uid())) = 'public'
  );

create policy "Citizens can see their own report photos, verified admins all of them"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'report-photos'
    and (split_part(name, '/', 1) = (select auth.uid())::text or (select private.is_verified_admin()))
  );

-- Our server removes the uploaded files again when saving the report failed. A photo that is part of
-- a report can never be removed: a sent report stays as it was sent.
create policy "Citizens can delete their own photos that no report uses"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'report-photos'
    and split_part(name, '/', 1) = (select auth.uid())::text
    and not exists (select 1 from public.report_images i where i.path = name)
  );

-- ---------- Who may see and add the photo rows ----------

-- The question "can you see its report?" goes through the rule of public.reports, so both always agree.
create policy "Photos are visible with their report"
  on public.report_images for select
  to authenticated
  using (exists (select 1 from public.reports r where r.id = report_id));

-- Only to their own report, only until an admin has viewed it, and only together with the text:
-- now() is the start of this transaction, so it equals created_at only when the text is saved in the
-- same call. The file must be there already, in their own folder.
create policy "Citizens can add photos together with their own text"
  on public.report_images for insert
  to authenticated
  with check (
    split_part(path, '/', 1) = (select auth.uid())::text
    and exists (select 1 from storage.objects o where o.bucket_id = 'report-photos' and o.name = path)
    and exists (
      select 1 from public.report_entries e
      join public.reports r on r.id = e.report_id
      where e.report_id = report_images.report_id and e.entry_no = report_images.entry_no
        and e.created_at = now()
        and r.citizen_id = (select auth.uid())
        and r.viewed_at is null
    )
  );

-- ---------- Sending a report with photos ----------

-- The same function as before, with one more input: the places of the uploaded photos, in order.
-- Without photos it works as before, so the old way of calling it stays right.
-- security invoker: it has no more rights than the person who calls it, so every rule above applies.
drop function public.submit_report(uuid, text, timestamptz, text);

create function public.submit_report(target uuid, category text, observed_at timestamptz, note text, photos text[] default '{}')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  open_id bigint;
  next_no smallint := 0;
begin
  if not exists (
    select 1 from public.roadblocks r
    where r.id = target and r.archive_reason is null and r.status <> 'completed'
  ) then
    raise exception 'this roadblock is not on the map any more' using errcode = 'no_data_found';
  end if;

  select r.id into open_id from public.reports r
  where r.citizen_id = (select auth.uid()) and r.roadblock_id = target and r.viewed_at is null;

  if open_id is null then
    insert into public.reports (roadblock_id) values (target) returning id into open_id;
  else
    select coalesce(max(e.entry_no) + 1, 0) into next_no from public.report_entries e where e.report_id = open_id;
    if next_no > 10 then
      raise exception 'this report has no updates left' using errcode = 'too_many_rows';
    end if;
  end if;

  insert into public.report_entries (report_id, entry_no, category, observed_at, note)
  values (open_id, next_no, submit_report.category, submit_report.observed_at, submit_report.note);

  -- A wrong photo stops everything: then the text is not saved either.
  insert into public.report_images (report_id, entry_no, photo_no, path)
  select open_id, next_no, p.photo_no, p.path
  from unnest(submit_report.photos) with ordinality as p (path, photo_no);

  return jsonb_build_object('id', open_id, 'update', next_no > 0);
end;
$$;

comment on function public.submit_report(uuid, text, timestamptz, text, text[]) is 'Sends a report about a roadblock, or adds an update to the open one, with up to 4 photos. Citizens only (the row rules check it).';

revoke all on function public.submit_report(uuid, text, timestamptz, text, text[]) from public, anon;
grant execute on function public.submit_report(uuid, text, timestamptz, text, text[]) to authenticated;
