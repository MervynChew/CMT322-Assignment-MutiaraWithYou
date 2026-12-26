-- Announcements: public notices from the MRT Corp team (FR-01 to FR-03, FR-06).
--
-- Everyone can read them, guests too. Only an admin who passed two-step sign-in (typed the
-- 6-digit code, so their login token says "aal2") can publish, edit or delete one.
-- Our Server Actions check this first; the rules below make the database check it again,
-- so a forgotten check in the app, or a direct call to Supabase, still cannot change anything.
--
-- An announcement may have one PDF (for example a traffic management plan). The file lives in
-- the storage bucket 'announcement-pdfs' (end of this file); the table keeps its path and name.

-- ---------- Helper: is the caller an admin who typed the 6-digit code? ----------

-- security invoker: it runs with the caller's own rights, so it can read only the caller's own
-- profile row (see the profiles rules), never anyone else's.
-- set search_path = '': every name is written in full, so nobody can slip in a look-alike table.
create function private.is_verified_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
     and exists (
       select 1 from public.profiles
       where id = (select auth.uid()) and role = 'admin'
     );
$$;

comment on function private.is_verified_admin() is 'True only for an admin whose login token says aal2 (typed the 6-digit code).';

-- Postgres lets everyone call a new function unless told otherwise. Stop that for this schema,
-- then let only signed-in users call this one (the rules below call it for them).
-- The website's API cannot reach the private schema, so nobody can call it from outside.
alter default privileges in schema private revoke execute on functions from public;
revoke all on function private.is_verified_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_verified_admin() to authenticated;

-- ---------- The table ----------

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 5 and 120),
  body text not null check (char_length(body) between 10 and 2000),
  priority text not null default 'info' check (priority in ('info', 'important', 'urgent')),
  -- Whole days picked in a calendar, with no time, so there is no time zone mistake.
  period_start date,
  period_end date,
  -- Where the PDF is in the bucket: always a random id + ".pdf", never a name someone typed.
  pdf_path text unique check (pdf_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'),
  -- The file name the public sees, for example "Traffic plan.pdf".
  pdf_name text check (char_length(pdf_name) between 1 and 120),
  -- Who wrote it. The database fills these in (trigger below); the app cannot send them.
  author_name text not null check (char_length(author_name) between 1 and 100),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint announcements_period_in_order
    check (period_start is null or period_end is null or period_end >= period_start),
  constraint announcements_pdf_has_name
    check ((pdf_path is null) = (pdf_name is null))
);

comment on table public.announcements is 'Public notices. Anyone can read them; only a verified admin (aal2) can write.';
comment on column public.announcements.author_name is 'The admin''s name when they published it. Filled in by the database.';

-- The newest are shown first; and every foreign key gets an index.
create index announcements_created_at_idx on public.announcements (created_at desc);
create index announcements_created_by_idx on public.announcements (created_by);

-- Fills in who wrote the announcement, from the signed-in admin's own profile.
-- Only when someone is signed in: the database owner (SQL editor) may fill them in by hand.
create function private.set_announcement_author()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    new.created_by := (select auth.uid());
    new.author_name := (select full_name from public.profiles where id = (select auth.uid()));
  end if;
  return new;
end;
$$;

revoke all on function private.set_announcement_author() from public, anon, authenticated;

create trigger set_announcement_author
  before insert on public.announcements
  for each row execute function private.set_announcement_author();

-- ---------- Who may do what ----------

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.announcements enable row level security;

-- Table rights, checked before the row rules. Guests may only read.
-- Signed-in users may write only these columns (never the author or created_by);
-- the row rules below then allow it only for a verified admin.
revoke all on table public.announcements from anon, authenticated;
grant select on table public.announcements to anon, authenticated;
grant insert (title, body, priority, period_start, period_end, pdf_path, pdf_name)
  on table public.announcements to authenticated;
grant update (title, body, priority, period_start, period_end, pdf_path, pdf_name)
  on table public.announcements to authenticated;
grant delete on table public.announcements to authenticated;

-- "(select ...)" around the helper makes Postgres work it out once per query, not once per row.
create policy "Anyone can read announcements"
  on public.announcements for select
  to anon, authenticated
  using (true);

create policy "Verified admins can publish announcements"
  on public.announcements for insert
  to authenticated
  with check ((select private.is_verified_admin()));

create policy "Verified admins can edit announcements"
  on public.announcements for update
  to authenticated
  using ((select private.is_verified_admin()))
  with check ((select private.is_verified_admin()));

create policy "Verified admins can delete announcements"
  on public.announcements for delete
  to authenticated
  using ((select private.is_verified_admin()));

-- ---------- The PDF bucket ----------

-- Public: anyone with a PDF's link can open it, because these are public notices.
-- PDF files only, at most 5 MB each (5 * 1024 * 1024 bytes). Storage refuses anything else.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('announcement-pdfs', 'announcement-pdfs', true, 5242880, array['application/pdf']);

-- Only a verified admin may add a file, and only with a random id + ".pdf" as its name.
create policy "Verified admins can upload announcement PDFs"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'announcement-pdfs'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    and (select private.is_verified_admin())
  );

-- Only a verified admin may list the files (Storage also needs this to delete one).
-- Nobody else can list them; the public opens a PDF only through its link.
create policy "Verified admins can see announcement PDFs"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'announcement-pdfs' and (select private.is_verified_admin()));

create policy "Verified admins can delete announcement PDFs"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'announcement-pdfs' and (select private.is_verified_admin()));
