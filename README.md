# OPEN DECKS at The Warehouse

The competition site: daily voting and DJ profiles for the Best DJ in Denver
competition — ten Wednesdays from August 5 2026, with the final showdown on
October 14.

Brand system, logo masters, and the design rationale live in `../brand/`.

## Running it

```bash
npm install
npm run dev
```

The site runs with no environment variables: `src/lib/data.ts` falls back to
`src/lib/fixtures.ts`, which mirrors `supabase/seed.sql`, so the whole front end
is browsable before the database exists. Voting shows a clear "not connected
yet" message in that mode rather than failing silently.

```bash
npm test        # voting rules, Denver day boundary, DST rollover
npm run lint
npm run build
```

## Connecting Supabase

1. Create the project, then run `supabase/migrations/0001_init.sql` followed by
   `supabase/seed.sql`.
2. Copy `.env.example` to `.env.local` and fill it in. The four voter secrets
   are each generated with `openssl rand -hex 32` — they are not
   interchangeable, and rotating `VOTER_EMAIL_KEY` makes existing encrypted
   emails unreadable.
3. Make yourself an admin. The panel and the database policies both check for
   `role: "admin"` in `app_metadata`, which only the service role can write:

   ```bash
   curl -X PUT "$SUPABASE_URL/auth/v1/admin/users/$USER_ID" \
     -H "apikey: $SERVICE_ROLE_KEY" \
     -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
     -H "Content-Type: application/json" \
     -d '{"app_metadata":{"role":"admin"}}'
   ```

## How the pieces fit

**Time.** The vote day rolls over at midnight America/Denver, both in the
database (`denver_today()`) and in the app (`src/lib/dates.ts`). Both are tested
against the November 1 DST change. Nothing uses UTC dates for competition days.

**Voting.** `src/lib/voting.ts` holds the decisions as pure functions, which is
where the rules are tested; the route handlers under `src/app/api/vote/` do the
I/O. A vote lands only after an emailed six-digit code is confirmed; after that
the voter carries a signed cookie and votes in one tap per day. The unique index
on `(voter_id, vote_date)` is the real enforcement — two taps in the same second
still produce exactly one vote.

**IP handling is a soft signal, never a hard block.** The Warehouse's own wifi
will produce dozens of legitimate votes from one address on show nights. The
only IP limit is a cap on *new email registrations* per address per day
(default 25, adjustable in settings); returning voters are never affected.
Addresses are stored as daily-salted hashes, so the same phone hashes
differently tomorrow and the store is useless as a long-term tracking log.

**Access control is two locks.** Table grants are revoked wholesale and handed
back one table at a time — Supabase's default blanket `SELECT` for `anon` would
otherwise expose the votes table — and RLS policies sit behind that. Public
reads go through `public_djs` (no private columns) and `standings` (aggregate
only, filtered by the visibility setting). The vote and voter tables have no
`anon` grant at all.

**The format is data, not code.** Night types live in `events` with an editable
`label` that the public site renders; the `kind` enum only drives behavior and
accent color. Renaming "Night One — Sign Up & Draw" to whatever it ends up being
called is an admin edit, not a deploy. Same for the ±10 spot challenge range and
the standings visibility mode.

**The hero.** One record turning behind the headline, in
`src/components/Platter.tsx`. Rotation is written to a CSS custom property
inside a rAF loop, so it never triggers a React render; it pauses when scrolled
out of view and never starts at all under `prefers-reduced-motion`. The background
records are flat single colours with real grooves, and the pair flanking the
hero deliberately ignore scroll — only the ones further down the page respond
to it.

## Measured

Lighthouse against `npm run build && npm start`, mobile preset:

| | score |
|---|---|
| Performance | 93 |
| Accessibility | 100 |
| Best practices | 100 |
| SEO | 100 |

Cumulative layout shift is 0 and total blocking time is 10ms. The largest
contentful paint is the OPEN DECKS wordmark at 3.2s under Lighthouse's
simulated slow-4G throttling; the display font is self-hosted and preloaded, so
that number is the throttle rather than a fetch waterfall.

## Still to do

- Point the header link at the real Tavern URL (currently a placeholder).
- Replace the generated placeholder portraits in `public/dj/` with real photos
  (they read "photo pending" by design until then).
- Re-run Lighthouse against the real deploy — the numbers above are local.
