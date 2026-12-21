# MutiaraWithYou: Penang LRT construction and roadblock tracker

CMT322 group project (4 students). The frontend is finished. We are now building the backend for a live demo that is marked.
What to build, what is still fake, and what earns marks: read `docs/requirements.md` before planning any feature.

@AGENTS.md

## How to talk to us (important)
We are students. We want to learn, and every member must be able to explain this code to the lecturer.

- Use very simple English: short sentences, common words. Explain a technical word the first time you use it.
- **Before coding**, say in a few lines: what you will do, why it is needed, and which files will change. Wait for our OK.
- **After coding**, always finish with these five parts:
  1. **What I did**: one or two sentences.
  2. **How it works**: follow one real user action step by step, for example "Aisyah presses Submit, then...".
  3. **Files**: each changed file and its job, in one line each.
  4. **Try it yourself**: exact steps to see it working, and what we should see.
  5. **Lecturer may ask**: one likely question with a short answer.
- Work on one small feature at a time. Stop after each one so we can test it and ask questions.
- If there are two good ways, compare them simply and recommend one. If we choose something risky, say so.
- If you are not sure, or something was not tested, say so clearly.

## Tech stack
- Next.js 16.4 (App Router, Turbopack, `cacheComponents: true`), React 19, TypeScript strict
- Tailwind CSS v4, shadcn/ui, Lucide icons, Zustand, React Hook Form + Zod
- Leaflet + React Leaflet with OpenStreetMap tiles
- Bun manages packages and runs scripts. Node.js runs Next.js. **Use Node 22 or newer** (supabase-js needs it).
- Backend: Supabase (PostgreSQL + PostGIS, Auth, Storage), using `@supabase/supabase-js` and `@supabase/ssr`
- Map services, planned on our own Ubuntu server behind Nginx: Nominatim (address search) and Valhalla (routes)
- Hosting: Vercel

## Commands
- `bun run dev`: start the app at http://localhost:3000
- `bun run lint`: check code style
- `bunx next typegen && bunx tsc --noEmit`: check types (typegen must run first on a fresh copy)
- `bun test`: run tests. Put them in `tests/`. Add `@types/bun` as a dev dependency with the first test.
- `bun run build`: check that the production build works
- Use `bun add` / `bunx`. Do not use npm or yarn, and do not create another lockfile.

## Folder map
- `src/app/`: pages and layouts. `/admin/*` is for administrators.
- `src/components/ui/`: shadcn/ui parts. `src/components/shared/`: parts used in many places.
- `src/components/modules/`: features, grouped as `auth/`, `dashboard/`, `map/`, `gov/` (admin), `user/`
- `src/store/useStore.ts`: Zustand store. Today it is the fake database.
- `src/lib/types.ts`: shared data shapes. `src/lib/mock-data.ts`: fake data.
- New backend code:
  - `src/lib/supabase/`: Supabase client for the server
  - `src/lib/data/`: functions that read data (server only)
  - `src/lib/actions/`: Server Actions that change data
  - `src/lib/validation/`: Zod rules
  - `src/proxy.ts`: runs before each page and refreshes the login session
  - `supabase/migrations/`: database changes as SQL files

## Moving from fake data to real data
- Move one feature at a time. The app must still run after each step.
- Keep the current look and behaviour. Do not redesign screens or change logic that is not part of the task.
- Real data lives in Supabase. Zustand keeps only screen state: map filters, and the admin's unposted drafts (`pendingChanges`, `pendingAnnouncements`).
- Keep the shapes in `src/lib/types.ts` where possible. Turn database rows into these shapes inside `src/lib/data/`.
- Keep announcements and roadblocks as two tables, like the current code.
- When a feature is moved, delete its mock data. Never show made-up numbers or statuses as if they were real.

