-- Knockout results on DJ profiles: once a night is published, its battles'
-- judges' totals and door tickets are public, so each DJ's profile can say
-- "judges 20 + door 6 = 26" for themselves and their opponent(s). Before
-- publish they stay null here, exactly as winners do. Appended columns only.

create or replace view public.public_challenger_battles with (security_invoker = false) as
select
  c.season,
  c.locked_at,
  (c.confirmed_at is not null) as confirmed,
  b.id            as battle_id,
  b.position,
  (b.dj_b is null) as is_bye,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else b.event_id end   as event_id,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else e.label end      as event_label,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else e.starts_at end  as event_starts_at,
  case when c.confirmed_at is null or e.hidden or e.status = 'cancelled' then null else e.doors_at end   as event_doors_at,
  b.seed_a,
  b.dj_a          as a_id,
  da.slug         as a_slug,
  da.stage_name   as a_name,
  da.photo_url    as a_photo_url,
  (da.press_photo_url is not null) as a_has_press_photo,
  da.default_photo_id as a_default_photo_id,
  b.seed_b,
  b.dj_b          as b_id,
  db.slug         as b_slug,
  db.stage_name   as b_name,
  db.photo_url    as b_photo_url,
  (db.press_photo_url is not null) as b_has_press_photo,
  db.default_photo_id as b_default_photo_id,
  case when b.dj_b is null or b.published_at is not null then b.winner end as winner_id,
  case when b.dj_b is null then null else b.published_at end as published_at,
  b.seed_c,
  b.dj_c          as c_id,
  dc.slug         as c_slug,
  dc.stage_name   as c_name,
  dc.photo_url    as c_photo_url,
  (dc.press_photo_url is not null) as c_has_press_photo,
  dc.default_photo_id as c_default_photo_id,
  -- Published only: the judges' totals and door tickets.
  case when b.published_at is not null then b.score_a end as score_a,
  case when b.published_at is not null then b.score_b end as score_b,
  case when b.published_at is not null then b.score_c end as score_c,
  case when b.published_at is not null then b.tickets_a end as tickets_a,
  case when b.published_at is not null then b.tickets_b end as tickets_b,
  case when b.published_at is not null and b.dj_c is not null then b.tickets_c end as tickets_c
from public.challenger_seasons c
join public.challenger_battles b on b.season = c.season
left join public.events e on e.id = b.event_id
join public.djs da on da.id = b.dj_a
left join public.djs db on db.id = b.dj_b
left join public.djs dc on dc.id = b.dj_c
where c.locked_at is not null;

grant select on public.public_challenger_battles to anon, authenticated;
