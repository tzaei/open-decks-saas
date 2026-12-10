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

## 4. How a request finds its venue in code

`createSupabaseAdminClient()` is the venue client. It works out its venue
inside its own fetch, at the moment it talks to the database, in this order:

1. `opts.venueId`, if the caller named one;
2. the venue a platform job set with `asVenue(id, fn)` (the hourly outbox
   goes through every live venue this way);
3. the venue at this request's address (the proxy's `x-od-venue` header).

No venue → it refuses to run. Calls to `/auth/v1` and `/storage/v1` use the
service key (see gaps below). `createPlatformClient()` is the service-role
client, for platform tables (`venues`, `cron_passes`) only.

Browsers read nothing directly (migration 0074): the public pages read on
the server as their venue and apply the "is it public?" rules themselves
(`src/lib/data.ts`).

Admins: `getAdminUser()` checks `venue_members` for this venue. Staff lists
(Settings, Staff activity, Inbox, billing seat count) show only this venue's
members (`withVenueRoles`). Inviting someone adds them to this venue only.

## 5. Order of work

1. Venue from the address (`venue-host.ts`, proxy header). **Done.**
2. `venues`, `venue_members`, `venue_server`, `current_venue()`
   (migration 0072), the venue pass. **Done.**
3. `venue_id` on every table, its policies and per-venue unique keys;
   singletons keyed by venue; views and functions obey it (0073). **Done.**
4. The site's database calls act as the venue; browsers read nothing
   directly (0074); admins and staff lists per venue; the hourly outbox
   goes through venues one at a time. **Done.**
5. Venue settings replace the hard-coded Tavern details: name, address and
   site address in emails and pages (**done**, `brand.ts`); the DJ
   agreement; the look (templates: Neon, Retro, Street).
   Time zone: **v1 is Mountain time only** (migration 0077 refuses any other
   zone). Denver time is built into the date rules in ~160 places in the
   code and 34 in the database; reading `venues.timezone` everywhere comes
   when a venue outside Mountain time signs up.
6. Per-venue email sender and reply-to.
7. Sign-up: **done** (`/start`). A venue owner gives the venue's name, their
   email and a password; that makes the venue (week-long trial), their
   account and their superadmin seat. Before the platform domain exists,
   `/switch-venue?to=<slug>` picks which venue a browser sees on a preview
   or localhost address (off once PLATFORM_DOMAIN is set).
   Still to do: plan limits, Stripe self-serve, ending the trial, the
   never-lock rule.
8. Door-staff login (`venue_members.role = 'door'`).

## 6. Known gaps (must close before a second real venue)

- **Photos** are stored with the service key in one bucket. Paths are random,
  but they should be under `<venue_id>/` and checked against the venue.
- **Billing lock** is off for every venue until step 7: `billing_locked()`
  now needs a venue and the proxy doesn't pass one yet. Off is the safe
  side (never locks a night by mistake).
- **Venue details in emails and pages**: emails write placeholders
  (`src/lib/brand.ts`) that the sender fills in for the sending venue, and
  it won't send one with a placeholder left in. Admin previews and the site
  footer show the venue's own details. Still Tavern: Denver time (step 5),
  the Warehouse logo and some site wording (FAQ, rules), which move to
  venue settings and templates.
- **Stripe webhook** works per venue at the venue's own address, as it did
  for Tavern. Self-serve billing (step 7) moves it to one platform webhook.
- **Comments and tests mention real people's email addresses** (copied from
  the Tavern code). To be swapped for made-up ones.

Every page is rendered per request (`dynamic = "force-dynamic"` on the
root layout): a page prerendered at build time has no venue, and if it had
one it would serve that venue's page to every venue.

Each step keeps the tests passing: `npm test`, and the database tests with
`supabase/test/run.sh` against a local Postgres.
