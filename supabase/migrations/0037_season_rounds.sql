-- Season rounds: the format, set up in the admin instead of in code.
--
-- Season 1 had one hand-written code path per night. From Season 2 a season
-- is an ordered list of rounds (draw nights, scored rounds, a final), each
-- carrying its own rules: how many judges, what each scores out of, whether a
-- crowd mark or online votes count, how many go through, how many saves the
-- judges may use. A night on the calendar points at its round.
--
-- Additive only. Nothing is seeded here: staff press "Start from the standard
-- format" in Admin -> Season setup, or build the rounds by hand.

create table if not exists public.season_rounds (
  id uuid primary key default gen_random_uuid(),
  season integer not null,
  position integer not null,
  name text not null,
  kind text not null check (kind in ('draw', 'scored', 'final')),
  -- Null on a draw round: nobody is scored.
  judges integer check (judges between 1 and 5),
  judge_max integer check (judge_max > 0),
  -- 0 = no crowd score.
  crowd_max integer not null default 0 check (crowd_max >= 0),
  -- 0 = online votes are not part of the score.
  vote_points_max integer not null default 0 check (vote_points_max >= 0),
  advance_mode text check (advance_mode in ('top_n', 'min_score')),
  advance_count integer check (advance_count > 0),
  min_score numeric check (min_score >= 0),
  -- Admin-only. Never shown publicly.
  saves_max integer not null default 3 check (saves_max >= 0),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists season_rounds_season_position_idx
  on public.season_rounds (season, position);

-- Service role only, like round_scores: the admin reads and writes through the
-- service key after its own check. No policy grants anon or signed-in users
-- anything.
alter table public.season_rounds enable row level security;

-- Nights belong to a season and (optionally) a round.
alter table public.events
  add column if not exists season integer,
  add column if not exists round_id uuid references public.season_rounds (id) on delete set null,
  -- Stamped when a night's results are published; null while private.
  add column if not exists results_published_at timestamptz;

create index if not exists events_round_id_idx on public.events (round_id);
create index if not exists events_season_idx on public.events (season);

-- A night's frozen vote count and what it was worth, and what a DJ's status
-- was before publishing knocked them out (so Unpublish restores it exactly).
alter table public.round_scores
  add column if not exists votes integer check (votes >= 0),
  add column if not exists vote_points numeric check (vote_points >= 0),
  add column if not exists prior_status text;
