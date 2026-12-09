-- Day 1 adjustments, in three parts.
--
-- 1. `final_votes` on the standings: during the OPEN DECKS rounds a competitor
--    whose 72 hours have run is finished collecting votes, and their number is
--    a result rather than a live scoreboard — the site can say it out loud.
--    The column is populated only while `current_round <= 4`: the moment staff
--    advance the round past the open-decks weeks, every count disappears again
--    and the board goes back to ranks only, with nothing else to flip.
--    Competitors mid-window stay gated by tally_visibility exactly as before,
--    so a live count is never leaked by this change.
--
-- 2. `email_recipients`: one row per address per real send. This is what makes
--    "everyone we have NOT emailed yet" a group the composer can offer — the
--    campaign row alone can't answer that, because a group send only records
--    the audience name, and who was in the group changes daily.
--
-- 3. The campaigns table learns a third status, `template` — an email kept to
--    be reused, distinct from a draft (not yet sent) and a send (the record).

-- ---------------------------------------------------------------- standings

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
  coalesce(p.point_total, 0)::bigint as point_total,
  (coalesce(t.total_votes, 0) + coalesce(p.point_total, 0))::bigint as score,
  d.voting_opens_at,
  d.voting_closes_at,
  -- The result, once a competitor's own window has closed. Includes the door
  -- votes, because those were always presented to the public as votes.
  case
    when s.tally_visibility <> 'hidden'
     and s.current_round <= 4
     and d.voting_closes_at is not null
     and now() >= d.voting_closes_at
    then coalesce(t.total_votes, 0)
  end as final_votes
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

-- ---------------------------------------------------------------- recipients

create table if not exists public.email_recipients (
  id           uuid primary key default gen_random_uuid(),
  -- Kept even if the campaign row is later deleted: the fact that an address
  -- was mailed is what the "never emailed" group is computed from.
  campaign_id  uuid references public.email_campaigns(id) on delete set null,
  email        text not null,
  sent_at      timestamptz not null default now()
);

create index if not exists email_recipients_email_idx
  on public.email_recipients (lower(email));
create index if not exists email_recipients_campaign_idx
  on public.email_recipients (campaign_id);

-- Service-role only, like the campaigns themselves.
alter table public.email_recipients enable row level security;

-- ---------------------------------------------------------------- templates

alter table public.email_campaigns
  drop constraint if exists email_campaigns_status_check;
alter table public.email_campaigns
  add constraint email_campaigns_status_check
  check (status in ('draft', 'sent', 'template'));
