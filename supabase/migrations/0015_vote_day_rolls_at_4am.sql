-- A vote cast at the show is charged to the following day.
--
-- `votes.vote_date` defaults to this function, and the unique constraint
-- `votes_one_per_voter_per_day (voter_id, vote_date)` is what actually enforces
-- one vote per person per day. So this function -- not any application code --
-- is where the fairness of the format is decided.
--
-- The rule: one vote per person per day, midnight to midnight, EXCEPT that
-- votes cast during a show night (Wednesday, doors at 8pm through 4am) count
-- toward the next day.
--
-- Why: a show night straddles midnight. On a plain calendar day a competitor
-- drawn at 9pm had a room that could vote during the set and again ninety
-- minutes later when the date flipped, while a competitor drawn at 12:30am got
-- one vote per person from that same room. Two votes against one, decided by
-- nothing but the order names came out of the hat. Charging the whole show
-- window forward means voting at the show spends tomorrow's vote: tap during
-- Wednesday's set and the next vote is Friday at midnight, whether the set ran
-- at 9pm or 1am.
--
-- Existing rows are untouched: this changes only how new votes are stamped.
--
-- Must stay in lockstep with `voteDay()` in src/lib/dates.ts. Note that
-- `denverToday()` in that file is a different thing -- the plain calendar date,
-- used by admin screens so the door list keeps saying the real day while the
-- show is running.
create or replace function public.denver_today()
returns date
language sql
stable
as $$
  with moment as (
    select (now() at time zone 'America/Denver') as local
  ),
  parts as (
    select
      local,
      extract(hour from local)::int as hr,
      -- The night this instant belongs to: 1am Thursday is still Wednesday.
      (local - interval '4 hours')::date as night
    from moment
  )
  select case
    when (hr >= 20 or hr < 4) and extract(dow from night) = 3
      then night + 1
    else local::date
  end
  from parts;
$$;
