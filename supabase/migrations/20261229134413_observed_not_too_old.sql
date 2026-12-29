-- The oldest "date and time observed" a citizen may give (FR-16).
--
-- Our form and our server accept the last 12 months. But a signed-in citizen can also call the database
-- directly, without our form. Then "-infinity" or a year before Christ was saved, and our pages cannot
-- show such a date: one text like that closed the whole list of reports for every admin.
--
-- 400 days is a bit more than our own 12 months, so the database never refuses what the form accepts.
-- "Not in the future" is the other half of this rule (migration create_reports).
--
-- If this migration fails with "is violated by some row", a text with a bad date is saved already.
-- Look at it first, correct its date in Supabase, then run this again.

alter table public.report_entries
  add constraint report_entries_not_too_old check (observed_at >= created_at - interval '400 days');
