-- Let the public pages know a competitor has a venue photograph.
--
-- The press shots now lead everywhere a DJ appears — the grid, the standings,
-- their profile — but both public views only ever carried `photo_url`, so
-- every public page would have kept rendering phone snapshots. Two different
-- pictures of the same person on two pages of the same site reads as a bug,
-- and it would have been the worse of the two on the pages most people see.
--
-- A boolean, not the column. `djs.press_photo_url` holds a reference into a
-- *private* bucket, and both views are granted to anon — publishing the
-- storage path would be handing out the object key for the one file the venue
-- intends to sell. What a browser needs to know is only whether to ask
-- `/djs/<slug>/photo/press` for it, and that route does its own lookup and
-- composites the watermark on the way out.
--
-- Appended at the end of both selects rather than slotted next to
-- `photo_url`, where it belongs conceptually: `create or replace view` can
-- only add columns to the end of an existing view, and renaming one by
-- inserting in the middle is an error rather than a reshuffle.
--
-- For the same reason the standings select below is copied from migration
-- 0012, not from 0010 where the view was last given new columns wholesale.
-- A first pass took 0010 as the base, silently dropped `final_votes`, and the
-- whole script rolled back — `create or replace` cannot remove a column
-- either. When rewriting a view, start from the newest definition of it.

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
  -- Carried through from migration 0012 unchanged. Every column this view
  -- already has has to be restated in the same order, so the definition this
  -- one is built on is the newest one, not the one that introduced the shape.
  case
    when s.tally_visibility <> 'hidden'
     and s.current_round <= 4
     and d.voting_closes_at is not null
     and now() >= d.voting_closes_at
    then coalesce(t.total_votes, 0)
  end as final_votes,
  (d.press_photo_url is not null) as has_press_photo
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

-- The same fact, for the grid and the profile pages.
create or replace view public.public_djs
with (security_invoker = true)
as
select
  d.id, d.slug, d.stage_name, d.city, d.bio_short, d.bio_long,
  d.genres, d.drawn_genre, d.photo_url, d.hero_image_url, d.socials,
  d.status, d.display_order, d.ladder_rank, d.entered_at,
  (d.press_photo_url is not null) as has_press_photo
from public.djs d
where d.status in ('active', 'eliminated');

grant select on public.public_djs to anon, authenticated;
