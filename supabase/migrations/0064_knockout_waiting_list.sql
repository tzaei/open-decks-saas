-- Knockouts: a waiting list, for DJs who need a new night that isn't known
-- yet, and the ways to get them back into a battle.
--
--   challenger_holds            who's waiting, with their seed and a note.
--   challenger_hold_dj          take a DJ off their battle onto the list. Their
--                               opponent: someone from a three-way takes the
--                               spot ('fill'), straight through ('through'),
--                               or onto the list too ('hold', the battle goes).
--                               Out of a three-way, the other two play on.
--   challenger_place_held       put a waiting DJ into: a head-to-head as its
--                               third DJ ('join'); a new battle against
--                               another waiting DJ on a night ('pair'); or
--                               against a DJ who went straight through ('bye',
--                               which turns back into a battle).
--   challenger_bring_back       a DJ who was marked out (no-show) is back in,
--                               onto the waiting list.
-- Door tickets go with their DJ when they stay on the same night and are
-- dropped when they leave it. Nothing touches a battle with judges' scores,
-- a result or a published night.

create table if not exists public.challenger_holds (
  season integer not null,
  dj_id uuid not null references public.djs (id) on delete cascade,
  seed integer,
  note text,
  created_at timestamptz not null default now(),
  primary key (season, dj_id)
);
alter table public.challenger_holds enable row level security;
-- Staff reach it through the app (service role) only.

