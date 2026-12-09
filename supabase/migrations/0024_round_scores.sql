-- Judge and crowd scores for the challenger and knockout rounds.
--
-- From the challenger nights on there is no online voting: a competitor's
-- number for the night comes from three judges and from how many people they
-- bring through the door. Those are entered by staff on the night, so they
-- need somewhere to live that is not the vote tally — the tally is a public
-- count of individual votes with its own trigger, and overloading it would
-- make two different things share one number.
--
-- One row per competitor per night. A DJ plays at most one round on a given
-- night, so (event_id, dj_id) is the natural key and the unique constraint
-- stops a second entry quietly doubling somebody's score.

create table if not exists round_scores (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events(id) on delete cascade,
  dj_id        uuid not null references djs(id) on delete cascade,

  -- Three judges, scored independently. Held apart rather than summed so a
  -- single mis-keyed number can be corrected without re-entering the night,
  -- and so a judge who did not score can be told apart from one who scored 0.
  judge_1      integer check (judge_1 >= 0),
  judge_2      integer check (judge_2 >= 0),
  judge_3      integer check (judge_3 >= 0),

  -- Heads through the door who gave this competitor's name.
  crowd        integer check (crowd >= 0),

  -- Staff notes: a disputed count, a late arrival, anything a number cannot
  -- carry on its own.
  notes        text,

  -- Nothing is public until somebody says so. Scores are entered while the
  -- night is still running and a half-filled board on a public page is worse
  -- than no board at all.
  published_at timestamptz,

  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text,

  unique (event_id, dj_id)
);

create index if not exists round_scores_event_idx on round_scores (event_id);
create index if not exists round_scores_dj_idx on round_scores (dj_id);

-- The public view: published rows only, with the totals already worked out so
-- the site and the admin panel cannot disagree about the arithmetic.
create or replace view public_round_scores as
select
  rs.event_id,
  rs.dj_id,
  e.label            as event_label,
  e.starts_at        as event_starts_at,
  rs.judge_1,
  rs.judge_2,
  rs.judge_3,
  coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
                     as judges_total,
  rs.crowd,
  coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
    + coalesce(rs.crowd, 0) as total,
  rs.published_at
from round_scores rs
join events e on e.id = rs.event_id
where rs.published_at is not null;

alter table round_scores enable row level security;

-- Readable by anyone through the view; the table itself stays behind the
-- service role, which is what the admin panel uses.
drop policy if exists "round scores are staff only" on round_scores;
create policy "round scores are staff only"
  on round_scores for all
  using (false)
  with check (false);

grant select on public_round_scores to anon, authenticated;
