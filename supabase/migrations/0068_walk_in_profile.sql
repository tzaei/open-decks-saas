-- A walk-in DJ fills in their own whole profile.
--
-- 0067 gave a walk-in a DJ record with just a stage name. Every other
-- competitor came through the sign-up form: legal name, email, phone, genres,
-- bio, photo, links and the signed agreement. A walk-in now gets the same, on
-- their own phone: the manager shows them a QR code for a private link
-- (/profile/<token>), they fill it in, and it saves onto their DJ record plus
-- a sign-up entry holding the signed agreement, as for anyone drawn.
--
-- The link works once and runs out after 14 days. Staff can make a new one
-- from DJs, or fill the profile in themselves with Edit.

alter table public.djs
  add column if not exists profile_token uuid unique,
  add column if not exists profile_token_expires_at timestamptz;

-- Like kit_token: never readable with the public or signed-in keys.
revoke select (profile_token, profile_token_expires_at) on public.djs from anon, authenticated;

comment on column public.djs.profile_token is
  'One-time private link for a DJ to fill in their own profile and sign the agreement (walk-ins). Cleared once used.';

create or replace function public.challenger_walk_in(p_season integer, p_dj uuid, p_name text, p_by text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_base text;
  v_slug text;
  v_n integer := 1;
  v_new uuid;
  v_token uuid := gen_random_uuid();
begin
  if length(v_name) < 1 or length(v_name) > 60 then
    raise exception 'Type the walk-in DJ''s name (up to 60 characters).';
  end if;
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;

  select * into s from public.challenger_battles where season = p_season and p_dj in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'That DJ isn''t in a Knockout battle.'; end if;
  if s.dj_b is null then raise exception 'That DJ is already straight through.'; end if;
  if s.winner is not null or s.published_at is not null or s.score_a is not null or s.score_b is not null or s.score_c is not null then
    raise exception 'That battle already has judges'' scores or a result. Clear them on Run the battles first.';
  end if;
  if s.event_id is not null then perform public.challenger_lock_night(s.event_id, p_season); end if;
  if exists (select 1 from public.events e where e.id = s.event_id and e.results_published_at is not null) then
    raise exception 'That night''s results are published already.';
  end if;
  if exists (select 1 from public.djs d where d.season = p_season and d.status = 'active' and lower(d.stage_name) = lower(v_name)) then
    raise exception 'There''s already a DJ called "%" this season. If it''s them, use Swap or Reschedule instead; otherwise add something to the name.', v_name;
  end if;

  v_base := btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '-');
  if v_base = '' then v_base := 'walk-in'; end if;
  v_slug := v_base;
  while exists (select 1 from public.djs where slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  insert into public.djs (slug, stage_name, season, status, entered_at, profile_token, profile_token_expires_at)
  values (v_slug, v_name, p_season, 'active', now(), v_token, now() + interval '14 days')
  returning id into v_new;

  if p_dj = s.dj_a then
    update public.challenger_battles set dj_a = v_new, tickets_a = 0, judge_scores = null where id = s.id;
  elsif p_dj = s.dj_b then
    update public.challenger_battles set dj_b = v_new, tickets_b = 0, judge_scores = null where id = s.id;
  else
    update public.challenger_battles set dj_c = v_new, tickets_c = 0, judge_scores = null where id = s.id;
  end if;

  update public.djs set status = 'eliminated' where id = p_dj and status = 'active';

  -- They're standing there: checked in for the night.
  if s.event_id is not null then
    insert into public.challenger_arrivals (season, event_id, dj_id, checked_in_by)
    values (p_season, s.event_id, v_new, p_by)
    on conflict (event_id, dj_id) do nothing;
  end if;

  return jsonb_build_object('battle', s.id, 'dj', v_new, 'slug', v_slug, 'profile_token', v_token);
end;
$function$;

revoke all on function public.challenger_walk_in(integer, uuid, text, text) from public, anon, authenticated;
grant execute on function public.challenger_walk_in(integer, uuid, text, text) to service_role;
