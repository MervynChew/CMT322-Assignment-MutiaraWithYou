-- A star is only for a viewed report (FR-04, FR-05).
--
-- Allowed:      pending / viewed / viewed with a star.
-- Not allowed:  pending with a star. So a report must be viewed before it can get a star, and the star
--               must come off before the report can go back to pending.
--
-- The buttons and the Server Action follow the same rule. This one is the last check: it also holds when
-- two admins press at the same moment, or when our own code has a bug.
--
-- If this migration fails with "is violated by some row", a report in the table breaks the rule already.
-- An admin can fix it in the app: mark that report as viewed, or remove its star. Then run this again.

alter table public.reports
  add constraint reports_star_needs_view check (focused_at is null or viewed_at is not null);
