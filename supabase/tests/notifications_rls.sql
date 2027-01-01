-- Tests for the alerts about announcements (migration create_notifications).
--
-- How to run: paste the whole file into the Supabase SQL editor and press Run.
--   Pass = no error.
--   Fail = an error whose message starts with "FAIL" and says which rule broke.
-- Everything runs inside one transaction and is rolled back at the end,
-- so the test users, announcements and alerts never stay in the database.
--
-- Who we test: a guest and
--   citizen A  follows Jelutong, smart location on
--   citizen B  follows Gelugor, smart location on
--   citizen C  follows Jelutong, smart location OFF
--   citizen E  follows nothing, smart location on
--   admin D    has the switch and an area too (as if the account was a citizen before), and typed the code (aal2)

begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'citizen-a@rls-test.invalid', '{"full_name": "Citizen A"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'citizen-b@rls-test.invalid', '{"full_name": "Citizen B"}'),
  ('cccccccc-0000-4000-8000-000000000003', 'citizen-c@rls-test.invalid', '{"full_name": "Citizen C"}'),
  ('dddddddd-0000-4000-8000-000000000004', 'admin-d@rls-test.invalid', '{"full_name": "Admin D"}'),
  ('eeeeeeee-0000-4000-8000-000000000005', 'citizen-e@rls-test.invalid', '{"full_name": "Citizen E"}');

update public.profiles set role = 'admin' where id = 'dddddddd-0000-4000-8000-000000000004';
update public.profiles set smart_location = true
where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002',
             'dddddddd-0000-4000-8000-000000000004', 'eeeeeeee-0000-4000-8000-000000000005');
insert into public.area_subscriptions (user_id, area_id) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'jelutong'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'gelugor'),
  ('cccccccc-0000-4000-8000-000000000003', 'jelutong'),
  ('dddddddd-0000-4000-8000-000000000004', 'jelutong');

-- A short text with every alert of the test people about one announcement: "A new unread, B updated read".
create function pg_temp.alerts(about text) returns text language sql as $$
  select coalesce(string_agg(
    right(p.full_name, 1) || ' ' || n.kind || case when n.read_at is null then ' unread' else ' read' end, ', ' order by p.full_name), 'none')
  from public.notifications n
  join public.profiles p on p.id = n.user_id
  join public.announcements a on a.id = n.announcement_id
  where a.title = about and p.id in (select id from auth.users where email like '%@rls-test.invalid');
