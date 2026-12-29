-- Citizen reports (FR-16): what a citizen saw at a roadblock, and the updates they add later.
--
-- reports:                  one row for each report: who sent it, about which roadblock, viewed or not.
-- report_entries:           the texts of a report. Number 0 is the first one, 1 to 10 are later updates.
-- roadblock_report_counts:  how many reports each roadblock has. The only part everyone may see.
-- submit_report():          saves a new report, or adds an update to the open one. All of it or nothing.
--
-- A citizen sees only their own reports. An admin who passed two-step sign-in ("aal2") sees all of
-- them. Guests see none, only the count. Our Server Action checks this first; the rules below make
-- the database check it again.
--
-- Marking a report as viewed, stars and photos come in later migrations.

-- ---------- The reports ----------

create table public.reports (
  -- The number people see: 1001 is shown as RPT-1001. The database counts up by itself.
  id bigint generated always as identity (start with 1001) primary key,
  -- The database fills this in from the login token; the app cannot send it.
  -- Deleting an account also deletes its reports.
  citizen_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- A roadblock is never deleted, only taken off the map, so a report always keeps its roadblock.
  roadblock_id uuid not null references public.roadblocks (id),

  -- A copy of how things were when the report was sent (trigger below). With the name and email here,
  -- admins never need the right to read every citizen's profile. With the road here, the citizen
  -- still sees which road it was after the roadblock is off the map.
  reporter_name text not null check (char_length(reporter_name) between 1 and 100),
  reporter_email text not null check (char_length(reporter_email) between 1 and 320),
  road text not null,
  area_id text not null references public.areas (id),

  created_at timestamptz not null default now(),
  -- Empty = waiting for review. Otherwise when an admin viewed it.
  viewed_at timestamptz
);

comment on table public.reports is 'Citizen reports. A citizen sees only their own; a verified admin (aal2) sees all.';
comment on column public.reports.viewed_at is 'Empty = pending review. The citizen can add updates only while it is empty.';

-- One open report per person for each roadblock. Two quick taps on Submit can both pass a check in
-- our code; this rule lets only one of them through.
create unique index reports_one_open_idx on public.reports (citizen_id, roadblock_id) where viewed_at is null;
-- "The reports of one person, newest first". It also covers the foreign key citizen_id.
create index reports_citizen_idx on public.reports (citizen_id, created_at desc);
-- Every foreign key gets an index.
create index reports_roadblock_id_idx on public.reports (roadblock_id);
create index reports_area_id_idx on public.reports (area_id);

-- ---------- The texts ----------

create table public.report_entries (
  report_id bigint not null references public.reports (id) on delete cascade,
  -- 0 = the first text, 1 to 10 = updates. So one report can never grow without end.
  entry_no smallint not null check (entry_no between 0 and 10),
  category text not null check (category in ('inaccurate-status', 'wrong-period', 'safety-hazard', 'congestion', 'other')),
  observed_at timestamptz not null,
  note text not null check (char_length(btrim(note)) between 15 and 500 and char_length(note) <= 500),
  created_at timestamptz not null default now(),
  -- The two together are the key, so two updates sent at the same moment can't get the same number.
  primary key (report_id, entry_no),
  -- Nobody can have seen something in the future. Ten minutes are for a phone clock that is fast.
  constraint report_entries_not_in_future check (observed_at <= created_at + interval '10 minutes')
);

comment on table public.report_entries is 'The first text of a report and its updates. Visible to whoever can see the report.';

-- ---------- The number everyone may see ----------

-- Guests must not read public.reports at all, so the total has its own small table. It says how many,
-- and nothing about who.
create table public.roadblock_report_counts (
  roadblock_id uuid primary key references public.roadblocks (id) on delete cascade,
  total integer not null check (total >= 0)
);

comment on table public.roadblock_report_counts is 'How many reports each roadblock has. Public, and only a number. Kept right by a trigger on reports.';

-- ---------- What the database fills in by itself ----------

-- security invoker: it runs with the citizen's own rights, so it can read only their own profile.
create function private.fill_report()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Only when someone is signed in: the database owner (SQL editor) may fill these in by hand.
  if (select auth.uid()) is not null then
    new.reporter_name := (select full_name from public.profiles where id = (select auth.uid()));
    new.reporter_email := coalesce(nullif((select auth.jwt()) ->> 'email', ''), 'Not available');
    select r.road, r.area_id into new.road, new.area_id from public.roadblocks r where r.id = new.roadblock_id;
  end if;
  return new;
end;
$$;

create trigger fill_report
  before insert on public.reports
  for each row execute function private.fill_report();

