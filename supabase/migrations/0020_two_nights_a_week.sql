-- A competition week becomes two nights.
--
-- Week one was one night with one clock: your 72 hours started when your name
-- came out of the hat, and `voting_close_for` computed the deadline from that
-- moment. With a Thursday night added to the same week that rule breaks in a
-- way that decides results: a Wednesday competitor would collect votes for a
-- full day before the Thursday field had played a note, and both would be
-- ranked on the same board.
--
-- So the week owns the clock. Both nights play, then voting opens for everyone
-- at once on Friday at 9am and closes Monday at 9am. A cohort is already
-- defined everywhere else by its shared `voting_closes_at`, so putting both
-- nights on one window is what makes them one contest - the boards, the
-- results emails, the week filters and the per-week audiences all follow
-- without further change.
--
-- NOT APPLIED. Review first; week one is finished and must not be touched by
-- this - every function here is written to leave existing windows alone.

-- The Wednesday that starts the week containing a given instant.
create or replace function public.week_of(at_time timestamptz)
returns date
language sql
immutable
as $$
  select (d - (((extract(dow from d)::int - 3) + 7) % 7))::date
  from (
    select (at_time at time zone 'America/Denver')::date as d
  ) s;
$$;

-- Friday 09:00 venue time for that week.
create or replace function public.week_voting_opens(at_time timestamptz)
returns timestamptz
language sql
immutable
as $$
  select ((public.week_of(at_time) + 2) + time '09:00')
         at time zone 'America/Denver';
$$;

-- Monday 09:00 venue time for that week. 72 hours later, venue time - which
-- across the November DST change is 73 absolute hours, and that is correct:
-- the promise made to competitors is a wall clock, not an interval.
create or replace function public.week_voting_closes(at_time timestamptz)
returns timestamptz
language sql
immutable
as $$
  select ((public.week_of(at_time) + 5) + time '09:00')
         at time zone 'America/Denver';
$$;

/**
 * Opens a competitor's window on their week's clock.
 *
 * Replaces the per-DJ 72 hours from `open_voting_for`. Still idempotent, and
 * still refuses to move a window that is already set, so a staff member
 * toggling somebody off and on cannot extend or shorten their week.
 *
 * `at_time` is the night they played, not the moment of the draw, so a name
 * added the following afternoon lands on the same week as the room did. That
 * is the bug DJ Hayze hit in week one, fixed at the source rather than by the
 * app patching the row afterwards.
 */
