-- Voter reminders: one row per voter per Denver day.
--
-- A voter who ticks the box when voting ("Yes, email me: a reminder each day
-- voting is open, plus news and events from OPEN DECKS and The Warehouse")
-- gets one reminder each morning a draw night's voting is open (10 AM Denver,
-- or five minutes after the open on the first day), unless they have already
-- voted that day. The hourly outbox tick works out whether today's reminder is
-- due and writes a row here BEFORE it sends. The unique key is the guard: a
-- second tick, or two ticks at once, finds the row already there and sends
-- nothing, so nobody gets two in a day.
--
-- day:    the Denver calendar day the reminder is for (YYYY-MM-DD)
-- status:
--   sending  claimed, the email is going out now
--   sent     it went
--   skipped  deliberately not sent (they had already voted that day, or the
--            address on file couldn't be read), see detail
--   failed   the email provider refused it, see detail; not tried again that day
--
-- Rows go with the voter (on delete cascade). Read and written only by the
-- server (service role). RLS on, no policies.
--
-- Additive and safe to run again.

create table if not exists public.voter_reminder_log (
  voter_id uuid not null references public.voters (id) on delete cascade,
  day date not null,
  status text not null check (status in ('sending', 'sent', 'failed', 'skipped')),
  detail text,
  created_at timestamptz not null default now(),
  unique (voter_id, day)
);

create index if not exists voter_reminder_log_day_idx on public.voter_reminder_log (day, status);

alter table public.voter_reminder_log enable row level security;

comment on column public.voters.marketing_opt_in is
  'True only when the voter ticked (or tapped) the one consent box: "Yes, email me: a reminder each day voting is open, plus news and events from OPEN DECKS and The Warehouse. Unsubscribe anytime." Covers the daily voter reminder and OPEN DECKS / Warehouse marketing. Set to false by the unsubscribe link.';
