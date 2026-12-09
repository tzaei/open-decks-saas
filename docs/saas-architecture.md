# Many venues, one site

How Open Decks serves many venues from one copy of the code and one
database, with each venue seeing only its own DJs, votes and emails.

Read `docs/saas-readiness.md` first: it is the list of lessons from running
Season 2 at The Warehouse, and its rules still apply to every change here
(fix the rule, not the instance; pin it with a test; prefer reversible;
ask "what would another venue want to set?").

## 1. Which venue is this request for?

The web address decides.

| Address | Venue |
| --- | --- |
| `<slug>.<PLATFORM_DOMAIN>` | the venue with that slug |
| a custom domain (Pro) | the venue whose `custom_domain` matches |
| `localhost`, preview deploys | `DEV_VENUE` from the environment |
| the bare platform domain | no venue: the sales site |

`src/lib/venue-host.ts` turns a host name into one of those answers. It is
pure (no database), so it is fully tested. `src/proxy.ts` runs it on every
request and passes the answer on in the `x-od-venue` request header; it
strips any `x-od-venue` the browser sent, so the header can be trusted
downstream. Server code reads it with `currentVenueSlug()`.

The platform domain isn't bought yet (decided Dec 9: build first). Until
then `PLATFORM_DOMAIN` is unset and every request uses `DEV_VENUE`.

## 2. Keeping venues apart in the database

Every venue's rows live in the same tables, each row tagged with
`venue_id`. The database itself refuses to show or change another venue's
rows. This doesn't rely on every one of the ~600 queries remembering a
filter.

How:

- A database role, `venue_server`, that row-level security applies to (the
  service role skips it).
- Policies on every table: `venue_id = public.current_venue()`.
- `current_venue()` reads the `venue_id` claim from the request's token.
- `venue_id` columns default to `current_venue()`, so existing inserts
  don't need changing.
- The server mints a short-lived token (a "venue pass") with
  `role: venue_server` and `venue_id`, signed with the project's JWT
  secret (`SUPABASE_JWT_SECRET`). `createVenueClient()` uses it in place of
  the service-role key. It works like the old admin client but can only
  ever see one venue.
- The service-role client stays for platform-level jobs that span venues
  (the outbox cron, Stripe webhook routing, sign-up of a new venue), and
  each of those names the venue it acts on.

Database functions marked `security definer` skip row-level security, so
each one (about 54 functions) is checked and given a venue filter.

## 3. People

`auth.users` is shared by the whole platform. Who is an admin of which
venue lives in `venue_members (venue_id, user_id, role)`, replacing the
single-venue `app_metadata.role`. The Open Decks team keeps
`app_metadata.platform = 'owner'`, with a support login to every venue.

DJs and voters stay per venue for v1 (the same person signing up at two
venues is two rows). One DJ account across venues is on the list for after
v1, which is why `djs` doesn't reference `auth.users`.

## 4. Order of work

1. Venue from the address (`venue-host.ts`, proxy header). **Done.**
2. `venues`, `venue_members`, `venue_server`, `current_venue()`
   (migration 0072), the venue pass and `createVenueClient()`. **Done.**
3. `venue_id` on every table, its policies and per-venue unique keys;
   singletons (`settings`, `membership`) keyed by venue (migration 0073).
4. Swap `createSupabaseAdminClient()` for `createVenueClient()` where a
   request belongs to one venue; audit the security-definer functions.
5. Venue settings replace the hard-coded Tavern details: name, address,
   time zone, site address, look (templates: Neon, Retro, Street).
6. Per-venue email sender and reply-to.
7. Plan limits, Stripe self-serve, the week-long trial.

Each step keeps the tests passing.