-- security definer: this one runs with the owner's rights, because nobody may write the count
-- themselves. It is safe here: it takes no input, does only this, and cannot be called directly.
create function private.count_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.roadblock_report_counts as c (roadblock_id, total)
    values (new.roadblock_id, 1)
    on conflict (roadblock_id) do update set total = c.total + 1;
  else
    -- A report goes away only together with its account.
    update public.roadblock_report_counts set total = total - 1 where roadblock_id = old.roadblock_id;
  end if;
  return null; -- the answer of an "after" trigger is not used
end;
$$;

create trigger count_report
  after insert or delete on public.reports
  for each row execute function private.count_report();

revoke all on function private.fill_report(), private.count_report() from public, anon, authenticated;

-- ---------- Who may do what ----------

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.reports enable row level security;
alter table public.report_entries enable row level security;
alter table public.roadblock_report_counts enable row level security;

-- Table rights, checked before the row rules. Guests get only the count.
-- A citizen may send only the roadblock and the text. Nobody can change or delete a report.
revoke all on table public.reports, public.report_entries, public.roadblock_report_counts from anon, authenticated;
grant select on table public.reports, public.report_entries to authenticated;
grant insert (roadblock_id) on table public.reports to authenticated;
grant insert (report_id, entry_no, category, observed_at, note) on table public.report_entries to authenticated;
grant select on table public.roadblock_report_counts to anon, authenticated;

-- "(select ...)" makes Postgres work it out once per query, not once per row.
create policy "Citizens can see their own reports, verified admins all of them"
  on public.reports for select
  to authenticated
  using (citizen_id = (select auth.uid()) or (select private.is_verified_admin()));

-- Citizens only, in their own name, and only about a roadblock that is on the map and not finished.
create policy "Citizens can report a roadblock on the map"
  on public.reports for insert
  to authenticated
  with check (
    citizen_id = (select auth.uid())
    and (select role from public.profiles where id = (select auth.uid())) = 'public'
    and exists (
      select 1 from public.roadblocks r
      where r.id = reports.roadblock_id and r.archive_reason is null and r.status <> 'completed'
    )
  );

-- The question "can you see its report?" goes through the rule above, so both always agree.
create policy "Texts are visible with their report"
  on public.report_entries for select
  to authenticated
  using (exists (select 1 from public.reports r where r.id = report_id));

-- Only to their own report, only until an admin has viewed it, and only while the road is on the map.
create policy "Citizens can add to their own open report"
  on public.report_entries for insert
  to authenticated
  with check (exists (
    select 1 from public.reports r
    join public.roadblocks b on b.id = r.roadblock_id
    where r.id = report_entries.report_id
      and r.citizen_id = (select auth.uid())
      and r.viewed_at is null
      and b.archive_reason is null and b.status <> 'completed'
  ));

-- The count shows with its roadblock: a past one is hidden from the public, and so is its count.
create policy "The report count is visible with its roadblock"
  on public.roadblock_report_counts for select
  to anon, authenticated
  using (exists (select 1 from public.roadblocks r where r.id = roadblock_id));

-- ---------- Sending a report ----------

-- One call saves the report and its text together, so a report never exists without a text.
-- Is there still an open report from this person about this roadblock? Then the text becomes an update.
-- security invoker: it has no more rights than the person who calls it, so every rule above applies.
create function public.submit_report(target uuid, category text, observed_at timestamptz, note text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  open_id bigint;
  next_no smallint := 0;
begin
  if not exists (
    select 1 from public.roadblocks r
    where r.id = target and r.archive_reason is null and r.status <> 'completed'
  ) then
    raise exception 'this roadblock is not on the map any more' using errcode = 'no_data_found';
  end if;

  select r.id into open_id from public.reports r
  where r.citizen_id = (select auth.uid()) and r.roadblock_id = target and r.viewed_at is null;

  if open_id is null then
    insert into public.reports (roadblock_id) values (target) returning id into open_id;
  else
    select coalesce(max(e.entry_no) + 1, 0) into next_no from public.report_entries e where e.report_id = open_id;
    if next_no > 10 then
      raise exception 'this report has no updates left' using errcode = 'too_many_rows';
    end if;
  end if;

  insert into public.report_entries (report_id, entry_no, category, observed_at, note)
  values (open_id, next_no, submit_report.category, submit_report.observed_at, submit_report.note);

  return jsonb_build_object('id', open_id, 'update', next_no > 0);
end;
$$;

comment on function public.submit_report(uuid, text, timestamptz, text) is 'Sends a report about a roadblock, or adds an update to the open one. Citizens only (the row rules check it).';

revoke all on function public.submit_report(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.submit_report(uuid, text, timestamptz, text) to authenticated;
