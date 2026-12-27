# MutiaraWithYou: requirements, current status and marks

Sources: Part A report (Group 11), Part B demo rubric 2026/2027, and the code at commit `54c4602` (15 Nov 2026).
Claude: read this before planning a feature. Update the Status column when a feature is really working.

Status words: **Screen only** = the page exists but data is fake or stays in the browser. **Missing** = not built. **Done** = works with the real database on the live site.

## People who use the app

| Role in code | Who | Can do |
| --- | --- | --- |
| `guest` | Anyone not logged in | View and search announcements, roadblocks and the map |
| `public` | Registered citizen | Guest actions, plus route check, reports, area subscriptions, notifications, profile |
| `admin` | MRT Corp project team | Manage announcements and roadblocks, review reports, view the dashboard |

## Functional requirements

| ID | Requirement | Status |
| --- | --- | --- |
| FR-01 | Admin publishes announcements | Real (27 Dec 2026), not on the live site yet. The admin publishes on the Announcements page, or with a post on the Post tab. Server Actions (`src/lib/actions/announcements.ts`) save it in the `announcements` table. They check the person with Supabase Auth (only an admin who passed two-step sign-in) and every field with Zod (`src/lib/validation/announcement.ts`). Row Level Security lets only such an admin write, and the database fills in the author. The PDF is checked on the server by its first bytes (`%PDF-`) and its size, and stored under a random name in the public `announcement-pdfs` bucket. Limit: 4 MB per PDF, and 4 MB for all the PDFs of one post, because Vercel accepts at most 4.5 MB in one request. A post saves its announcements and its roadblock changes (FR-12) together in one database function (`publish_post`), so all or none; if that fails, its uploaded PDFs are deleted again. An announcement in a post must fit the roadblocks of that post: only their locations, and dates that cover all the closed days (the same days, or earlier and later). The form fills this in, and the server checks it again with the same rules (`src/lib/post-match.ts`). The Announcements page has no such rule. A switch on the Post tab reminds the admin to add an announcement: it is on for every new post, and when it is off only the roadblocks are posted. An empty post is always refused. Checked: a guest calling each action is refused; a request over 4.5 MB is refused; the database rules were tested as guest, citizen A, citizen B and admin (`supabase/tests/announcements_rls.sql`, 25 tests); one announcement with a PDF was published in the browser as an admin. Affected location: the admin must pick one or more of the 11 areas, or "All areas"; picking nothing is refused by the form and by the server, so a forgotten location never becomes "All areas". It is saved as a list of area ids in the column `area_ids` (an empty list means all areas), and the database refuses an unknown or repeated area (`supabase/tests/announcement_areas.sql`, 12 checks, run on a local test Postgres as guest, citizen A, citizen B and admin). The location shows on every announcement. Tried in the browser as an admin (27 Dec 2026): publishing with a location, and a post from the Post tab with only a roadblock change, saved in the live database |
| FR-02 | Admin edits details, dates and priority | Real (27 Dec 2026), not on the live site yet. Edit changes the title, details, affected location, dates (Malaysia time), priority and PDF: a new PDF replaces the old one, or the PDF can be taken off; the old file is then deleted. Same checks as FR-01; the author never changes. Editing in the browser as an admin is still to be tried |
| FR-03 | Admin deletes, after a confirmation prompt | Real (27 Dec 2026), not on the live site yet. Delete asks first, then removes the row and its PDF. Same checks as FR-01. Deleting in the browser as an admin is still to be tried |
| FR-04 | Admin views reports and changes their status | Screen only |
| FR-05 | Admin stars reports that need follow-up | Screen only |
| FR-06 | Show roadblocks and announcements | Real (27 Dec 2026), not on the live site yet. Announcements: read from the database for everyone, guests too, on the home page and in the navbar menu, and kept in a shared cache for a short time; a change clears it at once (`updateTag`). If the database cannot be reached, the list says so instead of showing old or made-up items. The sample announcements are deleted. Roadblocks: read from the `roadblocks` and `roadblock_segments` tables in the same way (`src/lib/data/roadblocks.ts`), for the home page, the map, the profile, the report form and the admin pages. While the list is loading, or when it cannot be read, no page says that a road is open. The sample roadblocks are deleted |
| FR-07 | Filter by timeline (all, active, upcoming) and transport (car, motorcycle, pedestrian) | Real (27 Dec 2026), not on the live site yet. The filters work in the browser on the real roadblocks (FR-06). Timeline is on the home page; transport is on the home page and the map. The start date decides if a closure is upcoming or active, so it turns active by itself on its first day. Who is blocked is one choice for the whole roadblock (`src/lib/blocked-traffic.ts`), so the public sees the same as the admin posted |
| FR-08 | Button from a roadblock post to its place on the map | Real (27 Dec 2026), not on the live site yet. "View on map" on each roadblock card opens the map at that roadblock, with its details and its detour |
| FR-09 | Map shows closures plotted by the admin | Real (27 Dec 2026), not on the live site yet. The map shows the pins, the closed stretches and the detour that the admin drew, read from the database (FR-06, FR-12). A new post clears the shared cache at once. Past roadblocks are never sent to the public: Row Level Security hides them from guests and citizens |
| FR-10 | Search any address and see if it is in a closure | Partly real: the closures are real (FR-06), but the search uses a fixed list of places |
| FR-11 | Check a route for closures and suggest another route | Partly real: the closures are real (FR-06), but the routes are drawn curves, not real roads |
| FR-12 | Admin draws closures on the map | Real (27 Dec 2026), not on the live site yet. The admin adds, edits, marks as done, removes and restores roadblocks on the Post tab. The changes wait on the receipt in the browser until Post, then the Server Action `publishPost` (`src/lib/actions/announcements.ts`) saves them. It checks the person as in FR-01 and every field with Zod (`src/lib/validation/roadblock.ts`): a pin and lines inside Penang, real dates, at most 20 roadblocks in one post, and a detour that does not use a closed road. The blocked zone (the circle round the pin, 50 m to 1 km) must always cover every closed road and the detour: the Post tab makes the circle bigger or refuses the line, and the server checks it again with the same rules (`src/lib/blocked-zone.ts`). The database checks again, and fills in who made or removed a roadblock. If another admin changed the same roadblock first, the post is refused with a message and nothing is saved. Done and removed roadblocks are kept as past roadblocks, which only an admin who passed two-step sign-in can see. The drawn lines follow real roads through a public OSRM server; our own map server is still planned. Checked: the database rules were tested as guest, citizen A, citizen B and admin (`supabase/tests/roadblocks_rls.sql`, 14 groups of checks, run on a local test Postgres). Tried in the browser as an admin on the live database: adding and editing. Mark as done, remove and restore passed the automated checks; trying them by hand on the live database is still to be confirmed |
| FR-13 | Register and verify the account | Register: real (Supabase Auth, profile saved in the database). Verify: not yet. "Confirm email" is off in Supabase while we build; turn it on, with our own email sender, before the demo |
| FR-14 | User updates profile and security settings | Partly real: citizens and admins can change their name and phone, saved in `profiles` by a Server Action (`src/lib/actions/profile.ts`) that checks the person with Supabase Auth and the input with Zod; Row Level Security allows only their own row, and only the name, phone and notification columns (never the role); an admin must have passed two-step sign-in. Removing the phone also turns WhatsApp and SMS off in the same save (FR-15). The email is read-only until email confirmation is built. Shared rules for sign-up and profile: the phone must be a Malaysian mobile number (10 or 11 digits, 01X…), saved as `+60…` and shown as `+6012-345 6789`; a name may have letters of any language and `. ' - / @ ( )`, and no rude words in Malay, English or local slang (`src/lib/validation/rude-words.ts`). No made-up details on the profile pages (26 Dec 2026): the avatar initials come from the real name (one shared function, `src/lib/initials.ts`, also used by the navbar); "Member since" shows the account's real `profiles.created_at`, read with the viewer; the made-up admin "Staff ID" is gone; the admin's Posts / Announcements / Reviews counts are hidden, because they came from sample data and posts do not record their admin yet (add them back, counted by the database, after FR-01 to FR-09). The citizen's "Reports filed" counts only that person's own reports; reports stay in the browser tab until FR-16 saves them in Supabase. "Alert channels on" counts the person's saved switches (FR-15). "Areas followed" counts the areas the person saved in the database (FR-15), and shows 0 while smart location is off. Password change: real, on both profile pages. The person types the current password, then the new one twice. Our Server Action (`changePassword`) checks the person (an admin must have passed two-step sign-in) and the form with Zod (the new password meets the sign-up rules). Then, in this order (`checkBeforePasswordChange` in `src/lib/auth/current-password.ts`): first it checks the current password itself, by signing in once more on a separate client that keeps no cookies and ending that extra session at once; only then does it refuse a new password that is the same as the current one (capital letters count). Checking the current password first means a wrong one always gets "Your current password is wrong.", and nobody can test guesses against Supabase's "same password" answer. Supabase checks it a second time when the dashboard setting "Require current password when updating" is ON (keep it on as a second lock). Last, we sign out the person's other devices. "Secure password change" must stay OFF until our email sending works, because it emails a code. Found in the browser test (26 Dec 2026): the Supabase setting was off, so a wrong current password was accepted; our own check now refuses it whatever the setting. The dev terminal no longer prints Server Action inputs such as passwords (`logging.serverFunctions: false` in `next.config.ts`). Known limit: no lockout after many wrong current passwords, but each wrong try counts as a failed sign-in for Supabase's rate limit, and trying already needs a live login. Checked (25 Dec 2026): a guest calling `changePassword` is refused. Trying it again in the browser as a citizen and as an admin, including a wrong current password, is still to be done. Checked (24 Dec 2026): a guest calling the action is refused; in the database a citizen cannot read or change another person's row, cannot make themselves admin, and a guest cannot read any profile. Saving in the browser as a citizen and as an admin is still to be tried |
| FR-15 | Subscribe to areas and get notifications | Partly real (27 Dec 2026), not on the live site yet. Areas followed: saved in `area_subscriptions`, one switch at a time, by the Server Action `setAreaFollowed` (`src/lib/actions/areas.ts`), which checks the person with Supabase Auth and the input with Zod. Only citizens can follow areas. There are 11 areas along the LRT line, in the `areas` table and in `src/lib/areas.ts` (a test checks that both lists are the same). The database fills in the person from the login token, and Row Level Security shows each person only their own rows; admins cannot see them either. A failed save flips the switch back with a message, and after quick taps the last tap wins (`src/lib/switch-saver.ts`). Turning smart location off only pauses the alerts and keeps the areas; "Remove all areas" on the profile page deletes them, after asking first (`removeAllAreas`). Checked (27 Dec 2026): a guest calling `setAreaFollowed` or `removeAllAreas` is refused; the database rules were tested as guest, citizen A, citizen B and admin on a local test Postgres (`supabase/tests/areas_rls.sql`, 21 checks), and the live tables have the same rules; areas followed by a real account are saved in the live table. Still to be tried in the browser: a second citizen, and "Remove all areas". Notification choices (26 Dec 2026): they are saved in `profiles` (`notify_email`, `notify_whatsapp`, `notify_sms`, `smart_location`), one switch at a time, by the Server Action `updateNotification` (`src/lib/actions/profile.ts`), which checks the person (an admin must have passed two-step sign-in) and the input with Zod. Citizens have email, WhatsApp, SMS and smart location. Admins have email only, one for each new citizen report: the server refuses the others, and an admin who opens `/profile` sees a link to the admin profile instead. WhatsApp and SMS turn on only when a phone number is saved: our server checks this (`notificationChangeProblem` in `src/lib/validation/notifications.ts`), and so does a database rule (`profiles_phone_alerts_need_phone`), even for a save that skips our server. Removing the phone turns both off in the same save. A switch moves at once; if the save fails it flips back with a message, and after quick taps the last tap wins (`src/lib/notification-saver.ts`). The screens say that the choice is saved and sending starts later. Not yet: nothing is sent (no email, WhatsApp or SMS sender), so nobody is told yet when an announcement is about an area they follow (announcements do have an affected location now, see FR-01). When sending is built, it must check the role, the phone and the smart location switch again when it sends. Checked (26 Dec 2026): a guest calling `updateNotification` is refused; in the database a citizen cannot change another person's switches or their own role, and WhatsApp or SMS cannot be on without a phone (`supabase/tests/notification_settings_rls.sql`, `supabase/tests/phone_alerts_rule.sql`). Trying it in the browser as a citizen and as an admin is still to be done |
| FR-16 | Citizen submits a report with optional photos | Screen only: photos are not uploaded |

