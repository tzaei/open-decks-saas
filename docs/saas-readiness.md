# Season 2 as a SaaS test run

Season 2 of OPEN DECKS is the trial run for turning this site into a product
other venues could run themselves. Every problem we hit this season is a
problem a customer would hit, so each fix has to be a fix for every future
night, season and venue, not just tonight's.

## The rule for every fix

1. **Fix the rule, not the instance.** Work it out from the data (the
   calendar, the night's voting window, sign-up dates, settings), never from
   a fixed day, date, name or count. "Votes open Fri" was a hard-coded day;
   it now reads the night's own window.
2. **Pin it with a test**, so it can't quietly come back.
3. **Log it below**: what happened, the general lesson, and anything still
   specific to this venue.
4. **Prefer reversible over instant.** Anything a person can do by mistake
   (a draw, a status change) should not trigger something that can't be
   undone, like an email, until there has been time to fix the mistake.
5. **Ask "what would another venue want to set?"** With every change, note
   anything a different company would want to switch on, off or change, as
   a future setting under "Still specific to this venue". Don't change how it
   works for The Warehouse; just write it down so the setting is designed in
   when we get there.

## Fix log

| Date | What went wrong | The general fix |
| --- | --- | --- |
| Nov 16 | A DJ who played but couldn't compete properly (didn't know about voting, life fell apart) had no fair way back: only "Back in the hat", which removes votes and leaves a second draw to chance. | DJs → status menu → "Move to another night…": a guaranteed spot on a later Open Decks night still to vote, its line-up and voting window, old votes cleared, voting emails reset for the new night. Logged with a reason. |
| Nov 14 | MOTHRĀ's social posts dropped the Ā. The posts delete characters the fonts "can't draw", judged from a width list written for plain ASCII only, though every font draws Ā. | The width list is rebuilt from the font files (`scripts/font-metrics.py`), a letter one font lacks falls back to another poster font instead of vanishing, and names are joined into single accented letters first. The site's web fonts now load extended Latin too. Tests pin accented names (Ā, é, ø, ñ, ł, š…). |
| Nov 13 | iPhone photos (HEIC) were silently dropped at sign-up: the phone converted them to JPEG, but kept the smaller HEIC, which the server refuses. Nobody was told. | Photos in a format the site can't take always go as the converted JPEG. If the phone can't convert one, the form says so at once and clears it. If a photo still fails, the "You're in" screen tells them and points to the contact page. |
| Nov 13 | A draw the day after an Open Decks night would have quietly made a new "Night N" on that day, with its own voting week, apart from the real night. | On a day that isn't an Open Decks night, check-ins and draws go on this week's night (until its voting closes). Staff must confirm the night for each one, and the server checks it. A new night for today is only made when confirmed. |
| Nov 12 | Edited photos didn't show on the front page: it asked for "whichever photo leads", which the image optimiser caches for a week. | Pages look up each DJ's exact lead photo and use its own address, which changes with every edit, so changes show at once (and can still be cached for good). |
| Nov 12 | Rotating was a pair of clunky buttons, and there was no way to frame a DJ (every photo was cut to the middle of a 4:5 box). | One Edit photo screen: turn, zoom and drag the DJ into the 4:5 frame the site shows. The untouched upload is always kept and edits render from it, so re-editing never loses quality. Uploads are stored upright (the camera's orientation note applied on the way in). |
| Nov 11 | Night button said "Votes open Fri" before voting opened, with the day hard-coded. | Says "Voting opens <day>", from the night's own window. Flips to "Voting live" by itself when the window opens (state is worked out on every page load). |
| Nov 11 | "You've been drawn" went out the moment a name was drawn, so a mistaken draw couldn't be taken back. | Sent at 8 AM the morning after the night, only to DJs still drawn. Once per DJ, logged, respects the switches. |
| Nov 11 | Front page kept "Night 1 results / Voting's closed" after Night 2's first draw. | The board leads with any night that has DJs but hasn't opened voting yet, and says when voting opens. |
| Nov 10 | "Still in the hat" went to people who had only just signed up. | New since the previous Open Decks night get "You're in the hat" instead. Worked out per night from sign-up time. |
| Nov 10 | Admin to-dos could point at work before it was possible. | To-dos are built from the database on every page, each with the one page that does it. |

## Still specific to this venue

Each of these would have to become a per-venue setting before anyone else
could use the site. Counts are source files (tests not counted) as of Nov 11.

- **Time zone**: `America/Denver` in about 65 files.
- **Site address**: `opendecks.taverndenver.com` in about 36 files.
- **Venue name and address**: "The Warehouse" / 2301 Blake St in about 58 files.
- **Season wording**: "Season 2" written into about 81 files; the season number is one constant (`CURRENT_SEASON`).
- **Gear**: the AlphaTheta XDJ-AZ is in the FAQ copy (editable) but also written into the "You're in the hat" email. It should read from the FAQ copy.
- **Timing rules**: voting opens the Friday after a draw night at noon for 72 hours; morning emails at 10 AM; "You've been drawn" at 8 AM; hourly check at :05. All fixed in code, not settings.
- **Languages**: the poster and site fonts cover Latin with accents (Western and Central European, Vietnamese on the site). A venue whose DJs use another script (Cyrillic, Greek, Arabic, Japanese…) needs fonts that cover it, then `scripts/font-metrics.py`.
- **Branding**: the neon Season 2 look, logo and email header are built in.
- **Photo watermark** (future Settings → Photos), all built in for The Warehouse today:
  - Upload their own logo to use as the watermark (today: the Warehouse logo in `src/assets/watermark-logo.png`).
  - Opt in or out of watermarking at all.
  - Opt in or out of the full logo in the bottom-right corner (today: always on).
  - The caption line on photos ("<DJ> · OPEN DECKS", and "OPEN DECKS AT THE WAREHOUSE" on the admin preview).
  - Whether the photo editor shows the clean upload or the marked one.

## Bigger gaps for a product

- **One venue per install.** One database, no venue or organisation ID on any table.
- **Email sending** runs through one Resend account and one sender address.
- **Admins and sign-in** belong to the one venue.
- **No billing, sign-up for venues, or setup wizard.**

## Pricing (agreed Nov 12)

All prices live in `src/lib/plans.ts`; each venue's deal in the `membership`
table (migration 0045). Shown in Admin → Website & settings → Membership &
billing. No payments through the site yet: add Stripe when the first paying
venue signs up.

| Plan | Price | Notes |
| --- | --- | --- |
| Starter | $49/mo | 2,000 emails/mo, 1 admin, "Powered by Open Decks" |
| Pro | $149/mo | Everything; 10,000 emails/mo, 5 admins |
| Season Pass | $349/season | Pro for up to 14 weeks; 22% less than 3 months of Pro; free off-season mode between seasons |
| Annual Pro | $990/yr | Less than 3 Season Passes; includes Quick Start, or $299 off a bigger onboarding |
| Multi-venue | Quoted | Groups and promoters |

| Onboarding (one-time) | Price | What it is |
| --- | --- | --- |
| Quick Start | $299 | The template as it is, set up: logo, colors, watermark, first calendar, walkthrough |
| Branded | $1,250 | The template made theirs: color scheme, fonts, emails, post templates, wording, domain, two rounds of changes |
| Custom Build | from $3,500 | Built for their venue: design, season format, custom features, past seasons, launch support |

The Warehouse is the founding venue: Pro free through Season 2, then 50% off
for as long as they stay ($174.50/season, $495/yr or $74.50/mo), with their
Custom Build included.

Still to build for a real SaaS: off-season mode itself, plan limits actually
enforced (emails, admins), Stripe checkout and invoices, and a way for the
platform owner (not the venue) to change a venue's plan.


## Payments (Stripe, Nov 20)

- Pay links name their provider (`payProvider` in `src/lib/billing-lock-date.ts`): Stripe, Square or Cash App links all work, and the Pay buttons, invoice and receipt say which.
- **Stripe marks payments paid by itself.** Stripe calls `/api/billing/stripe` (`src/lib/stripe-webhook.ts`). The call only counts when it's signed with the venue's signing secret, which is pasted in Admin → Billing (team only) and stored sealed (`sealSecret`). It also has to be a completed USD payment of at least the amount due. Test-mode events only show that the connection works.
- Renewals: `invoice.paid` on a subscription records `billing.paid_through`.
- For the SaaS:
  - Each venue's payment link or subscription carries its venue in `client_reference_id` or `metadata.venue` (slug, e.g. `the-warehouse`). A payment naming another venue is ignored.
  - When there's more than one venue, move the secret and paid state from site_copy onto each venue's membership row.
  - Use the venue in the URL (`/api/billing/stripe/<venue>`), or one platform webhook that routes by `metadata.venue`.
  - Let renewals extend the lock date from `paid_through` instead of the one-off `billing.lock = paid`.
