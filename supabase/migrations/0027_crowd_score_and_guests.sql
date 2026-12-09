-- Two different things called "crowd".
--
-- The judges score how a competitor worked the room — that is a judged mark
-- like performance or creativity, and it is worth what the judges say it is
-- worth. Separately, every guest who gave that competitor's name at the door
-- is worth two points, and that is a head count somebody tallies at a door.
--
-- One column was doing both jobs, which meant a judged crowd mark was being
-- doubled and a door count was being handed to the judges. They are now two
-- columns with two meanings and two rules:
--
--   crowd   a judged mark, counted once, like the three judge scores
--   guests  heads through the door, counted twice, as they have been all season

alter table round_scores
  add column if not exists guests integer check (guests >= 0);

comment on column round_scores.crowd is
  'The judges'' mark for how the competitor worked the room. Scored once, never doubled.';
comment on column round_scores.guests is
  'Heads through the door who gave this competitor''s name. Worth two points each.';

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
  rs.crowd,

  -- Everything the judges gave, the crowd mark included.
  coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
    + coalesce(rs.crowd, 0) as judges_total,

  -- The door, and what it is worth.
  rs.guests,
  coalesce(rs.guests, 0) * 2 as door_points,

  coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
    + coalesce(rs.crowd, 0) + (coalesce(rs.guests, 0) * 2) as total,

  rs.published_at
from round_scores rs
join events e on e.id = rs.event_id
where rs.published_at is not null;

grant select on public_round_scores to anon, authenticated;
