-- Knockout door tickets (Season 2's one-battle stage, internally "challenger").
--
-- As in Season 1: anyone who comes to a Knockout night and gives a DJ's name
-- at the door on a ticket earns that DJ 2 points in their battle. A battle's
-- score for each DJ is the judges' total plus 2 points a ticket; the highest
-- wins, and a tie at the top is the judges' pick. Once any DJ in a battle has
-- tickets, the judges' totals are needed to decide it, so the tickets count.
--
-- tickets_a / tickets_b / tickets_c sit on the battle beside score_a/b/c.
-- challenger_add_tickets adds (or, negative, takes back) tickets for one DJ;
-- refused once the night is published. Every change is in admin_audit
-- (action 'door.ticket') from the app. Private: never in the public view.
--
-- Additive and safe to run twice.

alter table public.challenger_battles add column if not exists tickets_a integer not null default 0;
alter table public.challenger_battles add column if not exists tickets_b integer not null default 0;
alter table public.challenger_battles add column if not exists tickets_c integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'challenger_battles_tickets') then
    alter table public.challenger_battles add constraint challenger_battles_tickets
      check (tickets_a >= 0 and tickets_b >= 0 and tickets_c >= 0);
  end if;
end $$;

/** Points a door ticket is worth. */
create or replace function public.challenger_ticket_points()
returns integer
language sql
immutable
as $$ select 2 $$;

/**
 * Add p_delta tickets (negative takes some back) for one DJ in their battle.
 * Returns the DJ's new ticket count. Refused once the night is published, or
 * if the count would go below zero.
 */
