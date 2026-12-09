-- Publish each competitor's 72-hour deadline on the standings.
--
-- The window already exists on `djs` (migration 0008) but has only ever been
-- visible to staff in the admin panel. During the OPEN DECKS rounds it is the
-- most urgent thing on the site: a competitor's voting closes at a fixed
-- moment, and someone deciding whether to vote now or later needs to know
-- which. Putting a live countdown next to each name is only possible if the
-- deadline reaches the browser, so the view has to carry it.
--
-- Only `voting_closes_at` and `voting_opens_at` are added. They are deadlines,
-- not tallies, so they are deliberately outside `tally_visibility` — hiding the
-- count during a round is a scoreboard decision, but hiding when voting stops
-- would just make the site lie about its own rules.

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
  d.voting_closes_at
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