create or replace function public.challenger_hold_dj(p_season integer, p_dj uuid, p_opp_mode text default null, p_fill uuid default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  s public.challenger_battles;
  f public.challenger_battles;
  v_seed integer;
  v_opp uuid;
  v_opp_seed integer;
  v_opp_tix integer;
  v_fill_seed integer;
begin
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;
  select * into s from public.challenger_battles where season = p_season and p_dj in (dj_a, dj_b, dj_c) for update;
  if not found then raise exception 'That DJ isn''t in a Knockout battle.'; end if;
  if s.dj_b is null then raise exception 'That DJ is straight through already: there''s no battle to take them out of.'; end if;
  if s.winner is not null or s.published_at is not null or s.score_a is not null or s.score_b is not null or s.score_c is not null then
    raise exception 'That battle already has judges'' scores or a result. Clear them on Run the battles first.';
  end if;
  if s.event_id is not null then perform public.challenger_lock_night(s.event_id, p_season); end if;
  v_seed := case p_dj when s.dj_a then s.seed_a when s.dj_b then s.seed_b else s.seed_c end;

  if s.dj_c is not null then
    if p_dj = s.dj_c then
      update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    elsif p_dj = s.dj_b then
      update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, tickets_b = tickets_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    else
      update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, tickets_a = tickets_b, dj_b = dj_c, seed_b = seed_c, tickets_b = tickets_c,
        dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = s.id;
    end if;
  else
    v_opp := case when p_dj = s.dj_a then s.dj_b else s.dj_a end;
    v_opp_seed := case when p_dj = s.dj_a then s.seed_b else s.seed_a end;
    v_opp_tix := case when p_dj = s.dj_a then s.tickets_b else s.tickets_a end;
    if p_opp_mode = 'fill' then
      select * into f from public.challenger_battles where season = p_season and p_fill in (dj_a, dj_b, dj_c) for update;
      if not found or f.dj_c is null or f.id = s.id then raise exception 'The DJ taking their place has to come from a three-way.'; end if;
      if f.winner is not null or f.published_at is not null or f.score_a is not null or f.score_b is not null or f.score_c is not null then
        raise exception 'The three-way they''d come from has started. Pick someone else.';
      end if;
      if f.event_id is not null and f.event_id is distinct from s.event_id then perform public.challenger_lock_night(f.event_id, p_season); end if;
      v_fill_seed := case p_fill when f.dj_a then f.seed_a when f.dj_b then f.seed_b else f.seed_c end;
      if p_fill = f.dj_c then
        update public.challenger_battles set dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = f.id;
      elsif p_fill = f.dj_b then
        update public.challenger_battles set dj_b = dj_c, seed_b = seed_c, tickets_b = tickets_c, dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = f.id;
      else
        update public.challenger_battles set dj_a = dj_b, seed_a = seed_b, tickets_a = tickets_b, dj_b = dj_c, seed_b = seed_c, tickets_b = tickets_c,
          dj_c = null, seed_c = null, tickets_c = 0, judge_scores = null where id = f.id;
      end if;
      if coalesce(v_opp_seed, 999) <= coalesce(v_fill_seed, 999) then
        update public.challenger_battles set dj_a = v_opp, seed_a = v_opp_seed, tickets_a = v_opp_tix, dj_b = p_fill, seed_b = v_fill_seed, tickets_b = 0, judge_scores = null where id = s.id;
      else
        update public.challenger_battles set dj_a = p_fill, seed_a = v_fill_seed, tickets_a = 0, dj_b = v_opp, seed_b = v_opp_seed, tickets_b = v_opp_tix, judge_scores = null where id = s.id;
      end if;
    elsif p_opp_mode = 'through' then
      update public.challenger_battles
         set dj_a = v_opp, seed_a = v_opp_seed, tickets_a = v_opp_tix, dj_b = null, seed_b = null, tickets_b = 0, winner = v_opp, judge_scores = null
       where id = s.id;
    elsif p_opp_mode = 'hold' then
      insert into public.challenger_holds (season, dj_id, seed, note) values (p_season, v_opp, v_opp_seed, 'Their opponent couldn''t make it')
        on conflict (season, dj_id) do nothing;
      delete from public.challenger_battles where id = s.id;
    else
      raise exception 'Choose what happens to their opponent.';
    end if;
  end if;

  insert into public.challenger_holds (season, dj_id, seed, note) values (p_season, p_dj, v_seed, nullif(trim(coalesce(p_note, '')), ''))
    on conflict (season, dj_id) do update set note = excluded.note;
  return jsonb_build_object('battle', s.id);
end;
$$;

create or replace function public.challenger_place_held(p_season integer, p_dj uuid, p_mode text, p_target uuid default null, p_other uuid default null, p_event uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  h public.challenger_holds;
  h2 public.challenger_holds;
  t public.challenger_battles;
  v_pos integer;
  v_new uuid;
begin
  c := public.challenger_lock_season(p_season, true);
  set constraints public.challenger_battles_season_dj_a_key, public.challenger_battles_season_dj_b_key,
    public.challenger_battles_season_dj_c_key deferred;
  select * into h from public.challenger_holds where season = p_season and dj_id = p_dj for update;
  if not found then raise exception 'That DJ isn''t on the waiting list any more. Reload the page.'; end if;

  if p_mode = 'join' or p_mode = 'bye' then
    select * into t from public.challenger_battles where id = p_target and season = p_season for update;
    if not found then raise exception 'That battle isn''t there any more. Reload the page.'; end if;
    if t.published_at is not null or t.score_a is not null or t.score_b is not null or t.score_c is not null then
      raise exception 'That battle already has judges'' scores or a result. Pick another.';
    end if;
    if t.event_id is not null then perform public.challenger_lock_night(t.event_id, p_season); end if;
    if exists (select 1 from public.events e where e.id = t.event_id and e.results_published_at is not null) then
      raise exception 'That night''s results are published already.';
    end if;
    if p_mode = 'join' then
      if t.dj_b is null or t.dj_c is not null or t.winner is not null then raise exception 'Pick a head-to-head battle.'; end if;
      update public.challenger_battles set dj_c = p_dj, seed_c = h.seed, tickets_c = 0, judge_scores = null where id = t.id;
    else
      if t.dj_b is not null then raise exception 'Pick a DJ who''s straight through.'; end if;
      if t.event_id is null then raise exception 'That straight-through DJ has no night to battle on.'; end if;
      if coalesce(t.seed_a, 999) <= coalesce(h.seed, 999) then
        update public.challenger_battles set dj_b = p_dj, seed_b = h.seed, tickets_b = 0, winner = null, judge_scores = null where id = t.id;
      else
        update public.challenger_battles set dj_b = dj_a, seed_b = seed_a, tickets_b = tickets_a, dj_a = p_dj, seed_a = h.seed, tickets_a = 0,
          winner = null, judge_scores = null where id = t.id;
      end if;
    end if;
  elsif p_mode = 'pair' then
    select * into h2 from public.challenger_holds where season = p_season and dj_id = p_other for update;
    if not found or p_other = p_dj then raise exception 'Pick another DJ from the waiting list.'; end if;
    if p_event is null then raise exception 'Pick the night.'; end if;
    perform public.challenger_lock_night(p_event, p_season);
    if exists (select 1 from public.events e where e.id = p_event and e.results_published_at is not null) then
      raise exception 'That night''s results are published already.';
    end if;
    select coalesce(max(position), 0) + 1 into v_pos from public.challenger_battles where season = p_season and event_id = p_event;
    insert into public.challenger_battles (season, event_id, position, dj_a, seed_a, dj_b, seed_b)
    values (
      p_season, p_event, v_pos,
      case when coalesce(h.seed, 999) <= coalesce(h2.seed, 999) then p_dj else p_other end,
      case when coalesce(h.seed, 999) <= coalesce(h2.seed, 999) then h.seed else h2.seed end,
      case when coalesce(h.seed, 999) <= coalesce(h2.seed, 999) then p_other else p_dj end,
      case when coalesce(h.seed, 999) <= coalesce(h2.seed, 999) then h2.seed else h.seed end
    ) returning id into v_new;
    delete from public.challenger_holds where season = p_season and dj_id = p_other;
  else
    raise exception 'Choose where they go.';
  end if;

  delete from public.challenger_holds where season = p_season and dj_id = p_dj;
  update public.djs set status = 'active' where id in (p_dj, p_other) and status = 'eliminated';
  return jsonb_build_object('battle', coalesce(v_new, p_target));
end;
$$;

create or replace function public.challenger_bring_back(p_season integer, p_dj uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  v_seed integer;
begin
  c := public.challenger_lock_season(p_season, true);
  if exists (select 1 from public.challenger_battles where season = p_season and p_dj in (dj_a, dj_b, dj_c)) then
    raise exception 'That DJ is still in a battle.';
  end if;
  select seed into v_seed from public.challenger_seeds where season = p_season and dj_id = p_dj;
  if not found then raise exception 'That DJ wasn''t in this season''s Knockouts.'; end if;
  insert into public.challenger_holds (season, dj_id, seed, note) values (p_season, p_dj, v_seed, nullif(trim(coalesce(p_note, '')), ''))
    on conflict (season, dj_id) do nothing;
  update public.djs set status = 'active' where id = p_dj and status = 'eliminated';
  return jsonb_build_object('dj', p_dj);
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_hold_dj(integer, uuid, text, uuid, text)',
    'public.challenger_place_held(integer, uuid, text, uuid, uuid, uuid)',
    'public.challenger_bring_back(integer, uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
