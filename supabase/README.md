# Database (Supabase)

## Folders

- `migrations/`: every change to the database, as SQL files, in time order. The number at the start of each file name is the version Supabase recorded when the change was applied. Never edit a file that teammates already have: add a new migration instead.
- `tests/`: SQL tests for the database rules (Row Level Security). Each test file runs inside one transaction and rolls back, so it leaves nothing behind.

## Run a test

1. Open the Supabase dashboard, then **SQL Editor**.
2. Paste the whole test file, for example `tests/profiles_rls.sql`, and press **Run**.
3. No error means every test passed. An error that starts with `FAIL` names the rule that broke.

## Accounts and roles

Every new account gets a row in `public.profiles` with the role `public` (citizen). This happens automatically inside the database, and nobody can choose another role when they sign up. A user cannot change their own role either.

### Make someone an admin

Only someone with access to the Supabase dashboard can do this.

1. The person needs an account first. Until our sign-up page works: **Authentication**, then **Users**, then **Add user**, then **Create new user**. Enter their email and a strong password, and tick **Auto Confirm User**.
2. In the **SQL Editor**, run this with their real email:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = (select id from auth.users where email = 'their.email@example.com');
   ```

   It should say `1 row affected`. To undo it, run the same command with `'public'`.

Do this only in the dashboard. Never put a real email in a migration or anywhere in this repository, because the repository is public.
