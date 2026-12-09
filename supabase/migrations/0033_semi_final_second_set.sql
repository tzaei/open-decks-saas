-- The Semi-Final runs as two sets on one night: all twenty-four play, the top
-- twelve play again, and the top six go to the Final. Scores are one row per
-- DJ per night, so the second set is its own night row, on the same evening,
-- hidden from every public listing (calendar, next-night bar, shows page).
-- Admin and the scoring code read it by label.

alter table public.events add column if not exists hidden boolean not null default false;

drop policy if exists events_public_read on public.events;
create policy events_public_read on public.events
  for select to anon, authenticated using (not hidden);

insert into public.events (slug, kind, label, tagline, round_number, starts_at, doors_at, room, status, hidden)
select 'week-10-second-set', kind, 'Knockout Semi-Final, Second Set',
       'The top twelve from the first set play again. The top six go to the Final.',
       round_number, starts_at + interval '3 hours', doors_at, room, 'scheduled', true
from public.events
where label = 'Knockout Semi-Final'
  and not exists (select 1 from public.events where slug = 'week-10-second-set');
