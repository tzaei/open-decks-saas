-- Votes from flagged voters (scripted bursts, throwaway clusters) no longer
-- count on the night board, which is what seeds the Knockouts. The rows stay
-- in votes so a voter wrongly flagged can be cleared and counted again.
create or replace view public.night_board with (security_invoker = false) as
 WITH members AS (
         SELECT s_1.drawn_event_id AS event_id,
            s_1.dj_id
           FROM signups s_1
          WHERE ((s_1.drawn_event_id IS NOT NULL) AND (s_1.dj_id IS NOT NULL) AND (s_1.status = 'drawn'::signup_status))
        UNION
         SELECT rs.event_id,
            rs.dj_id
           FROM round_scores rs
        ), placed AS (
         SELECT e.id AS event_id,
            e.label AS event_label,
            e.kind AS event_kind,
            e.starts_at AS event_starts_at,
            e.season,
            COALESCE(e.vote_opens_at, d.voting_opens_at) AS voting_opens_at,
            COALESCE(e.vote_closes_at, d.voting_closes_at) AS voting_closes_at,
            d.id AS dj_id,
            d.slug,
            d.stage_name,
            d.photo_url,
            d.genres,
            d.status
           FROM ((members m
             JOIN events e ON ((e.id = m.event_id)))
             JOIN djs d ON ((d.id = m.dj_id)))
          WHERE ((e.season >= 2) AND (e.status <> 'cancelled'::event_status) AND (NOT COALESCE(e.hidden, false)) AND (d.season = e.season) AND (d.status = ANY (ARRAY['active'::dj_status, 'eliminated'::dj_status])))
        ), counted AS (
         SELECT p.event_id,
            p.event_label,
            p.event_kind,
            p.event_starts_at,
            p.season,
            p.voting_opens_at,
            p.voting_closes_at,
            p.dj_id,
            p.slug,
            p.stage_name,
            p.photo_url,
            p.genres,
            p.status,
            COALESCE(( SELECT count(*) AS count
                   FROM votes v
                  WHERE ((v.dj_id = p.dj_id) AND (v.created_at >= p.voting_opens_at) AND (v.created_at < p.voting_closes_at)
                    AND NOT EXISTS (SELECT 1 FROM voters r WHERE r.id = v.voter_id AND r.flagged))), (0)::bigint) AS votes
           FROM placed p
        )
 SELECT c.event_id,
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
        CASE
            WHEN (s.tally_visibility = 'hidden'::tally_visibility) THEN NULL::bigint
            ELSE rank() OVER (PARTITION BY c.event_id ORDER BY c.votes DESC)
        END AS rank_in_night,
        CASE
            WHEN (s.tally_visibility = 'public'::tally_visibility) THEN c.votes
            WHEN ((s.tally_visibility <> 'hidden'::tally_visibility) AND (c.voting_closes_at IS NOT NULL) AND (now() >= c.voting_closes_at)) THEN c.votes
            ELSE NULL::bigint
        END AS votes_in_night,
    s.tally_visibility
   FROM (counted c
     CROSS JOIN settings s);