UC-22 also lets a citizen update their own report. UC-06 is the admin analytics dashboard.

## Quality requirements

| ID | Target |
| --- | --- |
| NFR-01 | Roadblock list loads within 3 seconds |
| NFR-02 | Map closures appear within 5 seconds; pan and zoom respond within 1 second |
| NFR-03 | Search and filter results within 2 seconds |
| NFR-04 | Simple and easy to use |
| NFR-05 | 99% uptime |
| NFR-06 | Announcements still work if the map service fails; show a notice within 3 seconds |
| NFR-07 | Passwords and login tokens handled securely |
| NFR-08 | Only admins can publish, edit, delete, plot closures and view all reports |
| NFR-09 | Ask permission before using location for the 2 km alerts |
| NFR-10 | Use location only for alerts; never share it |

## Data (from the class diagram, matched to the code)

| Table | Holds | Main links |
| --- | --- | --- |
| `profiles` | Name, phone, role, notification choices | One per Supabase Auth user. Email and password stay in Supabase Auth. |
| `areas` | Area names and centre points | |
| `area_subscriptions` | Which user follows which area | profile, area |
| `announcements` | Title, body, dates, priority, PDF | created by an admin |
| `roadblocks` | Road, dates, daily hours, status, blocked transport, point, blocked radius | area, created by an admin |
| `roadblock_segments` | Closed road lines drawn by the admin | roadblock |
| `reports` | Category, viewed, starred | citizen, roadblock |
| `report_entries` | First report text and later updates | report |
| `report_images` | Photo path in Storage | report entry |
| `report_logs` | Which admin viewed or starred it, and when | report, admin |
| `notifications` | Message, read or unread | citizen, announcement or roadblock |

