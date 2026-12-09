-- A head at the door is worth two points, not one.
--
-- It was two through the whole OPEN DECKS run: every guest who gave a
-- competitor's name at the door added two votes to their count. The challenger
-- rounds keep that rule, but the view added `crowd` to the judges raw, which
-- silently halved every competitor's door score the moment the first night was
-- published.
--
-- `crowd` stays a count of people, because that is what a manager counts at a
-- door. The rule that a person is worth two points lives here, in the one
-- place the public total is worked out, so the site and the admin panel cannot
-- disagree about it.

-- Fresh databases: a view can't gain a column mid-list, so rebuild it.
drop view if exists public_round_scores;
create view public_round_scores as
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

  -- Heads through the door.
  rs.crowd,
  -- What those heads are worth. Named separately so a profile can show the
  -- arithmetic rather than a number nobody can check.
  coalesce(rs.crowd, 0) * 2 as door_points,

  coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
    + (coalesce(rs.crowd, 0) * 2) as total,

  rs.published_at
from round_scores rs
join events e on e.id = rs.event_id
where rs.published_at is not null;

grant select on public_round_scores to anon, authenticated;
