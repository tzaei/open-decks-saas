-- The 72-hour window.
--
-- A competitor's voting opens when staff put them on the board for their night,
-- and closes at midnight Denver time three days later. Everyone gets the same
-- window whichever week they were drawn, which is the whole point: without it, a
-- week-1 competitor would be collecting votes for ten weeks while a week-4
-- competitor collected them for seven.
--
-- WHY IT CLOSES AT MIDNIGHT AND NOT 72 HOURS TO THE MINUTE
--
-- Sets do not start on time. If the window ran exactly 72 hours from the moment
-- staff hit the toggle, two competitors on the same night would get different
-- deadlines because one was switched on while the other was still setting up,
-- and every one of those differences is an argument. Closing at the end of the
-- third day gives everyone on a night the identical deadline, and it is a
-- deadline you can say out loud: "midnight Saturday".
--
-- Denver time, not UTC. Midnight here means midnight in the room.

alter table public.djs
  add column if not exists voting_opens_at  timestamptz,
  add column if not exists voting_closes_at timestamptz;

comment on column public.djs.voting_opens_at is
  'Set when the DJ is switched on for their night. Null means never opened.';
comment on column public.djs.voting_closes_at is
  'Midnight Denver, three days after the night. See the 0008 header.';

-- How many days a window runs. A column rather than a constant because the
-- organizers have reserved the right to change the format between rounds, and
-- "72 hours" is a rule that will be re-argued.
alter table public.settings
  add column if not exists voting_window_days integer not null default 3;

/**
 * When voting closes for a night that opened at `opened`.
 *
 * Takes the Denver calendar date of the opening moment, adds the window, and
 * returns the following midnight — so a Wednesday night set closes at midnight
 * at the end of Saturday.
 */
create or replace function public.voting_close_for(opened timestamptz)
returns timestamptz
language sql
stable
as $$
  select (
    ((opened at time zone 'America/Denver')::date
      + ((select voting_window_days from public.settings) + 1))::timestamp
  ) at time zone 'America/Denver';
$$;

/**
 * Opens a competitor's window. Idempotent: called twice, the deadline does not
 * move, because a staff member toggling someone off and on again to fix a typo
 * must not hand them another three days.
 */
create or replace function public.open_voting_for(dj uuid, at_time timestamptz default now())
returns void
language sql
security definer
set search_path = public
as $$
  update public.djs
     set voting_opens_at  = at_time,
         voting_closes_at = public.voting_close_for(at_time)
   where id = dj
     and voting_opens_at is null;
$$;

revoke all on function public.open_voting_for(uuid, timestamptz) from anon;

/** Is this competitor inside their window right now? */
create or replace function public.dj_voting_open(dj uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select d.voting_opens_at is not null
        and now() >= d.voting_opens_at
        and now() <  d.voting_closes_at
       from public.djs d
      where d.id = dj),
    false)
    -- The global switch still wins. A closed competition closes every window.
    and coalesce((select voting_open from public.settings), false);
$$;

-- Enforced in the database, not only in the action that writes the vote. The
-- window is the fairness guarantee the agreement makes, so it should not be
-- possible to vote outside it by any route.
--
-- A trigger, not a CHECK constraint: a CHECK is only allowed to depend on the
-- row it is checking, and this depends on two other tables. Postgres will let
-- you put a function call in a CHECK, but it is re-evaluated on every future
-- table rewrite, which would retroactively invalidate old votes the moment a
-- window closed.

create or replace function public.enforce_voting_window()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.dj_voting_open(new.dj_id) then
    raise exception 'Voting for this DJ is not open.'
      using errcode = 'check_violation',
            hint = 'Their 72-hour window has not opened yet, or has closed.';
  end if;
  return new;
end;
$$;

create trigger votes_within_window
  before insert on public.votes
  for each row execute function public.enforce_voting_window();
