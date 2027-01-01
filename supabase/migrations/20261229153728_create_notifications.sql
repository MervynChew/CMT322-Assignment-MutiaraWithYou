-- Alerts about announcements, for the bell in the navbar (FR-15).
--
-- When an admin publishes or edits an announcement, the database writes one row for each citizen who
-- asked to be told. A citizen gets one when all of this is true:
--   1. their role is 'public' (admins write the announcements, so they get none),
--   2. their Smart location switch is on,
--   3. they follow one of the areas of the announcement. "All areas" goes to everyone with the switch on.
-- Roadblocks never give an alert.
--
-- Why the database does this and not our Server Action: nobody, also not an admin, may see who follows
-- which area (migration create_areas). A trigger can use that list without showing it to anyone. It is
-- also part of the same save, so an announcement is never published without its alerts.

create table public.notifications (
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Only a link, no copy of the text: an edited announcement shows its newest text, and a deleted one
  -- takes its alerts with it.
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  -- 'updated' = the announcement was edited after it was published.
  kind text not null check (kind in ('new', 'updated')),
  created_at timestamptz not null default now(),
  -- Empty = not read yet.
  read_at timestamptz,
  -- One alert per person for each announcement. An edit changes that alert, so many edits never fill the list.
  primary key (user_id, announcement_id)
);

comment on table public.notifications is 'One row: this citizen is told about this announcement. Written by a trigger on announcements; each person sees only their own.';
comment on column public.notifications.kind is 'new = just published, updated = edited later.';
comment on column public.notifications.read_at is 'Empty = not read yet. An edit empties it again.';

-- "The alerts of one person, newest first".
create index notifications_user_newest_idx on public.notifications (user_id, created_at desc);
-- Every foreign key gets an index. The key above already covers user_id.
create index notifications_announcement_id_idx on public.notifications (announcement_id);

-- ---------- Who gets an alert ----------

-- security definer: it runs with the owner's rights, because it must read who follows which area, and
-- write rows for other people. It is safe here: it takes no input, does only this, and it cannot be
-- called directly. set search_path = '': every name is written in full, so nobody can slip in a
-- look-alike table.
create function private.notify_followers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, announcement_id, kind)
  select p.id, new.id, case when tg_op = 'INSERT' then 'new' else 'updated' end
  from public.profiles p
  where p.role = 'public'
    and p.smart_location
    and (
      new.area_ids = '{}'
      or exists (select 1 from public.area_subscriptions s where s.user_id = p.id and s.area_id = any (new.area_ids))
    )
  -- Told before? Then the same alert becomes "updated", unread, and moves to the top.
  on conflict (user_id, announcement_id)
    do update set kind = excluded.kind, created_at = excluded.created_at, read_at = null;
  return null; -- the answer of an "after" trigger is not used
end;
$$;

revoke all on function private.notify_followers() from public, anon, authenticated;

create trigger notify_about_new_announcement
  after insert on public.announcements
  for each row execute function private.notify_followers();

-- Only when something that people can read has really changed. Pressing Save without a change tells nobody.
create trigger notify_about_edited_announcement
  after update on public.announcements
  for each row
  when ((old.title, old.body, old.priority, old.area_ids, old.period_start, old.period_end, old.pdf_path)
    is distinct from (new.title, new.body, new.priority, new.area_ids, new.period_start, new.period_end, new.pdf_path))
  execute function private.notify_followers();

-- ---------- Who may do what ----------

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.notifications enable row level security;

-- Table rights, checked before the row rules. Guests get nothing. A citizen may read, and may change only
-- read_at. Nobody can add or delete an alert, or change what it says, through the website's API.
revoke all on table public.notifications from anon, authenticated;
grant select on table public.notifications to authenticated;
grant update (read_at) on table public.notifications to authenticated;

-- "(select ...)" makes Postgres work it out once per query, not once per row.
create policy "Users can see their own alerts"
  on public.notifications for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can mark their own alerts as read"
  on public.notifications for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
