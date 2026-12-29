-- Admins review citizen reports (FR-04, FR-05): viewed or pending, and a star for follow-up.
--
-- reports.focused_at:  when an admin starred the report. Empty = no star.
-- report_logs:         what was done to each report, by which admin, and when. Only admins may read it.
--
-- An admin can change only these two things in a report, never what the citizen wrote. The database
-- writes the time and the line in the log by itself, so nobody can fake one or leave it out.

alter table public.reports add column focused_at timestamptz;

comment on column public.reports.focused_at is 'Empty = no star. Otherwise when an admin starred it for follow-up. The citizen sees it as "Important".';

-- ---------- The log ----------

create table public.report_logs (
  id bigint generated always as identity primary key,
  report_id bigint not null references public.reports (id) on delete cascade,
  action text not null check (action in ('viewed', 'unviewed', 'focused', 'unfocused')),
  -- Empty after that admin's account is deleted. The name below stays.
  admin_id uuid references public.profiles (id) on delete set null,
  admin_name text not null,
  created_at timestamptz not null default now()
);

comment on table public.report_logs is 'Which admin viewed or starred a report, and when. Written by a trigger on reports; only a verified admin (aal2) can read it.';

-- "The log of one report, in order". Every foreign key gets an index.
create index report_logs_report_id_idx on public.report_logs (report_id, id);
create index report_logs_admin_id_idx on public.report_logs (admin_id);

-- ---------- What the database fills in by itself ----------

-- Whatever time the app sends, the database writes its own. Marked twice? Then the first time stays.
create function private.set_review_time()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.viewed_at is not null then new.viewed_at := coalesce(old.viewed_at, now()); end if;
  if new.focused_at is not null then new.focused_at := coalesce(old.focused_at, now()); end if;
  return new;
end;
$$;

create trigger set_review_time
  before update of viewed_at, focused_at on public.reports
  for each row execute function private.set_review_time();

-- security definer: this one runs with the owner's rights, because nobody may write in the log
-- themselves. It is safe here: it takes no input, does only this, and cannot be called directly.
create function private.log_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin uuid := (select auth.uid());
  admin_name text := coalesce((select full_name from public.profiles where id = admin), 'Admin');
begin
  if (old.viewed_at is null) <> (new.viewed_at is null) then
    insert into public.report_logs (report_id, action, admin_id, admin_name)
    values (new.id, case when new.viewed_at is null then 'unviewed' else 'viewed' end, admin, admin_name);
  end if;
  if (old.focused_at is null) <> (new.focused_at is null) then
    insert into public.report_logs (report_id, action, admin_id, admin_name)
    values (new.id, case when new.focused_at is null then 'unfocused' else 'focused' end, admin, admin_name);
  end if;
  return null; -- the answer of an "after" trigger is not used
end;
$$;

create trigger log_review
  after update of viewed_at, focused_at on public.reports
  for each row execute function private.log_review();

revoke all on function private.set_review_time(), private.log_review() from public, anon, authenticated;

-- ---------- Who may do what ----------

alter table public.report_logs enable row level security;

-- Table rights, checked before the row rules. Nobody can add, change or delete a line of the log, and
-- the id of an admin's account can't be read. In a report, only these two columns can be changed.
revoke all on table public.report_logs from anon, authenticated;
grant select (id, report_id, action, admin_name, created_at) on table public.report_logs to authenticated;
grant update (viewed_at, focused_at) on table public.reports to authenticated;

create policy "Verified admins can read the log"
  on public.report_logs for select
  to authenticated
  using ((select private.is_verified_admin()));

create policy "Verified admins can mark and star reports"
  on public.reports for update
  to authenticated
  using ((select private.is_verified_admin()))
  with check ((select private.is_verified_admin()));
