-- Station progress: how far each LRT station is built, entered by the MRT Corp team.
--
-- One row per station, all added here. Everyone can read them, guests too. Only an admin who passed
-- two-step sign-in (aal2) can change a station's progress and phase, and nothing else.
-- The rows start empty, because no public source gives the progress of each station. The screens then
-- say "No update yet" instead of showing a number that somebody made up.
--
-- The app keeps the station list (with the places on the map) in src/lib/stations.ts, and
-- tests/stations.test.ts checks that the codes and names are the same here.

create table public.stations (
  -- The station's code on the line, for example 'S18'. It never changes.
  code text primary key check (code ~ '^[A-Z][0-9]{2}$'),
  name text not null unique check (char_length(name) between 1 and 60),
  -- Empty (null) means "no update yet". 0 means "we looked, and nothing is built yet".
  progress smallint check (progress between 0 and 100),
  -- Place in CONSTRUCTION_PHASES (src/lib/mock-data.ts): 0 = Site Survey ... 6 = Completed.
  phase_index smallint check (phase_index between 0 and 6),
  -- When it was last changed, and by whom. The database fills these in (trigger below).
  updated_at timestamptz,
  updated_by uuid references public.profiles (id) on delete set null,
  constraint stations_progress_with_phase
    check ((progress is null) = (phase_index is null)),
  constraint stations_completed_is_100
    check ((progress = 100) = (phase_index = 6))
);

comment on table public.stations is 'The LRT stations and how far each one is built. Anyone can read them; only a verified admin (aal2) can change the progress.';
comment on column public.stations.updated_by is 'The admin who changed it last. Filled in by the database; not readable through the website.';

insert into public.stations (code, name) values
  ('S31', 'Penang Sentral'),
  ('S30', 'Jalan Bagan Luar'),
  ('S19', 'Macallum'),
  ('S20', 'KOMTAR'),
  ('S18', 'Bandar Sri Pinang'),
  ('S17', 'Sungai Pinang'),
  ('S16', 'East Jelutong'),
  ('S15', 'Penang Waterfront'),
  ('S14', 'Gelugor'),
  ('S13', 'Jalan Universiti'),
  ('S12', 'Batu Uban'),
  ('S11', 'Sungai Dua'),
  ('S10', 'Sungai Nibong'),
  ('S09', 'Bukit Jambul'),
  ('S08', 'SPICE'),
  ('S07', 'Jalan Tengah'),
  ('S06', 'FIZ North'),
  ('S05', 'FIZ South'),
  ('S04', 'Sungai Tiram'),
  ('S03', 'Penang International Airport'),
  ('S02', 'Permatang Damar Laut'),
  ('A01', 'PSR-A');

-- Every foreign key gets an index.
create index stations_updated_by_idx on public.stations (updated_by);

-- Writes the time and the person of each change.
-- "of progress, phase_index": it runs only when one of these is set, so deleting an admin's account
-- (which empties updated_by) does not make an old update look new.
create function private.set_station_editor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  -- Empty when the database owner changes it in the SQL editor.
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

revoke all on function private.set_station_editor() from public, anon, authenticated;

create trigger set_station_editor
  before update of progress, phase_index on public.stations
  for each row execute function private.set_station_editor();

-- ---------- Who may do what ----------

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.stations enable row level security;

-- Table rights, checked before the row rules. Everyone may read everything but who changed it.
-- Signed-in users may write only these two columns, and the row rule below then allows it only for a
-- verified admin. Nobody may add or delete a station: that needs a new migration.
revoke all on table public.stations from anon, authenticated;
grant select (code, name, progress, phase_index, updated_at) on table public.stations to anon, authenticated;
grant update (progress, phase_index) on table public.stations to authenticated;

create policy "Anyone can read stations"
  on public.stations for select
  to anon, authenticated
  using (true);

-- "(select ...)" makes Postgres work it out once per query, not once per row.
create policy "Verified admins can update station progress"
  on public.stations for update
  to authenticated
  using ((select private.is_verified_admin()))
  with check ((select private.is_verified_admin()));
