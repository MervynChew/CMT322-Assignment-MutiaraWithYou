This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Admin accounts and two-step sign-in (2FA)

Admins sign in with their password **and** a 6-digit code from an authenticator app
(Google Authenticator, Microsoft Authenticator, ...). Citizens use only a password.

**Make someone an admin.** New accounts are always citizens. A team member with access to the
Supabase dashboard runs this in the SQL editor (the role can't be changed from the app):

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'name@example.com');
```

The next time that person opens `/admin`, the app asks them to set up their authenticator app.
Do this straight away for every real admin: until it is done, anyone who knows the password could
set up their own app first.

**An admin lost their phone.** There is no "reset it yourself" button, because then a stolen
password would be enough to remove 2FA. Instead, a team member removes the old app in the SQL editor:

```sql
delete from auth.mfa_factors
where user_id = (select id from auth.users where email = 'name@example.com');
```

The admin signs in again and sets up their new phone. Any console page they still have open
asks for the new setup the next time it loads.
