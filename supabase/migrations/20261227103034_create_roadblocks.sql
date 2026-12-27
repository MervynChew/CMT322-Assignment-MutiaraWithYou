-- Roadblocks: closed roads posted by the MRT Corp team (FR-06, FR-09, FR-12).
--
-- roadblocks:          one row for each roadblock: the pin, the dates, who it blocks, the detour.
-- roadblock_segments:  the closed stretches drawn on the map. One roadblock can close several roads.
-- publish_post():      saves one post (its announcements and roadblock changes), all of it or nothing.
--
-- Everyone can see the roadblocks that are on the public map, guests too. Only an admin who passed
-- two-step sign-in ("aal2") can see the past ones and make changes. Our Server Action checks this
-- first; the rules below make the database check it again.
--
-- A roadblock is never deleted. When it comes off the map the row stays, so an admin can restore it
-- and citizen reports about it still make sense.

-- ---------- PostGIS: places and lines on a map ----------

-- In its own schema, not in public, so none of its tables or functions become part of our website's API.
-- Every place is saved as longitude first, then latitude. 4326 is the code for normal GPS coordinates.
create extension if not exists postgis with schema extensions;

-- ---------- Two small helpers for the table rules ----------

-- Is this place or line inside the box around Penang? The same box as PENANG_BOX in
-- src/lib/validation/road.ts. It also refuses a place whose latitude and longitude were swapped.
create function private.in_penang(shape extensions.geometry)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select extensions.st_coveredby(shape, extensions.st_makeenvelope(100.0, 5.0, 100.7, 5.7, 4326));
$$;

