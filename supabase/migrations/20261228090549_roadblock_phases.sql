-- Roadblocks: five simple phases instead of seven, and a description that may not be empty.
--
-- MRT Corp's traffic notices give a reason for a closure, but no phases. So the phases are our own words
-- (ROADBLOCK_PHASES in src/lib/roadblock-phases.ts), and the reason is written in the description.
-- "Not started yet" is not saved: the app works it out from the start date.

-- The trigger writes "changed now" on every change. Turn it off while the old rows are converted, so
-- that they keep their real "last updated" time.
alter table public.roadblocks disable trigger stamp_roadblock;

update public.roadblocks
set phase_index = case
  when status = 'completed' then 4 -- Finished
  when phase_index = 0 then 0      -- Site Survey                         -> Just started
  when phase_index <= 2 then 1     -- Utility Relocation, Piling Works    -> In progress
  when phase_index = 3 then 2      -- Pier Construction                   -> Halfway
  else 3                           -- Deck Launching, Road Reinstatement  -> Almost finished
end;

alter table public.roadblocks enable trigger stamp_roadblock;

alter table public.roadblocks
  drop constraint roadblocks_phase_index_check,
  add constraint roadblocks_phase_index_check check (phase_index between 0 and 4),
  -- At least one character that is not a space. The limit of 1000 characters stays.
  add constraint roadblocks_description_given check (description ~ '\S'),
  alter column description drop default;

comment on column public.roadblocks.phase_index is 'Place in ROADBLOCK_PHASES (src/lib/roadblock-phases.ts): 0 = Just started ... 4 = Finished.';
comment on column public.roadblocks.description is 'What people read about the closure, starting with why the road is closed. Never empty.';

-- Who may do what stays the same: no right and no row rule changes here.
