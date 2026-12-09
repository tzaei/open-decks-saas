# Connecting Supabase

Everything on this side is ready. What's left needs you signed in to Supabase —
Claude can't create an account or a project on your behalf.

## 1. Create the project (~2 min)

Go to [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**.

- **Name:** `open-decks`
- **Region:** pick the US one closest to Denver (`us-west-1` or `us-east-1`)
- **Database password:** let it generate one and save it — you need it in step 3,
  and it can't be retrieved later, only reset.

Free tier is fine to start. Nothing here needs a paid plan.

## 2. Run one command

```bash
npm run setup
```

It asks three questions and does everything else — writes the config, creates
the tables, loads the data, and checks its own work.

All three answers are on the **Connect** panel (green button, top of the
dashboard):

1. **Database connection string** — starts with `postgresql://`; replace
   `[YOUR-PASSWORD]` with your database password
2. **Publishable key** — `sb_publishable_…`, under Settings → API Keys
3. **Secret key** — `sb_secret_…`, same page, click the eye to reveal

You are never asked for the Project URL: it is only ever
`https://<project-ref>.supabase.co`, and the ref is already inside the
connection string, so the script works it out and shows you what it derived.

Paste the wrong thing and it says so and asks again — a malformed connection
string or the publishable key in the secret slot are both caught before
anything is written.

Your database password stays in your terminal. Don't paste it into chat.

## 4. Make yourself an admin

Sign in once at `/admin/sign-in` with your email to create the user, then grant
the role. Both the admin panel and the database policies check for it, so
nothing opens up until this runs:

```bash
curl -X PUT "https://YOUR-PROJECT.supabase.co/auth/v1/admin/users/USER_ID" \
  -H "apikey: SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"app_metadata":{"role":"admin"}}'
```

Your `USER_ID` is in **Authentication → Users** in the dashboard.

## 5. Restart and check

```bash
npm run dev
```

The site switches off the fixtures automatically the moment
`NEXT_PUBLIC_SUPABASE_URL` is set. To confirm it's really talking to the
database, change a DJ's name in `/admin/djs` and reload the front page.

Without a `RESEND_API_KEY`, verification codes print to the terminal instead of
being emailed — enough to test the whole voting flow before setting up mail.

## Deploying

Vercel needs the same variables, with `NEXT_PUBLIC_SITE_URL` set to the real
domain so verification emails link to the right place.