$$;
create function pg_temp.sign_in(who uuid, level text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated', 'aal', level)::text, true);
$$;

-- ===== Who gets an alert =====

-- 1. A new announcement about Jelutong: only A. Not B (another area), not C (switch off), not E (no area), not the admin.
select pg_temp.sign_in('dddddddd-0000-4000-8000-000000000004', 'aal2');
set local role authenticated;
insert into public.announcements (title, body, area_ids) values ('Alert test: Jelutong', 'Lane closed for piling works.', '{jelutong}');
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: Jelutong') <> 'A new unread' then
    raise exception 'FAIL 1: a new announcement about Jelutong gave: %', pg_temp.alerts('Alert test: Jelutong');
  end if;
end $$;

-- 2. An announcement for all areas: every citizen with the switch on, also E without an area.
set local role authenticated;
insert into public.announcements (title, body, area_ids) values ('Alert test: all areas', 'The hotline number has changed.', '{}');
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: all areas') <> 'A new unread, B new unread, E new unread' then
    raise exception 'FAIL 2: an announcement for all areas gave: %', pg_temp.alerts('Alert test: all areas');
  end if;
end $$;

-- 3. The Post tab saves through publish_post. Its announcement gives one alert to each person, also with two areas.
set local role authenticated;
select public.publish_post('[{"title": "Alert test: from a post", "body": "Two roads close on Monday.", "priority": "info", "area_ids": ["jelutong", "gelugor"]}]', '[]');
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: from a post') <> 'A new unread, B new unread' then
    raise exception 'FAIL 3: a post gave: %', pg_temp.alerts('Alert test: from a post');
  end if;
end $$;

-- 4. A roadblock never gives an alert: not when it is added, changed or taken off the map.
do $$
declare before int := (select count(*) from public.notifications);
begin
  set local role authenticated;
  insert into public.roadblocks (road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, phase_index, description)
  values ('Alert test road', 'jelutong', extensions.st_setsrid(extensions.st_makepoint(100.3262, 5.388), 4326), 'full', '{car}', 250, 'active', '2026-12-01', '2027-12-01', 1, 'Piling works.');
  update public.roadblocks set end_date = '2027-12-31', closure = 'partial' where road = 'Alert test road';
  update public.roadblocks set archive_reason = 'removed' where road = 'Alert test road';
  reset role;
  if (select count(*) from public.notifications) <> before then
    raise exception 'FAIL 4: a roadblock gave an alert';
  end if;
end $$;

-- ===== Citizen A reads the alerts =====
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-000000000001');
set local role authenticated;

-- 5. A sees the three alerts of A, and nobody else's.
do $$
begin
  if (select count(*) from public.notifications) <> 3
     or exists (select 1 from public.notifications where user_id <> 'aaaaaaaa-0000-4000-8000-000000000001') then
    raise exception 'FAIL 5: citizen A does not see exactly their own three alerts';
  end if;
end $$;

-- 6. A can mark an own alert as read, but not one of B.
do $$
begin
  update public.notifications n set read_at = now() from public.announcements a
  where a.id = n.announcement_id and a.title = 'Alert test: Jelutong';
  if not found then raise exception 'FAIL 6a: citizen A cannot mark an own alert as read'; end if;
  update public.notifications set read_at = now() where user_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if found then raise exception 'FAIL 6b: citizen A marked an alert of citizen B as read'; end if;
end $$;

-- 7. A cannot change what an alert says, give it to someone else, make one up, or delete one.
do $$
begin
  update public.notifications set kind = 'updated';
  raise exception 'FAIL 7a: citizen A changed the kind of an alert';
exception when insufficient_privilege then null; -- expected
end $$;
do $$
begin
  update public.notifications set user_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  raise exception 'FAIL 7b: citizen A gave an alert to citizen B';
exception when insufficient_privilege then null; -- expected
end $$;
do $$
begin
  insert into public.notifications (user_id, announcement_id, kind)
  select 'bbbbbbbb-0000-4000-8000-000000000002', id, 'new' from public.announcements where title = 'Alert test: Jelutong';
  raise exception 'FAIL 7c: citizen A made up an alert for citizen B';
exception when insufficient_privilege then null; -- expected
end $$;
do $$
begin
  delete from public.notifications;
  raise exception 'FAIL 7d: citizen A deleted an alert';
exception when insufficient_privilege then null; -- expected
end $$;
reset role;

-- 8. The switch or the areas of A stay private: an admin with the 6-digit code sees no alert, not even who got one.
select pg_temp.sign_in('dddddddd-0000-4000-8000-000000000004', 'aal2');
set local role authenticated;
do $$
begin
  if exists (select 1 from public.notifications) then
    raise exception 'FAIL 8: an admin can see who got an alert';
  end if;
end $$;
reset role;

-- 9. A guest cannot read alerts.
set local role anon;
do $$
begin
  perform 1 from public.notifications;
  raise exception 'FAIL 9: a guest can read alerts';
exception when insufficient_privilege then null; -- expected: permission denied
end $$;
reset role;

-- ===== An announcement is edited =====

-- 10. Saving it without any change gives no alert: what A has read stays read.
update public.notifications set created_at = now() - interval '1 hour';
set local role authenticated;
update public.announcements set title = title, body = body, area_ids = area_ids where title like 'Alert test:%';
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: Jelutong') <> 'A new read' then
    raise exception 'FAIL 10: saving without a change gave: %', pg_temp.alerts('Alert test: Jelutong');
  end if;
end $$;

-- 11. A real edit: the same alert says "updated", is unread again, and has the new time. It is still one alert.
set local role authenticated;
update public.announcements set body = 'Lane closed for one more week.' where title = 'Alert test: Jelutong';
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: Jelutong') <> 'A updated unread' then
    raise exception 'FAIL 11a: an edit gave: %', pg_temp.alerts('Alert test: Jelutong');
  end if;
  if (select n.created_at from public.notifications n join public.announcements a on a.id = n.announcement_id
      where a.title = 'Alert test: Jelutong' and n.user_id = 'aaaaaaaa-0000-4000-8000-000000000001') <> now() then
    raise exception 'FAIL 11b: the alert still has the old time';
  end if;
end $$;

-- 12. The edit adds Gelugor: now B hears about it too, also as an update.
set local role authenticated;
update public.announcements set area_ids = '{jelutong,gelugor}' where title = 'Alert test: Jelutong';
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: Jelutong') <> 'A updated unread, B updated unread' then
    raise exception 'FAIL 12: an edit that adds an area gave: %', pg_temp.alerts('Alert test: Jelutong');
  end if;
end $$;

-- 13. Every part that people can read counts as a change: title, body, priority, dates and the PDF.
do $$
declare part text;
begin
  foreach part in array array['title = title || ''!''', 'body = body || ''!''', 'priority = ''urgent''', 'period_start = ''2027-01-01''',
    'period_end = ''2027-02-01''', 'pdf_path = ''12345678-0000-4000-8000-000000000001.pdf'', pdf_name = ''Plan.pdf'''] loop
    update public.notifications set read_at = now(), kind = 'new';
    set local role authenticated;
    execute 'update public.announcements set ' || part || ' where title like ''Alert test: Jelutong%''';
    reset role;
    -- Only A and B: a real citizen who follows Jelutong gets this alert too.
    if (select count(*) from public.notifications n join public.announcements a on a.id = n.announcement_id
        where a.title like 'Alert test: Jelutong%' and n.kind = 'updated' and n.read_at is null
          and n.user_id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002')) <> 2 then
      raise exception 'FAIL 13: no alert after changing: %', part;
    end if;
  end loop;
end $$;

-- ===== Switching off, deleting =====

-- 14. A turns smart location off: no new alerts, but the old ones stay.
update public.profiles set smart_location = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.announcements (title, body, area_ids) values ('Alert test: after switching off', 'Another lane is closed.', '{jelutong}');
reset role;
do $$
begin
  if pg_temp.alerts('Alert test: after switching off') <> 'none' then
    raise exception 'FAIL 14a: an alert was sent although smart location is off';
  end if;
  if (select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') <> 3 then
    raise exception 'FAIL 14b: switching off removed the old alerts';
  end if;
end $$;

-- 15. Deleting an announcement deletes its alerts, and deleting an account deletes the alerts of that person.
set local role authenticated;
delete from public.announcements where title = 'Alert test: all areas';
reset role;
delete from auth.users where id = 'bbbbbbbb-0000-4000-8000-000000000002';
do $$
begin
  if (select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') <> 2 then
    raise exception 'FAIL 15a: the alert of a deleted announcement is still there';
  end if;
  if exists (select 1 from public.notifications where user_id = 'bbbbbbbb-0000-4000-8000-000000000002') then
    raise exception 'FAIL 15b: the alerts of a deleted account are still there';
  end if;
end $$;

rollback;