create or replace function public.challenger_add_tickets(
  p_season integer,
  p_dj uuid,
  p_delta integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  b public.challenger_battles;
  ev public.events;
  v_side text;
  v_now integer;
begin
  c := public.challenger_lock_season(p_season, true);
  select * into b from public.challenger_battles
   where season = p_season and (dj_a = p_dj or dj_b = p_dj or dj_c = p_dj)
   for update;
  if not found then
    raise exception 'That DJ isn''t in a Knockout battle.';
  end if;
  if b.dj_b is null then
    raise exception 'That DJ has no battle to play.';
  end if;
  if b.event_id is null then
    raise exception 'That battle isn''t on a night yet.';
  end if;
  ev := public.challenger_lock_night(b.event_id, p_season);
  if ev.results_published_at is not null or b.published_at is not null then
    raise exception 'That night''s results are published. Undo the publish first to change tickets.';
  end if;
  v_side := case when b.dj_a = p_dj then 'a' when b.dj_b = p_dj then 'b' else 'c' end;
  v_now := case v_side when 'a' then b.tickets_a when 'b' then b.tickets_b else b.tickets_c end + coalesce(p_delta, 0);
  if v_now < 0 then
    raise exception 'That would take them below zero tickets.';
  end if;
  update public.challenger_battles
     set tickets_a = case when v_side = 'a' then v_now else tickets_a end,
         tickets_b = case when v_side = 'b' then v_now else tickets_b end,
         tickets_c = case when v_side = 'c' then v_now else tickets_c end
   where id = b.id;
  return v_now;
end;
$$;

-- ---------------------------------------------------------------- result

/**
 * The winner of one battle (null clears it) and the judges' totals: all of
 * them or none. Each DJ's score is their judges' total plus 2 points a door
 * ticket. With totals in, the winner has to have the highest score; when two
 * share it, the pick decides. Once anyone in the battle has tickets, totals
 * are needed to pick a winner.
 */
create or replace function public.challenger_set_result(
  p_battle uuid,
  p_season integer,
  p_winner uuid,
  p_score_a numeric,
  p_score_b numeric,
  p_score_c numeric default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  b public.challenger_battles;
  ev public.events;
  v_three boolean;
  v_c numeric;
  v_pts integer := public.challenger_ticket_points();
  v_ta numeric;
  v_tb numeric;
  v_tc numeric;
  v_max numeric;
begin
  c := public.challenger_lock_season(p_season, true);
  select * into b from public.challenger_battles where id = p_battle and season = p_season for update;
  if not found then
    raise exception 'That battle isn''t one of this season''s. Reload the page.';
  end if;
  if b.dj_b is null then
    raise exception 'That''s the bye: there''s nothing to decide.';
  end if;
  if b.event_id is null then
    raise exception 'Put this battle on a night first.';
  end if;
  ev := public.challenger_lock_night(b.event_id, p_season);
  if ev.results_published_at is not null or b.published_at is not null then
    raise exception 'Tonight''s results are published. Undo the publish first to change anything.';
  end if;
  v_three := b.dj_c is not null;
  v_c := case when v_three then p_score_c else null end;
  if p_winner is not null and p_winner is distinct from b.dj_a and p_winner is distinct from b.dj_b
     and (not v_three or p_winner is distinct from b.dj_c) then
    raise exception 'The winner has to be one of the DJs in this battle.';
  end if;
  if p_winner is not null and (
       (not v_three and (p_score_a is null) <> (p_score_b is null))
    or (v_three and not ((p_score_a is null and p_score_b is null and v_c is null)
                      or (p_score_a is not null and p_score_b is not null and v_c is not null)))
  ) then
    raise exception 'Enter every judges'' total, or leave them all blank.';
  end if;
  if p_winner is not null and p_score_a is null
     and (b.tickets_a + b.tickets_b + case when v_three then b.tickets_c else 0 end) > 0 then
    raise exception 'This battle has door tickets, so enter the judges'' totals: the tickets are added to them.';
  end if;
  if p_winner is not null and p_score_a is not null and p_score_b is not null and (not v_three or v_c is not null) then
    v_ta := p_score_a + v_pts * b.tickets_a;
    v_tb := p_score_b + v_pts * b.tickets_b;
    v_tc := case when v_three then v_c + v_pts * b.tickets_c else null end;
    v_max := greatest(v_ta, v_tb, coalesce(v_tc, v_ta));
    if (case when p_winner = b.dj_a then v_ta when p_winner = b.dj_b then v_tb else v_tc end) <> v_max then
      raise exception 'With door tickets added, another DJ has the top score (%).', v_max;
    end if;
  end if;
  update public.challenger_battles
     set winner = p_winner, score_a = p_score_a, score_b = p_score_b, score_c = v_c
   where id = b.id;
end;
$$;

-- ---------------------------------------------------- publish: re-check

-- Tickets can still be added after a winner is picked, so publish checks
-- every decided battle again: with totals in, the winner still has the top
-- score; with tickets and no totals, totals are needed first.
create or replace function public.challenger_check_scores(p_event uuid, p_season integer)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select b.position, da.stage_name as an, db.stage_name as bn, dc.stage_name as cn,
           b.score_a is not null as totals,
           (b.tickets_a + b.tickets_b + coalesce(case when b.dj_c is not null then b.tickets_c end, 0)) > 0 as tickets,
           case when b.winner = b.dj_a then b.score_a + 2 * b.tickets_a
                when b.winner = b.dj_b then b.score_b + 2 * b.tickets_b
                else b.score_c + 2 * b.tickets_c end as win_score,
           greatest(b.score_a + 2 * b.tickets_a, b.score_b + 2 * b.tickets_b,
                    coalesce(b.score_c + 2 * b.tickets_c, b.score_a + 2 * b.tickets_a)) as top_score
      from public.challenger_battles b
      join public.djs da on da.id = b.dj_a
      join public.djs db on db.id = b.dj_b
      left join public.djs dc on dc.id = b.dj_c
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null and b.winner is not null
  )
  select string_agg(an || ' vs ' || bn || coalesce(' vs ' || cn, ''), ', ' order by position)
    from s
   where (tickets and not totals) or (totals and win_score <> top_score);
$$;

create or replace function public.challenger_publish_night(p_event uuid, p_season integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  ev public.events;
  v_now timestamptz := now();
  v_bad text;
  v_out uuid[];
  v_through uuid[];
begin
  c := public.challenger_lock_season(p_season, true);
  ev := public.challenger_lock_night(p_event, p_season);
  if ev.results_published_at is not null then
    raise exception 'Already published.';
  end if;
  if not exists (select 1 from public.challenger_battles where season = p_season and event_id = p_event and dj_b is not null) then
    raise exception 'No battles on this night.';
  end if;
  select string_agg(da.stage_name || ' vs ' || db.stage_name || coalesce(' vs ' || dc.stage_name, ''), ', ' order by b.position) into v_bad
    from public.challenger_battles b
    join public.djs da on da.id = b.dj_a
    join public.djs db on db.id = b.dj_b
    left join public.djs dc on dc.id = b.dj_c
   where b.season = p_season and b.event_id = p_event and b.winner is null;
  if v_bad is not null then
    raise exception 'Pick a winner for every battle first: %.', v_bad;
  end if;
  v_bad := public.challenger_check_scores(p_event, p_season);
  if v_bad is not null then
    raise exception 'Door tickets changed after these were decided. Check the totals and pick again: %.', v_bad;
  end if;

  perform 1 from public.djs d
    join (
      select l.dj_id
        from public.challenger_battles b
        cross join lateral unnest(array[b.dj_a, b.dj_b, b.dj_c]) as l(dj_id)
       where b.season = p_season and b.event_id = p_event and b.dj_b is not null
         and l.dj_id is not null and l.dj_id <> b.winner
    ) x on x.dj_id = d.id
     for update of d;

  update public.challenger_battles b
     set losers_prior = (
           select jsonb_object_agg(d.id::text, d.status::text)
             from unnest(array[b.dj_a, b.dj_b, b.dj_c]) as l(dj_id)
             join public.djs d on d.id = l.dj_id
            where l.dj_id <> b.winner and d.status = 'active'
         )
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null;
  update public.challenger_battles b
     set loser_prior_status = case when b.losers_prior is null then null else 'active' end
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null;

  with changed as (
    update public.djs d
       set status = 'eliminated'
      from public.challenger_battles b
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null
       and b.losers_prior ? d.id::text
       and d.status = 'active'
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_out from changed;

  update public.challenger_battles set published_at = v_now
   where season = p_season and event_id = p_event and dj_b is not null;
  select coalesce(array_agg(winner), '{}') into v_through
    from public.challenger_battles where season = p_season and event_id = p_event and dj_b is not null;
  update public.events set results_published_at = v_now where id = p_event;

  return jsonb_build_object('eliminated', to_jsonb(v_out), 'through', to_jsonb(v_through), 'published_at', v_now);
end;
$$;

-- Unlock also refuses once tickets are logged (they'd be lost with the battles).
create or replace function public.challenger_unlock(p_season integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
begin
  c := public.challenger_lock_season(p_season, true);
  if c.confirmed_at is not null then
    raise exception 'The schedule is confirmed and the DJs have been emailed, so the battles can''t be unlocked.';
  end if;
  if exists (
    select 1 from public.challenger_battles b
     where b.season = p_season and b.dj_b is not null
       and (b.winner is not null or b.published_at is not null or b.score_a is not null or b.score_b is not null
            or b.score_c is not null or b.tickets_a > 0 or b.tickets_b > 0 or b.tickets_c > 0)
  ) then
    raise exception 'A battle already has a result or door tickets, so the battles can''t be unlocked.';
  end if;
  delete from public.challenger_battles where season = p_season;
  delete from public.challenger_seeds where season = p_season;
  update public.challenger_seasons set locked_at = null, locked_by = null where season = p_season;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_add_tickets(integer, uuid, integer)',
    'public.challenger_set_result(uuid, integer, uuid, numeric, numeric, numeric)',
    'public.challenger_check_scores(uuid, integer)',
    'public.challenger_publish_night(uuid, integer)',
    'public.challenger_unlock(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
