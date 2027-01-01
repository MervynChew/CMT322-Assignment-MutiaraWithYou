-- Emails to admins about new citizen reports (FR-15): a waiting list, like private.alert_emails.
--
-- 1. A citizen sends a new report. In the same save, the trigger below writes one line here for each
--    admin who has the switch "Email me new citizen reports" on.
-- 2. After the citizen's page has answered, our server takes lines from this list
--    (take_report_emails), sends one email per admin, and reports back (finish_report_emails).
-- 3. Sent: the line is deleted. Failed: the line stays, and the next email that we send tries again,
--    at most 3 times and for one day.
--
-- An update of an open report sends nothing: a citizen can add 10 of them.

create table private.report_emails (
  -- The name of this one email.
  id uuid not null default gen_random_uuid() unique,
  report_id bigint not null references public.reports (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- When our server took it to send it. Empty = still waiting.
  taken_at timestamptz,
  tries smallint not null default 0,
  primary key (report_id, user_id)
);

comment on table private.report_emails is 'Emails still to send to admins about new citizen reports. A sent one is deleted. Only our server can use it, through take_report_emails and finish_report_emails.';

-- Every foreign key gets an index. The key above already covers report_id.
create index report_emails_user_id_idx on private.report_emails (user_id);
create index report_emails_oldest_idx on private.report_emails (created_at);

-- The schema "private" is not open to the website's API at all; these two lines are a second lock.
alter table private.report_emails enable row level security;
revoke all on table private.report_emails from public, anon, authenticated;

-- ---------- Filling the list ----------

-- security definer: it runs with the owner's rights, because the citizen who sends the report may not
-- see who the admins are. It is safe here: it takes no input, does only this, and it cannot be called
-- directly. set search_path = '': every name is written in full, so nobody can slip in a look-alike table.
create function private.notify_admins()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.report_emails (report_id, user_id)
  select new.id, p.id
  from public.profiles p
  where p.role = 'admin' and p.notify_email;
  return null; -- the answer of an "after" trigger is not used
end;
$$;

revoke all on function private.notify_admins() from public, anon, authenticated;

create trigger notify_about_new_report
  after insert on public.reports
  for each row execute function private.notify_admins();

-- ---------- What our server may do ----------

-- Gives our server the next emails to send, and marks them as taken. Everything is checked again at
-- this moment: somebody may have switched emails off since, or is not an admin any more.
-- It gives out nothing about the citizen and nothing they wrote: an inbox is not behind the 6-digit code.
-- "skip locked": two citizens who report together never make us send the same email twice.
-- security definer: the addresses are in Supabase Auth (auth.users), which the API cannot read.
create function public.take_report_emails(how_many int)
returns table (
  id uuid, email text, report_id bigint, road text, area_id text, category text, observed_at timestamptz, photos int
)
language sql
security definer
set search_path = ''
as $$
  -- Too old, tried often enough, or an admin has already viewed the report: no email needed.
  delete from private.report_emails e
  using public.reports r
  where r.id = e.report_id
    and (
      r.viewed_at is not null
      or e.created_at < now() - interval '1 day'
      or (e.tries >= 3 and (e.taken_at is null or e.taken_at < now() - interval '10 minutes'))
    );

  with waiting as (
    select e.id
    from private.report_emails e
    join public.profiles p on p.id = e.user_id
    join auth.users u on u.id = e.user_id
    -- Taken more than 10 minutes ago and still here: our server stopped halfway, so try again.
    where (e.taken_at is null or e.taken_at < now() - interval '10 minutes')
      and p.role = 'admin'
      and p.notify_email
      and u.email_confirmed_at is not null -- never write to an address that its owner did not confirm
      and u.email <> ''
    order by e.created_at
    limit least(greatest(how_many, 1), 100)
    for update of e skip locked
  ),
  taken as (
    update private.report_emails e
    set taken_at = now(), tries = e.tries + 1
    from waiting
    where e.id = waiting.id
    returning e.id, e.user_id, e.report_id
  )
  select t.id, u.email::text, r.id, r.road, r.area_id, first_text.category, first_text.observed_at,
    (select count(*)::int from public.report_images i where i.report_id = r.id and i.entry_no = 0)
  from taken t
  join auth.users u on u.id = t.user_id
  join public.reports r on r.id = t.report_id
  join public.report_entries first_text on first_text.report_id = r.id and first_text.entry_no = 0;
$$;

-- Our server reports back. Sent: forget it. Failed: back on the list, for the next time.
create function public.finish_report_emails(sent uuid[], failed uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.report_emails where id = any (sent);
  update private.report_emails set taken_at = null where id = any (failed);
$$;

-- These two give out the email addresses of the admins. So only the secret key of our server (the
-- database role "service_role") may call them, never a visitor, a citizen or an admin.
revoke all on function public.take_report_emails(int) from public, anon, authenticated;
revoke all on function public.finish_report_emails(uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.take_report_emails(int) to service_role;
grant execute on function public.finish_report_emails(uuid[], uuid[]) to service_role;
