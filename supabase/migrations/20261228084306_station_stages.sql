-- Station progress: an admin now picks only the stage a station is in. No percentage any more.
--
-- MRT Corp publishes one percentage for the whole line, and none for a single station, so a percentage
-- per station would be a guess. The names of the stages are our own, in the usual order of building a
-- raised station. The app keeps them in STATION_STAGES (src/lib/stations.ts); here we save only the number.

-- The trigger writes "changed now, by this person" on every change. Take it off first, so that
-- converting the old rows below keeps their real date and person. It comes back at the end.
drop trigger set_station_editor on public.stations;

alter table public.stations
  drop constraint stations_progress_with_phase,
  drop constraint stations_completed_is_100,
  drop constraint stations_phase_index_check,
  drop column progress;

alter table public.stations rename column phase_index to stage;

-- Old phases to new stages. Road Reinstatement (5) matches none of the new stages, so such a station goes
-- back to "No update yet".
update public.stations
set stage = case stage
  when 0 then 0 -- Site Survey        -> Site Preparation
  when 1 then 0 -- Utility Relocation -> Site Preparation
  when 2 then 1 -- Piling Works       -> Foundation Works
  when 3 then 2 -- Pier Construction  -> Station Structure
  when 4 then 2 -- Deck Launching     -> Station Structure
  when 6 then 5 -- Completed          -> Completed
end
where stage is not null;

alter table public.stations
  add constraint stations_stage_check check (stage between 0 and 5);

comment on table public.stations is 'The LRT stations and the construction stage of each one. Anyone can read them; only a verified admin (aal2) can change the stage.';
comment on column public.stations.stage is 'Place in STATION_STAGES (src/lib/stations.ts): 0 = Site Preparation ... 5 = Completed. Empty = no update yet.';

create trigger set_station_editor
  before update of stage on public.stations
  for each row execute function private.set_station_editor();

-- Who may do what stays the same. Postgres keeps the rights of a renamed column, so everyone can read
-- "stage" and signed-in users may write it, and the row rule still allows that only for a verified
-- admin. supabase/tests/stations_rls.sql checks this.
