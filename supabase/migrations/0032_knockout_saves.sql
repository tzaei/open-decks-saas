-- Survivor sets: competitors who lost a knockout match and go through anyway.
--
-- Two columns rather than one. `saved` is the booth's decision and can be
-- toggled freely while the night is being argued about; `saved_published_at`
-- is the moment the room is told. The public board only ever reads a save
-- that has both, the same way it only reads a score with `published_at`.
--
-- The match result on the row is untouched by a save. The competitor lost,
-- their opponent won, and the save sits on top.

alter table public.round_scores
  add column if not exists saved boolean not null default false,
  add column if not exists saved_published_at timestamptz;

-- The first knockout night's three were decided before this existed and were
-- carried in code. Moved here so the board keeps showing them once the code
-- reads from the table instead.
update public.round_scores rs
set saved = true,
    saved_published_at = coalesce(rs.published_at, now())
from public.djs d, public.events e
where d.id = rs.dj_id
  and e.id = rs.event_id
  and e.label = 'Knockout Round One'
  and d.slug in ('ow3ns', 'bbyrose', 'nme');
