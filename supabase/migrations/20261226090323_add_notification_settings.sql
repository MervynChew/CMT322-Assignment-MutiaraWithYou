-- Each person's notification switches, saved with their profile.
-- Before this, the switches lived only in the browser and were lost on reload.
-- Nothing is sent yet: sending emails, WhatsApp and SMS is a later feature (FR-15).
--
-- Adding a column with a fixed default is quick in Postgres: existing rows get the default
-- without rewriting the table. The defaults are the same as a new account had before.
alter table public.profiles
  add column notify_email boolean not null default true,
  add column notify_whatsapp boolean not null default false,
  add column notify_sms boolean not null default false,
  add column smart_location boolean not null default false;

comment on column public.profiles.notify_email is 'Citizens: announcement emails. Admins: an email for each new citizen report.';
comment on column public.profiles.notify_whatsapp is 'Announcements on WhatsApp (needs a phone number).';
comment on column public.profiles.notify_sms is 'Announcements by SMS (needs a phone number).';
comment on column public.profiles.smart_location is 'Alerts for the areas the person follows. Only the on/off choice: a location is never saved.';

-- Signed-in users may change these four columns as well as their name and phone.
-- The existing row rules still allow only their own row. The role column stays read-only.
grant update (notify_email, notify_whatsapp, notify_sms, smart_location) on table public.profiles to authenticated;
