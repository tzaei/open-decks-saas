-- v1: every venue runs on Mountain time (America/Denver).
--
-- Denver time is still built into the date rules in ~160 places in the code
-- and 34 in the database (the vote day, voting windows, send times). Until
-- those read the venue's own zone, a venue elsewhere would run on the wrong
-- clock without anyone noticing. Refusing any other zone keeps that from
-- happening silently. Lift this once the code reads venues.timezone.
alter table public.venues drop constraint if exists venues_mountain_time_for_v1;
alter table public.venues add constraint venues_mountain_time_for_v1
  check (timezone = 'America/Denver');