create or replace function public.open_week_voting_for(
  dj uuid,
  at_time timestamptz default now()
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.djs
     set voting_opens_at  = public.week_voting_opens(at_time),
         voting_closes_at = public.week_voting_closes(at_time)
   where id = dj
     and voting_opens_at is null;
$$;

revoke all on function public.open_week_voting_for(uuid, timestamptz) from anon;

-- The three Thursdays. Wednesdays for weeks 2-4 already exist.
--
-- `round_number` matches the Wednesday of the same week: a week is one round,
-- and the second night is not a new one.
insert into public.events (slug, kind, label, tagline, round_number, starts_at, doors_at, room, status)
values
  ('open-decks-week2-thu', 'lottery', 'Week 2 · Night 2',
   'Second night of the week. Same board, same window.',
   2, timestamptz '2026-08-13 20:00 America/Denver',
      timestamptz '2026-08-13 20:00 America/Denver', 'The Warehouse', 'scheduled'),
  ('open-decks-week3-thu', 'lottery', 'Week 3 · Night 2',
   'Second night of the week. Same board, same window.',
   3, timestamptz '2026-08-20 20:00 America/Denver',
      timestamptz '2026-08-20 20:00 America/Denver', 'The Warehouse', 'scheduled'),
  ('open-decks-week4-thu', 'lottery', 'Week 4 · Night 2',
   'Second night of the week. Same board, same window.',
   4, timestamptz '2026-08-27 20:00 America/Denver',
      timestamptz '2026-08-27 20:00 America/Denver', 'The Warehouse', 'scheduled')
on conflict (slug) do nothing;


-- ------------------------------------------------------------------ weeks
--
-- Staff control of a week, in one row.
--
-- Until now a week's clock was computed and a week's bonus was written into
-- the code: the $250 was `weekOneBonus`, which knew it was week one because it
-- was told so in TypeScript. That was fine for one week and is wrong as a
-- rule - a bonus is a decision the venue makes, some weeks will not have one,
-- and the amount is not a developer's to hold.
--
-- So a week becomes a row. The window and the bonus both live here, both
-- editable, and the draw reads from it rather than computing behind staff's
-- back. Defaults are still computed, so a week nobody touches behaves exactly
-- as the rule says.
create table if not exists public.competition_weeks (
  -- The Wednesday that starts the week, venue time. Same key the calendar and
  -- `week_of()` use, so nothing can disagree about which week a night is in.
  week_of date primary key,
  round_number int,
  label text,

  -- Editable clock. Defaults come from the Friday/Monday rule.
  voting_opens_at timestamptz not null,
  voting_closes_at timestamptz not null,

  -- Editable bonus. Off unless somebody turns it on.
  bonus_enabled boolean not null default false,
  bonus_amount_cents int not null default 0,
  bonus_label text,

  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.competition_weeks enable row level security;

-- The public needs to know when voting opens and whether there is a bonus.
-- It does not need the notes.
create or replace view public.public_weeks
with (security_invoker = false)
as
select week_of, round_number, label, voting_opens_at, voting_closes_at,
       bonus_enabled, bonus_amount_cents, bonus_label
from public.competition_weeks;

grant select on public.public_weeks to anon, authenticated;

/**
 * Opens a competitor's window from their week's row.
 *
 * Reads the week rather than computing, so an edit staff made in the admin
 * panel is what a competitor actually gets. Falls back to the computed rule
 * when no row exists, so a night added without one still behaves.
 *
 * Idempotent, like the function it replaces: a window already set does not
 * move, so toggling somebody off and on cannot hand them a different week.
 */
create or replace function public.open_week_voting_for(
  dj uuid,
  at_time timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.competition_weeks%rowtype;
  opens timestamptz;
  closes timestamptz;
begin
  select * into w from public.competition_weeks
   where week_of = public.week_of(at_time);

  if found then
    opens := w.voting_opens_at;
    closes := w.voting_closes_at;
  else
    opens := public.week_voting_opens(at_time);
    closes := public.week_voting_closes(at_time);
  end if;

  update public.djs
     set voting_opens_at = opens, voting_closes_at = closes
   where id = dj and voting_opens_at is null;
end;
$$;

revoke all on function public.open_week_voting_for(uuid, timestamptz) from anon;

/**
 * Pushes an edited week onto everyone competing in it.
 *
 * Changing a week's clock has to move the competitors, or the row says one
 * thing and the board does another. Matches on the window the cohort is
 * currently running, so it cannot reach into a different week.
 */
create or replace function public.apply_week_window(target date)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.competition_weeks%rowtype;
  touched int;
begin
  select * into w from public.competition_weeks where week_of = target;
  if not found then return 0; end if;

  update public.djs d
     set voting_opens_at = w.voting_opens_at,
         voting_closes_at = w.voting_closes_at
   where d.status = 'active'
     and d.voting_opens_at is not null
     and public.week_of(d.voting_opens_at) = target;

  get diagnostics touched = row_count;
  return touched;
end;
$$;

revoke all on function public.apply_week_window(date) from anon;

-- Weeks 2, 3 and 4, on the computed defaults, bonus off.
--
-- Week one is deliberately absent. It is finished, its window has run, its
-- results are published and its $250 was paid - giving it a row now could only
-- ever let something edit it.
insert into public.competition_weeks
  (week_of, round_number, label, voting_opens_at, voting_closes_at)
values
  (date '2026-08-12', 2, 'Week 2',
   public.week_voting_opens(timestamptz '2026-08-12 20:00 America/Denver'),
   public.week_voting_closes(timestamptz '2026-08-12 20:00 America/Denver')),
  (date '2026-08-19', 3, 'Week 3',
   public.week_voting_opens(timestamptz '2026-08-19 20:00 America/Denver'),
   public.week_voting_closes(timestamptz '2026-08-19 20:00 America/Denver')),
  (date '2026-08-26', 4, 'Week 4',
   public.week_voting_opens(timestamptz '2026-08-26 20:00 America/Denver'),
   public.week_voting_closes(timestamptz '2026-08-26 20:00 America/Denver'))
on conflict (week_of) do nothing;

-- The Wednesdays already on the calendar get the matching name.
--
-- "Night Two — Open Decks" made sense when a week was a night. Beside a
-- Thursday it reads as a duplicate, and neither label says which week it is.
-- Week one keeps its name: it is finished, it was one night, and "Night One"
-- is what everybody who was there calls it.
update public.events set label = 'Week 2 · Night 1'
 where kind = 'lottery' and round_number = 2
   and (public.week_of(starts_at) = date '2026-08-12')
   and extract(dow from (starts_at at time zone 'America/Denver')) = 3;

update public.events set label = 'Week 3 · Night 1'
 where kind = 'lottery' and round_number = 3
   and (public.week_of(starts_at) = date '2026-08-19')
   and extract(dow from (starts_at at time zone 'America/Denver')) = 3;

update public.events set label = 'Week 4 · Night 1'
 where kind = 'lottery' and round_number = 4
   and (public.week_of(starts_at) = date '2026-08-26')
   and extract(dow from (starts_at at time zone 'America/Denver')) = 3;
