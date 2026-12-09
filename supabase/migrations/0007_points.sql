-- Points: the door count, and the judges.
--
-- Two things now feed a competitor's standing that are not votes — guests who
-- give their name at the door, and judges' bonus points in the knockout rounds.
-- Both are recorded here, and neither is written into the vote tables.
--
-- WHY THEY ARE NOT VOTES
--
-- The site has promised, publicly and in the agreement, that final vote counts
-- will be published at the end. If a door count were stored as votes, that
-- published number would no longer be the number of people who voted, and the
-- transparency promise would quietly become false. So votes stay votes, points
-- stay points, and the ranking is the sum of the two. All three numbers can be
-- shown, which is a better answer than one number nobody can decompose.
--
-- WHY A LEDGER, NOT A TALLY COLUMN
--
-- A single `points` column on `djs` cannot answer "why does this DJ have 84
-- points?" — and that question will be asked, on a loud night, by someone who
-- counted their own friends coming through the door. Every award is a row with
-- who entered it, when, which night, and how many guests it represents. A
-- miscount is corrected by voiding the row, not by editing a total, so the
-- history of the correction survives.

create type public.point_kind as enum (
  'door',   -- guests who named this DJ at the door
  'judge',  -- a judge's award in a knockout round
  'bonus',  -- anything else the organizers announce
  'penalty' -- deductions, so the ledger can go both ways
);

create table public.dj_points (
  id           uuid primary key default gen_random_uuid(),
  dj_id        uuid not null references public.djs(id) on delete cascade,
  event_id     uuid references public.events(id) on delete set null,
  kind         public.point_kind not null,

  -- How many guests this row represents, for door rows. Kept alongside the
  -- points rather than derived from them: the rate per guest is set by the
  -- organizers and may change between rounds, so a row from week 2 must still
  -- say what it meant at the time.
  guests       integer check (guests is null or guests >= 0),
  points       integer not null,

  -- Why. Required for anything a competitor could dispute.
  note         text,

  -- Corrections void rather than delete, so a disputed count keeps its history.
  voided_at    timestamptz,
  voided_by    uuid references auth.users(id) on delete set null,
  void_reason  text,

  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index dj_points_dj_idx on public.dj_points (dj_id) where voided_at is null;
create index dj_points_event_idx on public.dj_points (event_id, created_at desc);

comment on table public.dj_points is
  'Door counts and judge awards. Never votes — see the 0007 header.';

alter table public.dj_points enable row level security;

create policy "staff read points"
  on public.dj_points for select using (public.is_admin());
create policy "staff add points"
  on public.dj_points for insert to authenticated with check (public.is_admin());
create policy "staff void points"
  on public.dj_points for update using (public.is_admin()) with check (public.is_admin());
create policy "superadmin deletes points"
  on public.dj_points for delete using (public.is_superadmin());

-- The rate per guest lives in settings, which is a single-row table of columns
-- rather than a key/value store — so it is a column, and changing it between
-- rounds is one update in one place.
alter table public.settings
  add column if not exists points_per_guest integer not null default 2;

-- ---------------------------------------------------------------- standings
--
-- Rebuilt so ranking follows the combined score while the two components stay
-- separately visible. Every column the old view exposed is kept exactly as it
-- was — the site selects them by name — and the new ones are added on the end,
-- so nothing that reads this view has to change.
--
-- `total_votes` still means votes, and only votes. That is the number the site
-- promised to publish, so it keeps its meaning; `point_total` and `score` sit
-- beside it rather than being folded into it.

create or replace view public.standings
with (security_invoker = false)
as
select
  d.id,
  d.slug,
  d.stage_name,
  d.city,
  d.genres,
  d.photo_url,
  d.ladder_rank,
  rank() over (
    order by
      (coalesce(t.total_votes, 0) + coalesce(p.point_total, 0)) desc,
      d.stage_name asc
  ) as vote_rank,
  case when s.tally_visibility = 'public' then coalesce(t.total_votes, 0) end as total_votes,
  case when s.tally_visibility = 'public' then coalesce(
         case when t.today_date = public.denver_today() then t.today_votes else 0 end, 0)
  end as today_votes,
  s.tally_visibility,
  -- New. Points are not hidden behind tally_visibility: the rank has always
  -- been public, and a door count is something the room can see happening.
  coalesce(p.point_total, 0)::bigint as point_total,
  (coalesce(t.total_votes, 0) + coalesce(p.point_total, 0))::bigint as score
from public.djs d
left join public.vote_tallies t on t.dj_id = d.id
left join (
  select dj_id, sum(points)::bigint as point_total
  from public.dj_points
  where voided_at is null
  group by dj_id
) p on p.dj_id = d.id
cross join public.settings s
where d.status = 'active';

grant select on public.standings to anon, authenticated;
