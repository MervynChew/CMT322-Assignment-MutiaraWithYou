-- WhatsApp and SMS alerts need a phone number.
-- The app already checks this before saving (src/lib/validation/notifications.ts), and removing the
-- phone turns both off in the same save (src/lib/validation/profile.ts). This rule makes the database
-- itself refuse any save that would leave WhatsApp or SMS on without a phone number, even a save that
-- skips our server. A phone made only of spaces does not count.
alter table public.profiles
  add constraint profiles_phone_alerts_need_phone
  check ((not notify_whatsapp and not notify_sms) or btrim(coalesce(phone, '')) <> '');

comment on constraint profiles_phone_alerts_need_phone on public.profiles is
  'WhatsApp and SMS alerts can be on only when a phone number is saved.';
