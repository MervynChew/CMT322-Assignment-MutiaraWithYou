-- Follower numbers for the admin dashboard (FR-15, UC-06).
--
-- Who follows which area stays secret, also for admins, because it hints at where a person lives
-- (migration create_areas). This gives an admin only the numbers: how many people get alerts about
-- each area, and how many people that is in total.
--
-- Who counts: the same people who get an alert (private.notify_followers), so citizens with smart
-- location on. Somebody who switched it off keeps their areas, but hears nothing and does not count.

-- security definer: it runs with the owner's rights, because nobody may read the list of followers.
-- It is safe here: it takes no input, checks the person first, and gives back only numbers.
-- set search_path = '': every name is written in full, so nobody can slip in a look-alike table.
create function private.count_followers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_verified_admin() then
    raise exception 'Only an admin who typed the 6-digit code can see the follower numbers'
      using errcode = 'insufficient_privilege';
  end if;

  return (
    with told as (
      select s.user_id, s.area_id
      from public.area_subscriptions s
      join public.profiles p on p.id = s.user_id
      where p.role = 'public' and p.smart_location
    )
    select jsonb_build_object(
      -- "distinct": a person who follows 3 areas is still 1 person.
      'people', (select count(distinct user_id) from told),
      -- From the list of areas, so an area without followers gives 0.
      'areas', (
        select jsonb_object_agg(a.id, (select count(*) from told where told.area_id = a.id))
        from public.areas a
      )
    )
  );
end;
$$;

comment on function private.count_followers() is 'How many people get alerts about each area, and in total. Only numbers, never who. Only for a verified admin.';

-- The website's API cannot reach the schema "private". So this small function is the door to it. It has
-- no rights of its own: it runs as the person who calls it.
create function public.follower_counts()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.count_followers();
$$;

-- Guests may not call them. A citizen may call them, but the check above refuses.
revoke all on function private.count_followers(), public.follower_counts() from public, anon;
grant execute on function private.count_followers(), public.follower_counts() to authenticated;
