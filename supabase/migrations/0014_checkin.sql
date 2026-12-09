-- Who is actually in the room tonight.
--
-- A timestamp, not a boolean, on purpose: "checked in" only means anything
-- for one night, and a timestamp ages out by itself — next Wednesday every
-- row is naturally unchecked without a reset job. Checking in changes
-- nothing else: not status, not audiences, not draws.

alter table public.signups
  add column if not exists checked_in_at timestamptz;

comment on column public.signups.checked_in_at is
  'When they last checked in at the door. Only same-day values count as present.';
