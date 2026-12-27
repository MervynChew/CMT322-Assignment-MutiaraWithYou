-- A post may now have only roadblock changes (the switch "Add announcement to this post" in the Post tab).
-- Before, publish_post() refused every post without an announcement. An empty post is still refused.
--
-- Only the check at the start of the function is different from the migration create_roadblocks.
-- "create or replace" keeps who may call it: signed-in users, and the first line lets only verified admins through.

create or replace function public.publish_post(new_announcements jsonb, roadblock_changes jsonb)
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

  -- The list of announcements may be empty. ("is distinct from" also catches an empty value.)
  if jsonb_typeof(new_announcements) is distinct from 'array' then
    raise exception 'the announcements of a post must be a list' using errcode = 'check_violation';
  end if;
  if new_announcements = '[]' and coalesce(roadblock_changes, '[]') = '[]' then
    raise exception 'a post needs at least one announcement or roadblock change' using errcode = 'check_violation';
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
