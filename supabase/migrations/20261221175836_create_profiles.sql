-- Profiles: one row for each Supabase Auth account. It holds the name, the phone and the role.
-- Email and password stay inside Supabase Auth (auth.users); we never copy them here.
--
-- Roles: 'public' (registered citizen) or 'admin' (MRT Corp team). A guest has no row.
-- Every new account starts as 'public'. Users cannot change their role. Only the database
-- owner can, in the Supabase SQL editor (see supabase/README.md).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 100),
  phone text check (char_length(phone) <= 20),
  role text not null default 'public' check (role in ('public', 'admin')),
  created_at timestamptz not null default now()
);

comment on table public.profiles is 'One row per account: name, phone and role. Users cannot change their role.';
comment on column public.profiles.role is '''public'' = citizen, ''admin'' = MRT Corp team. Only the database owner can change it.';

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.profiles enable row level security;

-- Table rights, checked before the row rules.
-- Guests (anon) get nothing. Signed-in users may read, and may change only these two columns.
-- Nobody gets insert or delete: the trigger below adds rows, and deleting an account removes its row.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name, phone) on table public.profiles to authenticated;

-- Row rules: a signed-in user may only see and edit their own row.
-- "(select auth.uid())" is wrapped in select so Postgres works it out once per query, not once per row.
create policy "Users can read their own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- A schema the website's API cannot reach, for helper functions.
create schema private;

-- Runs inside the database each time Supabase Auth creates an account.
-- security definer: runs with the owner's rights, because a new user has no right to insert profiles.
-- set search_path = '': every name below is written in full, so nobody can slip in a look-alike table.
-- The role is never read from the sign-up data, so nobody can sign up as admin.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    left(coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'New user'
    ), 100),
    left(nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), 20)
  );
  return new;
end;
$$;

-- Nobody may call the function directly; it only runs from the trigger.
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