-- Is this a list of the traffic we know, with at least one kind and none of them twice?
-- The sum counts how many known kinds are in the list; it must equal how long the list is.
create function private.is_mode_list(modes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(modes) >= 1
     and array_ndims(modes) = 1
     and cardinality(modes) = (modes @> array['car'])::int
                            + (modes @> array['motorcycle'])::int
                            + (modes @> array['pedestrian'])::int;
$$;

revoke all on function private.in_penang(extensions.geometry), private.is_mode_list(text[]) from public, anon;
grant execute on function private.in_penang(extensions.geometry), private.is_mode_list(text[]) to authenticated;

-- ---------- The roadblocks ----------

create table public.roadblocks (
  id uuid primary key default gen_random_uuid(),
  road text not null check (char_length(road) between 3 and 120),
  -- An area that has roadblocks cannot be deleted.
  area_id text not null references public.areas (id) on delete restrict,
  pin extensions.geometry(Point, 4326) not null check (private.in_penang(pin)),
  closure text not null check (closure in ('full', 'partial')),
  -- Who is blocked: 'car', 'motorcycle', 'pedestrian'. A drawn stretch can have its own list.
  modes text[] not null check (private.is_mode_list(modes)),
  -- The blocked zone around the pin, in metres.
  radius_m smallint not null check (radius_m between 50 and 1000),
  -- What the admin picked. The app shows 'scheduled' as active once the start date has come.
  status text not null check (status in ('scheduled', 'active', 'completed')),
  -- Whole days picked in a calendar, Malaysia time.
  start_date date not null,
  end_date date not null,
  -- Daily hours, for example 22:00 to 06:00. Both empty = closed all day.
  closes_at time,
  reopens_at time,
  -- Which of the 7 construction phases (CONSTRUCTION_PHASES in the app), counted from 0.
  phase_index smallint not null check (phase_index between 0 and 6),
  description text not null default '' check (char_length(description) <= 1000),
  -- The detour in words, and the detour drawn on the map with its road names in driving order.
  detour_note text not null default '' check (char_length(detour_note) <= 500),
  detour_path extensions.geometry(LineString, 4326)
    check (private.in_penang(detour_path) and extensions.st_npoints(detour_path) <= 2000),
  detour_roads text[] not null default '{}' check (cardinality(detour_roads) <= 50),
  -- Which of our own site photos to show. A number, not a link, so no outside link can be saved.
  photo smallint not null default 0 check (photo between 0 and 99),

  -- Empty while the roadblock is on the public map. The app sends only the reason;
  -- the database fills in the time and the admin's name (trigger below).
  archive_reason text check (archive_reason in ('done', 'removed')),
  archived_at timestamptz,
  archived_by_name text,

  -- Filled in by the database; the app cannot send them.
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint roadblocks_dates_in_order check (end_date >= start_date),
  constraint roadblocks_daily_hours_both check ((closes_at is null) = (reopens_at is null)),
  constraint roadblocks_detour_roads_need_path check (detour_path is not null or detour_roads = '{}'),
  constraint roadblocks_done_is_completed check (archive_reason <> 'done' or status = 'completed'),
  constraint roadblocks_archive_complete
    check ((archive_reason is null) = (archived_at is null) and (archive_reason is null) = (archived_by_name is null))
);

comment on table public.roadblocks is 'Closed roads. Everyone sees the ones on the map; only a verified admin (aal2) sees past ones and can write.';
comment on column public.roadblocks.archive_reason is 'Empty = on the public map. Otherwise why it came off: done or removed.';

-- Every foreign key gets an index.
create index roadblocks_area_id_idx on public.roadblocks (area_id);
create index roadblocks_created_by_idx on public.roadblocks (created_by);

-- ---------- The closed stretches drawn on the map ----------

create table public.roadblock_segments (
  id uuid primary key default gen_random_uuid(),
  roadblock_id uuid not null references public.roadblocks (id) on delete cascade,
  -- The order the admin drew them in.
  sort_order smallint not null,
  kind text not null check (kind in ('full', 'partial')),
  -- Empty when the road has no name on the map.
  road text not null default '' check (char_length(road) <= 120),
  path extensions.geometry(LineString, 4326) not null
    check (private.in_penang(path) and extensions.st_npoints(path) <= 2000),
  -- Empty = the same traffic as the whole roadblock.
  modes text[] check (private.is_mode_list(modes)),
  -- This also gives us the index for "the lines of one roadblock, in order".
  unique (roadblock_id, sort_order)
);

comment on table public.roadblock_segments is 'Closed stretches of a roadblock. Visible to whoever can see the roadblock itself.';

-- ---------- What the database fills in by itself ----------

create function private.stamp_roadblock()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  -- Only when someone is signed in: the database owner (SQL editor) may fill it in by hand.
  if tg_op = 'INSERT' and (select auth.uid()) is not null then
    new.created_by := (select auth.uid());
  end if;
  if new.archive_reason is null then
    new.archived_at := null;
    new.archived_by_name := null;
  elsif tg_op = 'INSERT' or old.archive_reason is null then
    -- It comes off the map now: remember when, and who did it.
    new.archived_at := now();
    new.archived_by_name := coalesce((select full_name from public.profiles where id = (select auth.uid())), 'Admin');
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_roadblock() from public, anon, authenticated;

create trigger stamp_roadblock
  before insert or update on public.roadblocks
  for each row execute function private.stamp_roadblock();

-- ---------- Who may do what ----------

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.roadblocks enable row level security;
alter table public.roadblock_segments enable row level security;

-- Table rights, checked before the row rules. Nobody gets "delete" on roadblocks, and nobody can
-- read created_by (an account id) through the website's API.
revoke all on table public.roadblocks, public.roadblock_segments from anon, authenticated;

grant select (id, road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, closes_at, reopens_at,
    phase_index, description, detour_note, detour_path, detour_roads, photo,
    archive_reason, archived_at, archived_by_name, created_at, updated_at)
  on table public.roadblocks to anon, authenticated;
grant insert (road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, closes_at, reopens_at,
    phase_index, description, detour_note, detour_path, detour_roads, photo)
  on table public.roadblocks to authenticated;
grant update (road, area_id, pin, closure, modes, radius_m, status, start_date, end_date, closes_at, reopens_at,
    phase_index, description, detour_note, detour_path, detour_roads, photo, archive_reason)
  on table public.roadblocks to authenticated;

-- An edit replaces all the lines (delete, then insert), so there is no "update" on them.
grant select on table public.roadblock_segments to anon, authenticated;
grant insert (roadblock_id, sort_order, kind, road, path, modes) on table public.roadblock_segments to authenticated;
grant delete on table public.roadblock_segments to authenticated;

-- "(select ...)" around the helper makes Postgres work it out once per query, not once per row.
create policy "Guests can see roadblocks on the map"
  on public.roadblocks for select
  to anon
  using (archive_reason is null);

create policy "Users can see roadblocks on the map, verified admins also past ones"
  on public.roadblocks for select
  to authenticated
  using (archive_reason is null or (select private.is_verified_admin()));

create policy "Verified admins can add roadblocks"
  on public.roadblocks for insert
  to authenticated
  with check ((select private.is_verified_admin()));

create policy "Verified admins can change roadblocks"
  on public.roadblocks for update
  to authenticated
  using ((select private.is_verified_admin()))
  with check ((select private.is_verified_admin()));

-- The question "can you see its roadblock?" goes through the rules above, so both always agree.
create policy "Drawn lines are visible with their roadblock"
  on public.roadblock_segments for select
  to anon, authenticated
  using (exists (select 1 from public.roadblocks r where r.id = roadblock_id));

create policy "Verified admins can add drawn lines"
  on public.roadblock_segments for insert
  to authenticated
  with check ((select private.is_verified_admin()));

create policy "Verified admins can delete drawn lines"
  on public.roadblock_segments for delete
  to authenticated
  using ((select private.is_verified_admin()));

-- ---------- Saving one post ----------

-- A post changes several tables. Postgres runs a function as one step: if any line fails, everything
-- it did is undone. So the public never reads about a closure that is not on the map.
--
-- new_announcements: [{title, body, priority, area_ids, period_start, period_end, pdf_path, pdf_name}, ...]
-- roadblock_changes: [{kind, id, roadblock}, ...] in the order the admin made them.
--   kind       'add', 'edit', 'done' (works finished), 'remove', or 'restore' (a past one comes back)
--   id         which roadblock; not used for 'add', because the database makes the id
--   roadblock  the details, with the column names above, plus "segments"; not used for 'remove'.
--              Pin and lines are GeoJSON: longitude first, then latitude.
--
-- security invoker: it runs with the caller's own rights, so all the rules above still apply.
create function public.publish_post(new_announcements jsonb, roadblock_changes jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  change jsonb;
  kind text;
  r record;
  target uuid;
begin
  if not private.is_verified_admin() then
    raise exception 'only a verified admin can post' using errcode = 'insufficient_privilege';
  end if;

  -- Every post tells the public what changed. ("is distinct from" also catches an empty value.)
  if jsonb_typeof(new_announcements) is distinct from 'array' or new_announcements = '[]' then
    raise exception 'a post needs at least one announcement' using errcode = 'check_violation';
  end if;

  insert into public.announcements (title, body, priority, area_ids, period_start, period_end, pdf_path, pdf_name)
  select a.title, a.body, a.priority, a.area_ids, a.period_start, a.period_end, a.pdf_path, a.pdf_name
  from jsonb_to_recordset(new_announcements)
    as a (title text, body text, priority text, area_ids text[], period_start date, period_end date, pdf_path text, pdf_name text);

  for change in select value from jsonb_array_elements(roadblock_changes) loop
    kind := change ->> 'kind';
    target := null;

    if kind in ('add', 'edit', 'done', 'restore') then
      select * into r from jsonb_to_record(change -> 'roadblock')
        as d (road text, area_id text, pin jsonb, closure text, modes text[], radius_m smallint, status text,
              start_date date, end_date date, closes_at time, reopens_at time, phase_index smallint,
              description text, detour_note text, detour_path jsonb, detour_roads text[], photo smallint);
    end if;

    if kind = 'add' then
      insert into public.roadblocks (road, area_id, pin, closure, modes, radius_m, status, start_date, end_date,
        closes_at, reopens_at, phase_index, description, detour_note, detour_path, detour_roads, photo)
      values (r.road, r.area_id, extensions.st_geomfromgeojson(r.pin), r.closure, r.modes, r.radius_m, r.status, r.start_date, r.end_date,
        r.closes_at, r.reopens_at, r.phase_index, r.description, r.detour_note, extensions.st_geomfromgeojson(r.detour_path), r.detour_roads, r.photo)
      returning id into target;

    elsif kind in ('edit', 'done', 'restore') then
      -- 'edit' and 'done' need a roadblock that is on the map; 'restore' needs a past one.
      update public.roadblocks b
      set road = r.road, area_id = r.area_id, pin = extensions.st_geomfromgeojson(r.pin), closure = r.closure,
          modes = r.modes, radius_m = r.radius_m, status = r.status, start_date = r.start_date, end_date = r.end_date,
          closes_at = r.closes_at, reopens_at = r.reopens_at, phase_index = r.phase_index,
          description = r.description, detour_note = r.detour_note,
          detour_path = extensions.st_geomfromgeojson(r.detour_path), detour_roads = r.detour_roads, photo = r.photo,
          archive_reason = case when kind = 'done' then 'done' end
      where b.id = (change ->> 'id')::uuid
        and (b.archive_reason is not null) = (kind = 'restore')
      returning b.id into target;

    elsif kind = 'remove' then
      update public.roadblocks b
      set archive_reason = 'removed'
      where b.id = (change ->> 'id')::uuid and b.archive_reason is null
      returning b.id into target;

    else
      raise exception 'unknown kind of change' using errcode = 'check_violation';
    end if;

    -- Another admin may have taken it off the map (or put it back) a moment ago. Stop the whole post.
    if target is null then
      raise exception 'a roadblock in this post was changed by someone else' using errcode = 'no_data_found';
    end if;

    if kind <> 'remove' then
      delete from public.roadblock_segments where roadblock_id = target;
      insert into public.roadblock_segments (roadblock_id, sort_order, kind, road, path, modes)
      select target, s.n, s.line ->> 'kind', coalesce(s.line ->> 'road', ''), extensions.st_geomfromgeojson(s.line -> 'path'),
             case when jsonb_typeof(s.line -> 'modes') = 'array' then array(select jsonb_array_elements_text(s.line -> 'modes')) end
      from jsonb_array_elements(coalesce(change #> '{roadblock,segments}', '[]')) with ordinality as s (line, n);
    end if;
  end loop;
end;
$$;

comment on function public.publish_post(jsonb, jsonb) is 'Saves the announcements and roadblock changes of one post: all of it or nothing. Verified admins only.';

-- Postgres and Supabase let everyone call a new function in public. Only signed-in users may call
-- this one, and its first line refuses everybody who is not a verified admin.
revoke all on function public.publish_post(jsonb, jsonb) from public, anon;
grant execute on function public.publish_post(jsonb, jsonb) to authenticated;
