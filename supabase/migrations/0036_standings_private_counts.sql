-- Standings: counts stay private unless tallies are public.
--
-- The view is readable without signing in, and `score` and `point_total` were
-- returned unmasked, so with rank-only tallies anyone could read live vote
-- counts straight from the API. They now follow `total_votes`: shown only
-- when tally_visibility is 'public'.
--
-- Ties share a rank. The old tiebreak on stage name ranked a board of DJs on
-- zero votes alphabetically, #1 to #N, the moment voting opened.

create or replace view public.standings with (security_invoker = false) as
 SELECT d.id,
    d.slug,
    d.stage_name,
    d.city,
    d.genres,
    d.photo_url,
    d.ladder_rank,
    rank() OVER (PARTITION BY d.season ORDER BY (COALESCE(t.total_votes, 0::bigint) + COALESCE(p.point_total, 0::bigint)) DESC) AS vote_rank,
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
        CASE
            WHEN s.tally_visibility = 'public'::tally_visibility THEN COALESCE(p.point_total, 0::bigint)
            ELSE NULL::bigint
        END AS point_total,
        CASE
            WHEN s.tally_visibility = 'public'::tally_visibility THEN COALESCE(t.total_votes, 0::bigint) + COALESCE(p.point_total, 0::bigint)
            ELSE NULL::bigint
        END AS score,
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
