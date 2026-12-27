-- Which areas an announcement is about, so later the citizens who follow them can be told (FR-15).
--
-- area_ids is a list of ids from public.areas. An empty list means "all areas". Announcements that
-- were published before this column existed become "all areas".
--
-- Why a list in one column, and not a separate table with one row per area: the Post tab saves
-- several announcements in one insert, all of them or none. With the areas in the same row, one
-- insert still saves everything. The cost: Postgres cannot put a foreign key on a list, so the
-- function below checks the ids instead.

alter table public.announcements
  add column area_ids text[] not null default '{}'
    -- A plain list only, never a list of lists.
    check (coalesce(array_ndims(area_ids), 1) = 1);

comment on column public.announcements.area_ids is 'Ids from public.areas. Empty = all areas. Checked by the trigger check_announcement_areas.';

-- Refuses an area that does not exist, the same area twice, and an empty value (null) in the list.
-- One comparison finds all three: how many real areas match must equal how long the list is.
-- security invoker: it runs with the caller's own rights, and everyone may read public.areas.
-- set search_path = '': every name is written in full, so nobody can slip in a look-alike table.
create function private.check_announcement_areas()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select count(*) from public.areas where id = any (new.area_ids)) <> cardinality(new.area_ids) then
    raise exception 'area_ids has an unknown or repeated area' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Nobody may call the function directly; it only runs from the trigger.
revoke all on function private.check_announcement_areas() from public, anon, authenticated;

create trigger check_announcement_areas
  before insert or update of area_ids on public.announcements
  for each row execute function private.check_announcement_areas();

-- Signed-in users may write this column too. The row rules from create_announcements still allow it
-- only for an admin who passed two-step sign-in. Everyone can already read the whole table.
grant insert (area_ids), update (area_ids) on table public.announcements to authenticated;
