-- DJs belong to a season.
--
-- Season 2 draws put DJs on the front page with a 72-hour voting window, the
-- way Season 1 did. Season 1's 67 competitors are still status 'active' (their
-- windows long closed), so without a season the new board would list them too
-- and rank Season 2 against them. Every existing DJ is Season 1.

alter table public.djs
  add column if not exists season integer not null default 1;

create index if not exists djs_season_status_idx on public.djs (season, status);

-- Ranks are per season. Same columns as before, `season` appended at the end
-- (create or replace view can only add columns at the end).
create or replace view public.standings with (security_invoker = false) as
 SELECT d.id,
    d.slug,
    d.stage_name,
    d.city,
    d.genres,
    d.photo_url,
    d.ladder_rank,
    rank() OVER (PARTITION BY d.season ORDER BY (COALESCE(t.total_votes, 0::bigint) + COALESCE(p.point_total, 0::bigint)) DESC, d.stage_name) AS vote_rank,
        CASE
            WHEN s.tally_visibility = 'public'::tally_visibility THEN COALESCE(t.total_votes, 0::bigint)
            ELSE NULL::bigint
        END AS total_votes,
        CASE
            WHEN s.tally_visibility = 'public'::tally_visibility THEN COALESCE(
            CASE
                WHEN t.today_date = denver_today() THEN t.today_votes
                ELSE 0::bigint
            END, 0::bigint)
            ELSE NULL::bigint
        END AS today_votes,
    s.tally_visibility,
    COALESCE(p.point_total, 0::bigint) AS point_total,
    COALESCE(t.total_votes, 0::bigint) + COALESCE(p.point_total, 0::bigint) AS score,
    d.voting_opens_at,
    d.voting_closes_at,
        CASE
            WHEN s.tally_visibility <> 'hidden'::tally_visibility AND s.current_round <= 4 AND d.voting_closes_at IS NOT NULL AND now() >= d.voting_closes_at THEN COALESCE(t.total_votes, 0::bigint)
            ELSE NULL::bigint
        END AS final_votes,
    d.press_photo_url IS NOT NULL AS has_press_photo,
    d.season
   FROM djs d
     LEFT JOIN vote_tallies t ON t.dj_id = d.id
     LEFT JOIN ( SELECT dj_points.dj_id,
            sum(dj_points.points) AS point_total
           FROM dj_points
          WHERE dj_points.voided_at IS NULL
          GROUP BY dj_points.dj_id) p ON p.dj_id = d.id
     CROSS JOIN settings s
  WHERE d.status = 'active'::dj_status;

create or replace view public.public_djs with (security_invoker = true) as
 SELECT id,
    slug,
    stage_name,
    city,
    bio_short,
    bio_long,
    genres,
    drawn_genre,
    photo_url,
    hero_image_url,
    socials,
    status,
    display_order,
    ladder_rank,
    entered_at,
    press_photo_url IS NOT NULL AS has_press_photo,
    season
   FROM djs d
  WHERE status = ANY (ARRAY['active'::dj_status, 'eliminated'::dj_status]);
