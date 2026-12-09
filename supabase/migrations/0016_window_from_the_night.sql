-- A competitor's 72 hours run from the night they played, not the calendar
-- date they were drawn on.
--
-- Opening night showed the bug: ten competitors drawn between 8:36pm and
-- 10:58pm all closed at midnight on Sunday Aug 9, and the eleventh — drawn at
-- 12:40am, forty minutes later than the last of them — closed at midnight on
-- Monday Aug 10. A 95-hour window against everyone else's 73, decided by
-- nothing but the clock passing midnight while the hat was still being drawn
-- from.
--
-- The cause is `(opened at time zone 'America/Denver')::date` — the calendar
-- date. A show night runs 8pm to 2am, so it straddles midnight and half of it
-- falls on the following date. Subtracting four hours first gives the date the
-- *night* belongs to, which is the same for everyone who played that night
-- however late their name came out.
--
-- The same 4am boundary the door check-in and the voting day already use.
-- Matches `denverNightOf()` in src/lib/dates.ts.
--
-- Existing rows are not touched by this — it changes what future draws
-- compute. Any window already stored wrong has to be corrected separately.
create or replace function public.voting_close_for(opened timestamptz)
returns timestamptz
language sql
stable
as $$
  select (
    (((opened at time zone 'America/Denver') - interval '4 hours')::date
      + ((select voting_window_days from public.settings) + 1))::timestamp
  ) at time zone 'America/Denver';
$$;
