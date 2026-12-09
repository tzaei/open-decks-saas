-- Who actually turned up, per challenger and knockout night.
--
-- The OPEN DECKS weeks had one check-in flag on the sign-up row, which was
-- right when a person could only be drawn once: they were either in the room
-- that night or they were not. From the challenger rounds on, the same
-- competitor is expected on a specific night out of several, so "have they
-- arrived" is a question about a night, not about a person.
--
-- `round_scores` already holds exactly one row per competitor per night, so
-- the arrival goes there rather than in a table of its own. The row is that
-- competitor on that night: first they turn up, then they play, then they are
-- scored, and it is all one record.
--
-- Deliberately not `boolean`. A timestamp answers "are they here" and "when
-- did they get here" with one column, and the second question is the one that
-- gets asked when somebody disputes a running order.

alter table round_scores
  add column if not exists arrived_at timestamptz;

-- Arrivals are staff-only and stay off the public view. Who is in the building
-- is an operational fact, not a published one — a competitor refreshing the
-- site should not be able to see which of their rivals has shown up yet.
comment on column round_scores.arrived_at is
  'When a manager checked this competitor in at the door for this night. Null means not arrived. Never exposed through public_round_scores.';
