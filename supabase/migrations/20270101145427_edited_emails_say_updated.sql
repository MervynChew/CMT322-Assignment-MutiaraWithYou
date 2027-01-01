-- An edited announcement always gives an email that says "updated" (FR-15), like the bell.
--
-- Before: when an admin edited an announcement and the first email was still waiting (for example
-- because Gmail refused the login), the email said "New announcement" while the bell said "Announcement
-- updated". Now both say the same. It is still one email, with the newest text.

-- The same function as in create_alert_emails. Only the line that starts with "kind =" in the second
-- half is different.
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
  insert into private.alert_emails (user_id, announcement_id, kind)
  select told.user_id, new.id, told.kind
  from told
  join public.profiles p on p.id = told.user_id
  where p.notify_email
  -- Edited before the last email was sent: still one line, now "updated". The new id keeps it apart
  -- from an email that is being sent at this moment.
  on conflict (user_id, announcement_id) do update set
    id = gen_random_uuid(),
    kind = excluded.kind,
    created_at = excluded.created_at,
    taken_at = null,
    tries = 0;
  return null; -- the answer of an "after" trigger is not used
end;
$$;
