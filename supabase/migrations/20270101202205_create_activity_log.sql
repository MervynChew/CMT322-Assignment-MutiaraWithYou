-- "Recent activity" on the admin dashboard: which admin did what, and when.
--
-- The database writes the lines by itself (a trigger after each change). The app cannot forget a line,
-- and nobody can write, change or delete one through the website. Reviewing a citizen's report is not
-- in here: each report has its own log (migration review_reports).

create table public.activity_log (
  id bigint generated always as identity primary key,
  subject text not null,
  action text not null,
  -- The road, the title of the announcement, or the name of the station, as it was at that moment.
  -- A copy, so the line still makes sense after an announcement is deleted.
  title text not null check (char_length(title) between 1 and 200),
  -- Only for a station: its new stage. The names of the stages are in src/lib/stations.ts.
  stage smallint check (stage between 0 and 5),
  -- Empty after that admin's account is deleted. The name below stays.
  admin_id uuid references public.profiles (id) on delete set null,
  admin_name text not null,
  created_at timestamptz not null default now(),

  constraint activity_log_known_action check (
    (subject = 'roadblock' and action in ('added', 'edited', 'done', 'removed', 'restored'))
    or (subject = 'announcement' and action in ('published', 'edited', 'deleted'))
    or (subject = 'station' and action in ('stage', 'cleared'))
  ),
  constraint activity_log_stage_only_for_stages check ((stage is not null) = (action = 'stage'))
);

comment on table public.activity_log is 'Which admin changed a roadblock, an announcement or a station, and when. Written by triggers; only a verified admin (aal2) can read it.';

-- Every foreign key gets an index. "The newest 12" uses the index of the primary key.
create index activity_log_admin_id_idx on public.activity_log (admin_id);

-- ---------- What already happened ----------

-- Only what the database really knows: when each announcement was published, and when each roadblock was
-- added or came off the map. Old edits and old deletions were never written down, so they stay missing.
insert into public.activity_log (subject, action, title, admin_id, admin_name, created_at)
select subject, action, title, admin_id, admin_name, created_at
from (
  select 'announcement' as subject, 'published' as action, title, created_by as admin_id, author_name as admin_name, created_at
  from public.announcements
  union all
  select 'roadblock', 'added', b.road, b.created_by, coalesce(p.full_name, 'Admin'), b.created_at
  from public.roadblocks b
  left join public.profiles p on p.id = b.created_by
  union all
  -- We know the name of the admin who took it off the map, but not the account.
  select 'roadblock', archive_reason, road, null, coalesce(archived_by_name, 'Admin'), archived_at
  from public.roadblocks
  where archive_reason is not null
) as known
order by created_at, action; -- "added" comes before "done" and "removed"

-- ---------- What the database writes from now on ----------

-- security definer: it runs with the owner's rights, because nobody may write in the log themselves.
-- It is safe here: it takes no input, does only this, and cannot be called directly.
create function private.log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin uuid := (select auth.uid());
  subject text;
  action text;
  title text;
  stage smallint;
begin
  -- Nobody is signed in: the owner of the database is at work, or an account is being deleted.
  -- That is not something an admin did on the website.
  if admin is null then return null; end if;

  if tg_table_name = 'roadblocks' then
    subject := 'roadblock';
    title := new.road;
    action := case
      when tg_op = 'INSERT' then 'added'
      when old.archive_reason is null and new.archive_reason is not null then new.archive_reason -- 'done' or 'removed'
      when old.archive_reason is not null and new.archive_reason is null then 'restored'
      else 'edited'
    end;
  elsif tg_table_name = 'announcements' then
    subject := 'announcement';
    title := case when tg_op = 'DELETE' then old.title else new.title end;
    action := case tg_op when 'INSERT' then 'published' when 'UPDATE' then 'edited' else 'deleted' end;
  else
    subject := 'station';
    title := new.name;
    stage := new.stage;
    action := case when new.stage is null then 'cleared' else 'stage' end;
  end if;

  insert into public.activity_log (subject, action, title, stage, admin_id, admin_name)
  values (subject, action, title, stage, admin, coalesce((select full_name from public.profiles where id = admin), 'Admin'));
  return null; -- the answer of an "after" trigger is not used
end;
$$;

revoke all on function private.log_activity() from public, anon, authenticated;

create trigger log_roadblock_activity
  after insert or update on public.roadblocks
  for each row execute function private.log_activity();

create trigger log_announcement_activity
  after insert or delete on public.announcements
  for each row execute function private.log_activity();

-- Only when something that people can read has really changed. Pressing Save without a change is not an edit.
create trigger log_edited_announcement_activity
  after update on public.announcements
  for each row
  when ((old.title, old.body, old.priority, old.area_ids, old.period_start, old.period_end, old.pdf_path)
    is distinct from (new.title, new.body, new.priority, new.area_ids, new.period_start, new.period_end, new.pdf_path))
  execute function private.log_activity();

create trigger log_station_activity
  after update of stage on public.stations
  for each row
  when (old.stage is distinct from new.stage)
  execute function private.log_activity();

-- ---------- Who may do what ----------

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.activity_log enable row level security;

-- Table rights, checked before the row rules. Guests get nothing. Nobody can add, change or delete a
-- line, and the id of an admin's account can't be read.
revoke all on table public.activity_log from anon, authenticated;
grant select (id, subject, action, title, stage, admin_name, created_at) on table public.activity_log to authenticated;

create policy "Verified admins can read the activity log"
  on public.activity_log for select
  to authenticated
  using ((select private.is_verified_admin()));
