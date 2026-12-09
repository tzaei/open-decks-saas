-- Night board: each night ranked on its own.
--
-- Season 2 is a run of nights. Each Wednesday's draw makes a group of DJs who
-- are voted on in that night's window (Friday noon to Monday noon after it)
-- and ranked against each other only; a round's line-up is the same, in its
-- own window. `standings` ranks the whole season at once, which stops meaning
-- anything the moment there is a second night.
--
-- 1. A faster count of a DJ's votes inside a window.
-- 2. public.night_board: one row per DJ per night, with their place in that
--    night by the votes cast for them inside its window.
-- 3. Backfill: Night 1 (Wed Nov 4 2026) on the calendar, and its draws
--    pointed at it.
--
-- Additive and safe to run again.

-- ------------------------------------------------------------ 1. index

-- night_board counts votes per DJ between two instants.
create index if not exists votes_dj_created_idx on public.votes (dj_id, created_at);

-- ------------------------------------------------------------ 2. the view

-- Who is on each night:
--   draw nights: the entries drawn that night (signups.drawn_event_id);
--   rounds and the final: their line-up (round_scores.event_id).
-- The window is the night's own (events.vote_opens_at/vote_closes_at), or the
-- DJ's while the night has none. Votes are those cast for the DJ inside it.
--
-- Same visibility as `standings` (0036): counts only while tallies are
-- public, or once the night's window has closed (unless tallies are hidden);
-- ranks hidden only when tallies are. Readable without signing in, so it runs
-- as its owner (security_invoker = false): signups and round_scores stay
-- private, and only who-is-on-which-night leaves.
create or replace view public.night_board with (security_invoker = false) as
with members as (
  select s.drawn_event_id as event_id, s.dj_id
    from public.signups s
   where s.drawn_event_id is not null
     and s.dj_id is not null
     and s.status = 'drawn'
  union
  select rs.event_id, rs.dj_id
    from public.round_scores rs
),
placed as (
  select
    e.id          as event_id,
    e.label       as event_label,
    e.kind        as event_kind,
    e.starts_at   as event_starts_at,
    e.season,
    coalesce(e.vote_opens_at, d.voting_opens_at)   as voting_opens_at,
    coalesce(e.vote_closes_at, d.voting_closes_at) as voting_closes_at,
    d.id          as dj_id,
    d.slug,
    d.stage_name,
    d.photo_url,
    d.genres,
    d.status
  from members m
  join public.events e on e.id = m.event_id
  join public.djs d on d.id = m.dj_id
  where e.season >= 2
    and e.status <> 'cancelled'
    and not coalesce(e.hidden, false)
    and d.season = e.season
    and d.status in ('active', 'eliminated')
),
counted as (
  select
    p.*,
    coalesce((
      select count(*)
        from public.votes v
       where v.dj_id = p.dj_id
         and v.created_at >= p.voting_opens_at
         and v.created_at <  p.voting_closes_at
    ), 0)::bigint as votes
  from placed p
)
select
  c.event_id,
  c.event_label,
  c.event_kind,
  c.event_starts_at,
  c.season,
  c.voting_opens_at,
  c.voting_closes_at,
  c.dj_id,
  c.slug,
  c.stage_name,
  c.photo_url,
  c.genres,
  c.status,
  case
    when s.tally_visibility = 'hidden'::tally_visibility then null::bigint
    else rank() over (partition by c.event_id order by c.votes desc)
  end as rank_in_night,
  case
    when s.tally_visibility = 'public'::tally_visibility then c.votes
    when s.tally_visibility <> 'hidden'::tally_visibility
         and c.voting_closes_at is not null
         and now() >= c.voting_closes_at then c.votes
    else null::bigint
  end as votes_in_night,
  s.tally_visibility
from counted c
cross join public.settings s;

grant select on public.night_board to anon, authenticated;

-- ------------------------------------------------------------ 3. backfill

-- Night 1 of Season 2 was drawn on Wed Nov 4 2026 before draws were tied to a
-- night on the calendar. Put that night on the calendar (unless a draw night
-- is already there that day) with the window its DJs were given, and point its
-- draws at it. Draw nights may share the season's draw round, so
-- events_round_guard (0038) lets this through as long as the season matches.
do $$
declare
  v_event uuid;
  v_round uuid;
  v_slug  text := '2026-11-04-draw-night';
  v_n     integer := 1;
begin
  select e.id into v_event
    from public.events e
    left join public.season_rounds sr on sr.id = e.round_id
   where e.season = 2
     and e.status <> 'cancelled'
     and (sr.kind = 'draw' or (e.round_id is null and e.kind = 'lottery'))
     and ((e.starts_at - interval '4 hours') at time zone 'America/Denver')::date = date '2026-11-04'
   order by e.starts_at
   limit 1;

  if v_event is null then
    select sr.id into v_round
      from public.season_rounds sr
     where sr.season = 2 and sr.kind = 'draw'
     order by sr.position
     limit 1;

    while exists (select 1 from public.events where slug = v_slug) loop
      v_n := v_n + 1;
      v_slug := '2026-11-04-draw-night-' || v_n;
    end loop;

    insert into public.events
      (slug, kind, label, starts_at, doors_at, season, round_id, hidden, vote_opens_at, vote_closes_at)
    values (
      v_slug,
      'lottery',
      'Night 1',
      timestamp '2026-11-04 21:00' at time zone 'America/Denver',
      timestamp '2026-11-04 20:00' at time zone 'America/Denver',
      2,
      v_round,
      false,
      timestamptz '2026-11-06 19:00:00+00',
      timestamptz '2026-11-09 19:00:00+00'
    )
    returning id into v_event;
  end if;

  -- A Night 1 already on the calendar without a window takes the one its DJs have.
  update public.events
     set vote_opens_at = timestamptz '2026-11-06 19:00:00+00',
         vote_closes_at = timestamptz '2026-11-09 19:00:00+00'
   where id = v_event
     and vote_opens_at is null
     and vote_closes_at is null;

  update public.signups s
     set drawn_event_id = v_event
   where s.season = 2
     and s.status = 'drawn'
     and s.drawn_event_id is null
     and s.drawn_at is not null
     and ((s.drawn_at - interval '4 hours') at time zone 'America/Denver')::date = date '2026-11-04';
end $$;
