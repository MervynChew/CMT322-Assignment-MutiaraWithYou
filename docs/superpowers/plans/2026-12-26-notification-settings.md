# Saved notification choices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, in one session, stopping after each task (see `CLAUDE.md`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save each person's notification switches (Email, WhatsApp, SMS, Smart location) in the database, so they stay after a reload and on another device. Nothing is sent yet (FR-15); the screen must say so.

**Architecture:** Four new columns on `public.profiles`, which already has one row per person and Row Level Security (own row only). The server reads them with the viewer (`src/lib/data/viewer.ts`) and the browser store copies them, the same way as name and phone. A Server Action `updateNotification` saves one switch at a time.

**Tech Stack:** Supabase Postgres (migration), Next.js 16.4.6 Server Actions, Zod 4, Zustand, `bun test`.

**Spec:** `CLAUDE.md` ("Database rules", "Security rules", "Moving from fake data to real data"); `docs/requirements.md` FR-14 and FR-15. Decisions from chat (26 Dec 2026): columns on `profiles`, not a new table; a short note that sending is not ready yet. Area subscriptions (the list under Smart location) are step 5, not this plan.

## Global Constraints

- Change the database only through a new file in `supabase/migrations/`. Never edit the old one.
- Users may update only `full_name`, `phone` and the four new columns. Never `role`.
- Every Server Action checks the person (guests refused, admins need two-step sign-in) and its input with Zod.
- A missing or odd value in a new column must never sign anyone out (use safe defaults, like `memberSince`).
- New-account defaults stay as today: email on, WhatsApp off, SMS off, Smart location off.
- Keep the current look. Change only what the task needs.

## Review Focus

1. Citizen A calls `updateNotification` while signed in and tries to change citizen B's row: impossible (the row id comes from the server, and RLS checks it again). Task 1 SQL test.
2. A citizen tries `update profiles set role = 'admin'` after this migration: still refused. Task 1 SQL test.
3. The save fails (offline, session ended): the switch flips back and a message says why, so the screen never shows an unsaved choice. Task 3.
4. Two quick taps on one switch: the last tap wins in the database and on screen. Task 3.
5. The code runs before the migration is applied: login must not break. Order: apply the migration first (Task 1), then the code that reads the columns (Task 2).

---

### Task 1: Database columns and their rules

**Files:**
- Create: `supabase/migrations/20261226090323_add_notification_settings.sql`, `supabase/tests/notification_settings_rls.sql`

- [x] Write the migration: add `notify_email boolean not null default true`, `notify_whatsapp boolean not null default false`, `notify_sms boolean not null default false`, `smart_location boolean not null default false`; `grant update (notify_email, notify_whatsapp, notify_sms, smart_location)` to `authenticated`. The existing policies already limit updates to the person's own row.
- [x] **Ask the team**, then apply it to the live project. Keep the file name's version the same as the live history.
- [x] SQL checks inside a transaction that is rolled back (nothing is kept): guest can't read or update; citizen A can update A's switches; A can't read or update B's row; A can't set `role`; admin can update their own switches only.
- [x] Run Supabase's security advisor.

### Task 2: Server side (tests first)

**Files:**
- Create: `src/lib/validation/notifications.ts`, `tests/notification-settings.test.ts`
- Modify: `src/lib/types.ts` (Viewer gets `notifications`), `src/lib/auth/viewer.ts` (`toViewer` reads the columns with safe defaults; `syncViewerUser` takes the server's choices), `src/lib/data/viewer.ts` (select the columns), `src/lib/actions/profile.ts` (`updateNotification`), `tests/viewer.test.ts`, `tests/admin-access.test.ts`

- [x] Tests: the input `{ key, value }` accepts only the four keys and a true/false value; each key maps to its column; `toViewer` reads the switches, and a missing or odd column becomes the default; `syncViewerUser` uses the server's switches.
- [x] Watch them fail, write the code, watch them pass.
- [x] `updateNotification(input)`: person check (`getAdminCheck` + `profileEditor`), Zod, update only the person's own row, return the saved switches.

### Task 3: Screens

**Files:**
- Create: `src/lib/notification-saver.ts` (the logic, testable without React), `src/hooks/use-save-notification.ts`, `tests/notification-saver.test.ts`
- Modify: `src/components/modules/user/profile-view.tsx`, `src/components/modules/gov/admin-profile.tsx`, `src/lib/validation/notifications.ts`, `src/lib/validation/profile.ts`, `src/lib/actions/profile.ts`, `src/lib/types.ts`, `tests/notification-settings.test.ts`, `tests/profile-validation.test.ts`

- [x] A small hook: flip the switch at once, call `updateNotification`, and flip it back with a message if the save fails. Only the newest tap's answer counts.
- [x] Citizen page: Email, WhatsApp, SMS and Smart location use the hook. Admin page: "Email me new citizen reports" uses it.
- [x] Honest text: a line saying the choices are saved and sending starts later; change the toast "Announcements will be sent to …" so it no longer promises a message.

**Change from the team (26 Dec 2026), added to Task 3:**
- [x] Admins get email only (one for each new citizen report). The server refuses an admin turning on WhatsApp, SMS or Smart location. An admin who opens `/profile` sees a link to `/admin/profile` instead of the citizen switches.
- [x] A switch turns on only when the profile has what it needs: WhatsApp and SMS need a phone number, email needs an email address. Turning a switch off is always allowed. Checked on the server (`notificationChangeProblem`) with the role and phone read from the database.
- [x] Removing the phone also turns WhatsApp and SMS off, in the same save (`toProfileRow`).
- [x] A database `check` rule so that WhatsApp/SMS can never be on without a phone, even if someone skips our server (team's OK on 26 Dec 2026): `supabase/migrations/20261226102223_phone_alerts_need_phone.sql`, tested by `supabase/tests/phone_alerts_rule.sql` (failed before the migration, passes after). Citizen A in `notification_settings_rls.sql` now has a made-up phone, because that test turns WhatsApp and SMS on.

### Task 4: Check and record

- [x] Lint, type check, `bun test`, build. A guest calling `updateNotification` is refused. (26 Dec 2026: lint 0, tsc 0, 325/325 tests, build OK; SQL tests 8 + 10 + 12 checks pass; advisors: only the old leaked-password warning.)
- [x] Update FR-14 and FR-15 in `docs/requirements.md`.
- [ ] Ask the team to test in the browser as citizen and admin, and to run `/security-review`.
