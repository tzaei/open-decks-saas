-- Knockout nights: DJ check-in on the day.
--
-- Who has turned up for tonight's battles, ticked at the door (staff, or a
-- door iPad or phone). One row per DJ per night: arriving is about a night,
-- so it stays put if the DJ's battle is later swapped or moved. No row means
-- not in yet.
--
-- Only the app's server (service role) reads or writes this table.

create table if not exists public.challenger_arrivals (
  season integer not null,
  event_id uuid not null references public.events (id) on delete cascade,
  dj_id uuid not null references public.djs (id) on delete cascade,
  arrived_at timestamptz not null default now(),
  checked_in_by text,
  primary key (event_id, dj_id)
);

alter table public.challenger_arrivals enable row level security;
revoke all on table public.challenger_arrivals from public, anon, authenticated;
grant all on table public.challenger_arrivals to service_role;