## Next.js rules for this project
- Server Components by default. Add `'use client'` only for hooks, Leaflet or browser features.
- Load every Leaflet map with `next/dynamic` and `{ ssr: false }`.
- Use `src/proxy.ts`, not `middleware.ts`. Next.js 16 renamed it.
- `cookies()` must be read inside a `<Suspense>` boundary here. Before any login work, read `node_modules/next/dist/docs/01-app/02-guides/authentication-with-cache-components.md`.
- Never put one user's private data in a shared cache (`use cache`).

## Login, sessions and roles
- Roles: `guest` (not logged in), `public` (registered citizen), `admin` (MRT Corp team).
- All Supabase calls run on the server. Do not create a browser Supabase client. This lets login cookies be `HttpOnly`, `Secure` and `SameSite=Lax`. Set these in `cookieOptions`, because the package default is `httpOnly: false`. On `http://localhost`, turn `secure` off in development only.
- Never trust `getSession()` on the server. Use `getClaims()` for normal checks and `getUser()` before admin actions.
- Check the user and role inside **every** Server Action and data function. Hiding a button or checking only in `proxy.ts` is not security.
- Log out after 30 minutes without activity. Build this ourselves in `proxy.ts`, because Supabase's own timeout needs a paid plan.
- Logout must end the session in Supabase and clear the cookies. Going back to `/admin` must then fail.
- New accounts are always `public`. The role lives in a database table that users cannot edit. Never store the role in `user_metadata`.

## Database rules
- Change the database only through files in `supabase/migrations/`. Never edit an old migration that teammates already have.
- Turn on Row Level Security (RLS: database rules on who can see or change each row) for every table, in the same migration that creates it.
- For every table, test as guest, as citizen A, as citizen B and as admin. Prove that A cannot read or change B's data, and that a citizen cannot become admin.
- Use PostGIS for places and lines. It stores **longitude first, then latitude**. Leaflet uses latitude first. Convert only inside `src/lib/data/`.
- Store times as `timestamptz`. Show them in `Asia/Kuala_Lumpur` using `src/lib/time.ts`.

## Security rules
- Check every input on the server with Zod, even if the form already checked it.
- Use the Supabase client or SQL parameters. Never build SQL by joining text.
- Do not use `dangerouslySetInnerHTML` with user text.
- Change data only with Server Actions or POST requests, never GET. Route Handlers do not get the Server Action origin check, so check the origin there.
- Uploads: photos (JPG, PNG, WebP) and PDF only. Check type and size on the server. Keep report photos in a private bucket.
- Secrets go in `.env.local` only. A name starting with `NEXT_PUBLIC_` is visible to everyone. Keep `.env.example` with names only.
- **This GitHub repository is public.** Never commit keys, passwords, matric numbers or real personal data.
- User location is only for nearby alerts. Ask first, and do not save it.

## Map services
- Call Nominatim and the routing server from our server, not from the browser. Set a timeout and show a friendly message if they fail.
- Announcements must still load when the map service is down.
- `suggestRoutes()` in `src/lib/geo.ts` draws curves, not real roads. Replace it with real routing. Until then, do not call it real.

## Design
- Main colour: Mutiara Transit Blue `#1E40AF` (`blue-800`), with `blue-600` and `blue-50`.
- Reuse existing components. Every page must work on a phone.

## Superpowers: how to use it here
These rules win over the Superpowers skills.
- New feature: brainstorm, write a short plan, then build it **in this session** with `executing-plans`, one task at a time.
- Do not use subagents or git worktrees unless we ask. We want to follow each step.
- Use a normal git branch for each feature.
- Write the test first for logic, permissions and validation. Not needed for styling, text or config files.
- Small fix or a question: skip the long process and just answer or fix it.

## Before you say "done"
1. Run lint, the type check and `bun test`. Run the build for bigger changes. Show us the results.
2. Test the feature as each role that can reach it.
3. For login, database or upload work, ask us to run `/security-review`.
4. Update the status in `docs/requirements.md`.
5. Ask before you commit, push, deploy, delete data or change the live database.