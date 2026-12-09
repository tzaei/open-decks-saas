-- A competitor placed on a challenger night by hand.
--
-- Every other competitor's night is derived: where they finished in their own
-- OPEN DECKS week decides it, and that derivation is the thing the whole round
-- is defended by. But the venue occasionally activates somebody outside that
-- ladder — a DJ brought in by the room rather than drawn out of the hat — and
-- there is no vote count that puts them on a night, because they never had a
-- week to place in.
--
-- Null means "work it out from the standings", which is every competitor but
-- the handful staff have placed deliberately. Set, it wins, and the placing
-- line the board prints beside their name is suppressed rather than invented:
-- a competitor with no week has no "6 of 17" to show.

alter table public.djs
  add column if not exists challenger_group text
    check (challenger_group in ('night1', 'night2', 'bracket'));

comment on column public.djs.challenger_group is
  'Placed on a challenger night by staff rather than by their week placing. Null = derive from the standings.';