The class diagram makes Roadblock a child of Announcement and links reports to an announcement. The code keeps two separate lists and links reports to a roadblock. We follow the code.

Past roadblocks are kept, not deleted, so an admin can restore them. They stay in `roadblocks`, with the reason (done or removed), the time and the admin's name.

## Demo rubric (50 marks, 8% of the course, 10 minutes)

| Criterion (10 marks each) | What the top band needs | Today |
| --- | --- | --- |
| 1. Hosting | Live public site, HTTPS, works on phones, no runtime errors | No live link found in the repository |
| 2. Sessions | Works for all roles, secure cookies or signed tokens, timeout after inactivity, proper logout | Partly real: sign-up, sign-in and sign-out work for citizens and admins; login cookies are HttpOnly and SameSite=Lax (Secure on HTTPS); the role is read from the database on the server; admin pages ask Supabase Auth on every load, so a login cookie copied before sign-out stops working; after 30 minutes without a click, tap, key press or page load, the next request ends the session in Supabase, deletes the cookies and shows sign-in with a message (a signed HttpOnly "last active" cookie, checked in `src/proxy.ts` and again where page data is read, so addresses the proxy skips cannot show an idle person's details; `SESSION_IDLE_MINUTES` can shorten it for the demo). Admins also need two-step sign-in (2FA): a 6-digit code from an authenticator app (Supabase TOTP); admin pages and `requireAdmin()` need the "aal2" level from the signed token, and the first admin sign-in sets up the app with a QR code. Not yet checked in the browser as an admin (needs a test account) |
| 3. Security | At least 3 measures shown working, HTTPS enforced | Partly: login, profile, announcement and roadblock forms are checked on the server with Zod; `profiles`, `announcements` and `roadblocks` have Row Level Security (only an admin who passed two-step sign-in may change announcements and roadblocks, tested as guest, citizen A, citizen B and admin); announcement PDFs are checked on the server by their first bytes and size and stored under random names; login cookies are HttpOnly; every admin page and admin Server Action checks the admin on the server. The report form is still checked only in the browser (reports are not saved in the database yet); no HTTPS until we host the site |
| 4. Presentation | Clear walkthrough, all members explain the code | Prepare |
| 5. Time | Everything shown within 10 minutes | Prepare |

The demo must also show live database persistence: save something, refresh, and it is still there.

## Rubric modules that do not match our topic

The rubric is written for an event management app. **Ask the lecturer before building anything new for this table.**

| Rubric asks for | Closest thing we have | Gap |
| --- | --- | --- |
| Dynamic event portal | Roadblock and announcement portal | None, if the lecturer accepts the mapping |
| Registration and QR e-pass check-in | Account registration and area subscription | No QR code or check-in |
| Committee task management | Admin report review and follow-up star | No assigning of tasks to staff |
| Exportable analytics | Admin dashboard, and report export to PDF | Dashboard numbers are partly fake and cannot be exported |
| Reviewers / Sponsors role | Part A lists state government and ministry as viewers of reports | No such login role |

## Things on screen that are not true yet

- Subscriber numbers on the dashboard come from `SUBSCRIBER_COUNTS` in the mock data.
- Email, WhatsApp and SMS switches do not send anything.
- Citizen reports stay in the browser tab, and their history shows the sample admin's name (FR-04, FR-05, FR-16).
- "Recent activity" on the dashboard is kept in the browser tab only, so it is empty after a refresh.
- Suggested routes are drawn curves, not real roads (FR-11).

Fixed during the login work (Dec 2026): the admin profile shows the real 2FA status from Supabase, "Forgot password" says it is coming soon instead of pretending to send an email, and the demo account buttons with the password `Demo@2026` are removed.

Make each one real, or remove it before the demo.