-- A fourth standings mode: the result.
--
-- 'final' is what the board becomes once the competition is over — the winner,
-- the runners-up, and every final vote count on the record. It differs from
-- 'public' in meaning rather than in data: 'public' is a live scoreboard that
-- is still moving, 'final' is a published result that isn't.

alter type tally_visibility add value if not exists 'final';

-- The view compares the setting as text on purpose. A new enum label cannot be
-- referenced in the same transaction that adds it, and this file is meant to be
-- pasted into the SQL editor and run in one go.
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
  rank() over (order by coalesce(t.total_votes, 0) desc, d.stage_name asc) as vote_rank,
  case when s.tally_visibility::text in ('public', 'final')
       then coalesce(t.total_votes, 0) end as total_votes,
  case when s.tally_visibility::text in ('public', 'final') then coalesce(
         case when t.today_date = public.denver_today() then t.today_votes else 0 end, 0)
  end as today_votes,
  s.tally_visibility
from public.djs d
left join public.vote_tallies t on t.dj_id = d.id
cross join public.settings s
where d.status = 'active';

grant select on public.standings to anon, authenticated;
