-- Automatic emails to drawn DJs: one row per email per DJ.
--
-- Every hour the outbox tick works out which voting-week emails are due
-- (voting is open, a daily reminder, the last few hours, voting's closed) and
-- writes a row here BEFORE it sends. The unique key is the guard: a second
-- tick, or two ticks at once, finds the row already there and sends nothing.
--
-- kind: drawn | voting_open | daily | final_hours | closed
-- seq:  0, except daily reminders, where it is the day number (1, 2, ...)
-- status:
--   sending  claimed, the email is going out now
--   sent     it went
--   skipped  deliberately not sent (switched off, skipped by an admin, a
--            later email replaced it, or the check ran too late), see detail
--   failed   the email provider refused it, see detail; tried at most twice
--
-- Read and written only by the server (service role). RLS on, no policies.

create table if not exists public.auto_emails (
  id uuid primary key default gen_random_uuid(),
  dj_id uuid not null references public.djs (id) on delete cascade,
  kind text not null,
  seq integer not null default 0,
  status text not null check (status in ('sending', 'sent', 'skipped', 'failed')),
  email text,
  detail text,
  attempts integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dj_id, kind, seq)
);

create index if not exists auto_emails_created_idx on public.auto_emails (created_at desc);

alter table public.auto_emails enable row level security;
