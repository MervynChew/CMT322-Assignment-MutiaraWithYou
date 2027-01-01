-- Emails about announcements (FR-15): a waiting list of emails that our server must still send.
--
-- 1. An admin publishes or edits an announcement. In the same save, the trigger from
--    create_notifications writes the alerts for the bell, and now also one line here for each of
--    those people who has the Email switch on.
-- 2. After the admin's page has answered, our server takes lines from this list
--    (take_alert_emails), sends one email per person, and reports back (finish_alert_emails).
-- 3. Sent: the line is deleted, so we keep no history of who was mailed. Failed: the line stays,
--    and the next announcement tries again, at most 3 times and for one day.
--
-- Why a list and not "just send it": the database cannot send email, and if Gmail or our server
-- stops halfway, the list still knows who has not been told.

create table private.alert_emails (
  -- The name of this one email. An edit gives the line a new id, see notify_followers below.
  id uuid not null default gen_random_uuid() unique,
  user_id uuid not null references public.profiles (id) on delete cascade,
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  kind text not null check (kind in ('new', 'updated')),
  created_at timestamptz not null default now(),
  -- When our server took it to send it. Empty = still waiting.
  taken_at timestamptz,
  tries smallint not null default 0,
  primary key (user_id, announcement_id)
);

comment on table private.alert_emails is 'Emails still to send: who, about which announcement. A sent one is deleted. Only our server can use it, through take_alert_emails and finish_alert_emails.';

create index alert_emails_announcement_id_idx on private.alert_emails (announcement_id);
create index alert_emails_oldest_idx on private.alert_emails (created_at);

-- The list shows who follows which area, so nobody may read it, also not an admin. The schema
-- "private" is not open to the website's API at all; these two lines are a second lock.
alter table private.alert_emails enable row level security;
revoke all on table private.alert_emails from public, anon, authenticated;

-- ---------- Filling the list ----------

-- The same function as in create_notifications, with one more step. The first half decides who gets
-- an alert (nothing changed there); the second half gives those people an email too, if they want one.
create or replace function private.notify_followers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  with told as (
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
      do update set kind = excluded.kind, created_at = excluded.created_at, read_at = null
    returning user_id, kind
  )
  insert into private.alert_emails as waiting (user_id, announcement_id, kind)
  select told.user_id, new.id, told.kind
  from told
  join public.profiles p on p.id = told.user_id
  where p.notify_email
  -- Edited before the last email was sent: still one line. An email that nobody took yet stays "new",
  -- because this person has not heard of the announcement. One that is being sent now already tells
  -- them, so the next one says "updated". The new id keeps the two apart.
  on conflict (user_id, announcement_id) do update set
    id = gen_random_uuid(),
    kind = case when waiting.taken_at is null then waiting.kind else excluded.kind end,
    created_at = excluded.created_at,
    taken_at = null,
    tries = 0;
  return null; -- the answer of an "after" trigger is not used
end;
$$;

-- ---------- What our server may do ----------

-- Gives our server the next emails to send, with the address and the newest text, and marks them as
-- taken. Everything is checked again at this moment: somebody may have switched emails off since.
-- "skip locked": two admins who publish together never send the same email twice.
-- security definer: the addresses are in Supabase Auth (auth.users), which the API cannot read.
create function public.take_alert_emails(how_many int)
returns table (
  id uuid, kind text, email text, full_name text, title text, body text, priority text, area_ids text[],
  period_start date, period_end date, pdf_path text, pdf_name text
)
language sql
security definer
set search_path = ''
as $$
  -- Too old, or tried often enough: old news helps nobody.
  delete from private.alert_emails e
  where e.created_at < now() - interval '1 day'
     or (e.tries >= 3 and (e.taken_at is null or e.taken_at < now() - interval '10 minutes'));

  with waiting as (
    select e.id
    from private.alert_emails e
    join public.profiles p on p.id = e.user_id
    join auth.users u on u.id = e.user_id
    -- Taken more than 10 minutes ago and still here: our server stopped halfway, so try again.
    where (e.taken_at is null or e.taken_at < now() - interval '10 minutes')
      and p.role = 'public'
      and p.smart_location
      and p.notify_email
      and u.email_confirmed_at is not null -- never write to an address that its owner did not confirm
      and u.email <> ''
    order by e.created_at
    limit least(greatest(how_many, 1), 100)
    for update of e skip locked
  ),
  taken as (
    update private.alert_emails e
    set taken_at = now(), tries = e.tries + 1
    from waiting
    where e.id = waiting.id
    returning e.id, e.user_id, e.announcement_id, e.kind
  )
  select t.id, t.kind, u.email::text, p.full_name, a.title, a.body, a.priority, a.area_ids,
    a.period_start, a.period_end, a.pdf_path, a.pdf_name
  from taken t
  join auth.users u on u.id = t.user_id
  join public.profiles p on p.id = t.user_id
  join public.announcements a on a.id = t.announcement_id;
$$;

-- Our server reports back. Sent: forget it. Failed: back on the list, for the next time.
create function public.finish_alert_emails(sent uuid[], failed uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.alert_emails where id = any (sent);
  update private.alert_emails set taken_at = null where id = any (failed);
$$;

-- These two give out email addresses. So only the secret key of our server (the database role
-- "service_role") may call them, never a visitor, a citizen or an admin.
revoke all on function public.take_alert_emails(int) from public, anon, authenticated;
revoke all on function public.finish_alert_emails(uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.take_alert_emails(int) to service_role;
grant execute on function public.finish_alert_emails(uuid[], uuid[]) to service_role;
