-- Season 2 Challenger nights: one head-to-head battle for every DJ still in.
--
-- After the Open Decks nights, every drawn DJ still in (Season 2, status
-- 'active') plays exactly ONE battle, seeded by their Open Decks result and
-- paired top v bottom (1 v N, 2 v N-1, ...; an odd field gives seed 1 a bye).
-- The battles are spread over the season's Challenger nights (calendar kind
-- 'challenger'). Judges decide each battle; winners go on to the Knockouts
-- (scored rounds, migration 0037/0038), losers are out once the night is
-- published. The seeding arithmetic (places, ties, the order) is the admin's
-- (src/lib/s2-challengers.ts), from a service-role read of night_board; this
-- file stores the result and does every multi-row change under a lock, in one
-- transaction each:
--
--   1. challenger_seasons: one row per season. locked_at = the seed list and
--      pairings are fixed; confirmed_at = the schedule is confirmed and the
--      DJs are emailed (by the hourly check, src/lib/s2-challenger-mail.ts).
--   2. challenger_seeds: seed -> DJ, with the night, place and votes it came from.
--   3. challenger_battles: the pairing, its night and order on that night,
--      the judges' totals (optional), the winner (private until published),
--      and what publish changed so unpublish can put back exactly that.
--   4. challenger_lock / challenger_unlock: fix the pairings from the seed
--      list the server passes (refused while any Open Decks night's voting is
--      open, or if anyone still in is missing), or take them apart again while
--      nothing is confirmed or decided.
--   5. challenger_set_schedule: put battles on nights and in order, all at
--      once, refused if someone else changed them since the admin looked.
--   6. challenger_confirm: the schedule is final; emails go.
--   7. challenger_set_result: the winner and the judges' totals.
--   8. challenger_publish_night / challenger_unpublish_night.
--   9. No line-up (round_scores) on a night with battles.
--  10. auto_emails learns what each email was about (ref), and can log an
--      email to an entry still in the hat (signup_id) as well as to a DJ.
--  11. public_challenger_battles: what the public may see.
--
-- Additive, and safe to run twice. Tables have RLS on and no policies; the
-- functions are security definer and service role only, like 0038.

-- ---------------------------------------------------------------- tables

create table if not exists public.challenger_seasons (
  season integer primary key,
  created_at timestamptz not null default now(),
  -- The seed list and pairings are fixed.
  locked_at timestamptz,
  locked_by text,
  -- The admin's order for ties, DJ ids, earlier = higher seed.
  tie_order jsonb not null default '[]'::jsonb,
  -- The schedule is confirmed: the battle emails go.
  confirmed_at timestamptz,
  confirmed_by text
);

create table if not exists public.challenger_seeds (
  season integer not null references public.challenger_seasons (season) on delete cascade,
  seed integer not null check (seed >= 1),
  dj_id uuid not null references public.djs (id),
  -- Their Open Decks night, their place on it and their votes in its window,
  -- as they stood when the pairings were locked.
  event_id uuid references public.events (id) on delete set null,
  place integer check (place >= 1),
  votes integer check (votes >= 0),
  primary key (season, seed),
  unique (season, dj_id)
);

create table if not exists public.challenger_battles (
  id uuid primary key default gen_random_uuid(),
  season integer not null references public.challenger_seasons (season) on delete cascade,
  -- The Challenger night it is played on; null for the bye or while unscheduled.
  event_id uuid references public.events (id) on delete set null,
  -- Its place in that night's order, 1 first.
  position integer not null default 1 check (position >= 1),
  seed_a integer not null,
  dj_a uuid not null references public.djs (id),
  -- Null for the bye.
  seed_b integer,
  dj_b uuid references public.djs (id),
  -- The judges' totals, optional. Private, never in the public view.
  score_a numeric check (score_a is null or score_a >= 0),
  score_b numeric check (score_b is null or score_b >= 0),
  -- The winner. Private until published_at is set (the bye's is seed 1, public).
  winner uuid references public.djs (id),
  published_at timestamptz,
  -- The loser's status before publish marked them out (null when publish
  -- changed nothing), so unpublish restores exactly.
  loser_prior_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season, dj_a),
  constraint challenger_battles_two_djs check (dj_b is null or dj_a <> dj_b),
  constraint challenger_battles_bye_shape check ((dj_b is null) = (seed_b is null)),
  constraint challenger_battles_winner check (winner is null or winner = dj_a or winner = dj_b)
);

create unique index if not exists challenger_battles_dj_b_idx on public.challenger_battles (season, dj_b) where dj_b is not null;
create index if not exists challenger_battles_event_idx on public.challenger_battles (event_id);

alter table public.challenger_seasons enable row level security;
alter table public.challenger_seeds enable row level security;
alter table public.challenger_battles enable row level security;

create or replace function public.challenger_battles_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists challenger_battles_touch on public.challenger_battles;
create trigger challenger_battles_touch
  before update on public.challenger_battles
  for each row execute function public.challenger_battles_touch();

-- ---------------------------------------------------------------- helpers

/**
 * Locks a season's row (every change starts here, so two phones queue up
 * instead of interleaving) and returns it. p_locked: true = the pairings must
 * be locked, false = they must not be, null = either.
 */
create or replace function public.challenger_lock_season(p_season integer, p_locked boolean)
returns public.challenger_seasons
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
begin
  select * into c from public.challenger_seasons where season = p_season for update;
  if not found then
    if p_locked then
      raise exception 'The Challenger night battles aren''t locked yet. Lock them in Season setup first.';
    end if;
    return null;
  end if;
  if p_locked is true and c.locked_at is null then
    raise exception 'The Challenger night battles aren''t locked yet. Lock them in Season setup first.';
  end if;
  if p_locked is false and c.locked_at is not null then
    raise exception 'The Challenger night battles are already locked.';
  end if;
  return c;
end;
$$;

/**
 * Locks a Challenger night (its events row) and checks it can take battles: a
 * Season p_season night of the 'challenger' kind, not cancelled, and not a
 * night run as a scored round (one with a Knockout or Final round on it).
 */
create or replace function public.challenger_lock_night(p_event uuid, p_season integer)
returns public.events
language plpgsql
security definer
set search_path = public
as $$
declare
  ev public.events;
  v_kind text;
begin
  select * into ev from public.events where id = p_event for update;
  if not found then
    raise exception 'That night doesn''t exist any more.';
  end if;
  if ev.season is distinct from p_season then
    raise exception '“%” isn''t a Season % night.', ev.label, p_season;
  end if;
  if ev.status = 'cancelled' then
    raise exception '“%” is cancelled.', ev.label;
  end if;
  if ev.kind <> 'challenger' then
    raise exception '“%” isn''t a Challenger night. Change its type to Challenger night in the Calendar first.', ev.label;
  end if;
  if ev.round_id is not null then
    select sr.kind into v_kind from public.season_rounds sr where sr.id = ev.round_id;
    if v_kind in ('scored', 'final') then
      raise exception '“%” is set up as a scored round. Take its round off in the Calendar first.', ev.label;
    end if;
  end if;
  return ev;
end;
$$;

-- --------------------------------------------------------- 4. lock it

/**
 * Lock the pairings. p_seeds is the seed list the admin computed and the
 * owner confirmed, as [{"seed": 1, "dj_id": ..., "event_id": ..., "place": 1,
 * "votes": 64}, ...]. The battles are built here: top v bottom, 1 v N,
 * 2 v N-1, ...; an odd field gives seed 1 a bye, already through (the same
 * as pairSeeds in src/lib/s2-challengers.ts). No battle has a night yet.
 *
 * Refused while any Open Decks night is still to come or its voting is open,
 * and unless the list is every Season p_season DJ still in, once each.
 */
create or replace function public.challenger_lock(
  p_season integer,
  p_seeds jsonb,
  p_tie_order jsonb,
  p_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  v_now timestamptz := now();
  v_n integer;
  v_lo integer := 1;
  v_hi integer;
  v_pos integer := 0;
  v_open text;
  v_missing text;
begin
  perform pg_advisory_xact_lock(hashtext('challenger_lock'), p_season);
  c := public.challenger_lock_season(p_season, null);
  if c.season is not null and c.locked_at is not null then
    raise exception 'The Challenger night battles are already locked.';
  end if;

  -- Every Open Decks night held and its voting closed. A night's window is
  -- its own, or (as night_board reads it) its drawn DJs' while it has none.
  select x.label into v_open
    from (
      select e.label, e.starts_at,
             coalesce(e.vote_closes_at, (
               select max(d.voting_closes_at)
                 from public.signups s2
                 join public.djs d on d.id = s2.dj_id
                where s2.drawn_event_id = e.id and s2.status = 'drawn'
             )) as closes_at,
             exists (select 1 from public.signups s2 where s2.drawn_event_id = e.id and s2.status = 'drawn') as drawn
        from public.events e
        left join public.season_rounds sr on sr.id = e.round_id
       where e.season = p_season
         and (sr.kind = 'draw' or (e.round_id is null and e.kind = 'lottery'))
         and e.status <> 'cancelled'
         and not coalesce(e.hidden, false)
    ) x
   where x.starts_at > v_now
      or (x.drawn and (x.closes_at is null or x.closes_at > v_now))
   order by x.starts_at
   limit 1;
  if v_open is not null then
    raise exception 'Voting for “%” isn''t over yet. The battles can be locked once every Open Decks night''s voting has closed.', v_open;
  end if;

  v_n := jsonb_array_length(coalesce(p_seeds, '[]'::jsonb));
  if v_n < 2 then
    raise exception 'At least two DJs have to be still in for the Challenger nights.';
  end if;
  if (select array_agg((x->>'seed')::integer order by (x->>'seed')::integer) from jsonb_array_elements(p_seeds) x)
     is distinct from (select array_agg(g) from generate_series(1, v_n) g) then
    raise exception 'The seed list has to be numbered 1 to % with no gaps.', v_n;
  end if;
  if (select count(distinct x->>'dj_id') from jsonb_array_elements(p_seeds) x) <> v_n then
    raise exception 'A DJ is in the seed list twice.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_seeds) x
      left join public.djs d on d.id = (x->>'dj_id')::uuid
     where d.id is null or d.season is distinct from p_season or d.status <> 'active'
  ) then
    raise exception 'Everyone seeded has to be a Season % DJ who is still in. Reload and look again.', p_season;
  end if;
  -- Every DJ still in gets exactly one battle: nobody left out.
  select string_agg(d.stage_name, ', ') into v_missing
    from public.djs d
   where d.season = p_season and d.status = 'active'
     and not exists (select 1 from jsonb_array_elements(p_seeds) x where (x->>'dj_id')::uuid = d.id);
  if v_missing is not null then
    raise exception 'Still in but not in the seed list: %. Reload and look again.', v_missing;
  end if;

  if c.season is null then
    insert into public.challenger_seasons (season) values (p_season) returning * into c;
  end if;
  delete from public.challenger_battles where season = p_season;
  delete from public.challenger_seeds where season = p_season;

  insert into public.challenger_seeds (season, seed, dj_id, event_id, place, votes)
  select p_season, (x->>'seed')::integer, (x->>'dj_id')::uuid, nullif(x->>'event_id', '')::uuid,
         (x->>'place')::integer, (x->>'votes')::integer
    from jsonb_array_elements(p_seeds) x;

  v_hi := v_n;
  if v_n % 2 = 1 then
    v_pos := 1;
    insert into public.challenger_battles (season, event_id, position, seed_a, dj_a, winner, published_at)
    select p_season, null, 1, 1, s.dj_id, s.dj_id, v_now
      from public.challenger_seeds s where s.season = p_season and s.seed = 1;
    v_lo := 2;
  end if;
  while v_lo < v_hi loop
    v_pos := v_pos + 1;
    insert into public.challenger_battles (season, event_id, position, seed_a, dj_a, seed_b, dj_b)
    select p_season, null, v_pos, v_lo, sa.dj_id, v_hi, sb.dj_id
      from public.challenger_seeds sa, public.challenger_seeds sb
     where sa.season = p_season and sa.seed = v_lo and sb.season = p_season and sb.seed = v_hi;
    v_lo := v_lo + 1;
    v_hi := v_hi - 1;
  end loop;

  update public.challenger_seasons
     set locked_at = v_now, locked_by = p_by, tie_order = coalesce(p_tie_order, '[]'::jsonb),
         confirmed_at = null, confirmed_by = null
   where season = p_season;
  return jsonb_build_object('seeds', v_n, 'battles', v_n / 2, 'bye', v_n % 2 = 1, 'locked_at', v_now);
end;
$$;

/**
 * Take the pairings apart again (back to the preview), only while the
 * schedule isn't confirmed and no battle has a result.
 */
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
       and (b.winner is not null or b.published_at is not null or b.score_a is not null or b.score_b is not null)
  ) then
    raise exception 'A battle already has a result, so the battles can''t be unlocked.';
  end if;
  delete from public.challenger_battles where season = p_season;
  delete from public.challenger_seeds where season = p_season;
  update public.challenger_seasons set locked_at = null, locked_by = null where season = p_season;
end;
$$;

-- ------------------------------------------------------ 5. the schedule

/**
 * Put battles on nights and in order, in one go. p_plan is
 * [{"id": ..., "event_id": ... or null, "position": 1, "from_event_id": ...}]:
 * where each battle goes, and the night the admin saw it on. If any battle
 * isn't where the admin saw it, nothing is written (someone else changed the
 * schedule). A battle with a result can't change night; nor can a battle
 * move off or onto a published night; once confirmed, every battle keeps a
 * night. Returns how many battles changed night.
 */
create or replace function public.challenger_set_schedule(p_season integer, p_plan jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  x jsonb;
  b public.challenger_battles;
  v_to uuid;
  v_from uuid;
  v_moved integer := 0;
  v_pub timestamptz;
begin
  c := public.challenger_lock_season(p_season, true);
  for x in select * from jsonb_array_elements(coalesce(p_plan, '[]'::jsonb)) loop
    select * into b from public.challenger_battles where id = (x->>'id')::uuid and season = p_season for update;
    if not found then
      raise exception 'A battle in that change isn''t one of this season''s. Reload the page.';
    end if;
    if b.dj_b is null then
      raise exception 'The bye doesn''t go on a night.';
    end if;
    v_to := nullif(x->>'event_id', '')::uuid;
    v_from := nullif(x->>'from_event_id', '')::uuid;
    if b.event_id is distinct from v_from then
      raise exception 'Someone changed the schedule a moment ago. Reload the page and try again.';
    end if;
    if v_to is distinct from b.event_id then
      if b.winner is not null or b.published_at is not null or b.score_a is not null or b.score_b is not null then
        raise exception 'A battle with a result can''t move to another night.';
      end if;
      if b.event_id is not null then
        select results_published_at into v_pub from public.events where id = b.event_id;
        if v_pub is not null then
          raise exception 'That battle''s night is published. Undo the publish first.';
        end if;
      end if;
      if v_to is null and c.confirmed_at is not null then
        raise exception 'The schedule is confirmed, so every battle needs a night.';
      end if;
      if v_to is not null then
        perform public.challenger_lock_night(v_to, p_season);
        select results_published_at into v_pub from public.events where id = v_to;
        if v_pub is not null then
          raise exception 'That night''s results are published. Undo the publish first.';
        end if;
      end if;
      v_moved := v_moved + 1;
    end if;
    update public.challenger_battles
       set event_id = v_to, position = greatest(1, coalesce((x->>'position')::integer, 1))
     where id = b.id;
  end loop;
  return v_moved;
end;
$$;

/** The schedule is final: every battle has a Challenger night. The emails go from here. */
create or replace function public.challenger_confirm(p_season integer, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  v_now timestamptz := now();
  v_bad integer;
  e uuid;
begin
  c := public.challenger_lock_season(p_season, true);
  if c.confirmed_at is not null then
    raise exception 'The schedule is already confirmed.';
  end if;
  select count(*) into v_bad from public.challenger_battles where season = p_season and dj_b is not null and event_id is null;
  if v_bad > 0 then
    raise exception '% battle% still need a night. Put every battle on a night first.', v_bad, case when v_bad = 1 then '' else 's' end;
  end if;
  for e in select distinct event_id from public.challenger_battles where season = p_season and event_id is not null loop
    perform public.challenger_lock_night(e, p_season);
  end loop;
  update public.challenger_seasons set confirmed_at = v_now, confirmed_by = p_by where season = p_season;
  return jsonb_build_object('confirmed_at', v_now,
    'djs', (select count(*) + count(dj_b) from public.challenger_battles where season = p_season));
end;
$$;

-- ----------------------------------------------------------- 7. results

/**
 * The winner of one battle (null clears it) and the judges' totals (either
 * may be null). With both totals in and different, only the higher can win.
 * Refused once its night is published.
 */
create or replace function public.challenger_set_result(
  p_battle uuid,
  p_season integer,
  p_winner uuid,
  p_score_a numeric,
  p_score_b numeric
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
  if p_winner is not null and p_winner <> b.dj_a and p_winner <> b.dj_b then
    raise exception 'The winner has to be one of the two DJs.';
  end if;
  if (p_score_a is null) <> (p_score_b is null) and p_winner is not null then
    raise exception 'Enter both judges'' totals, or leave both blank.';
  end if;
  if p_winner is not null and p_score_a is not null and p_score_b is not null and p_score_a <> p_score_b
     and p_winner <> (case when p_score_a > p_score_b then b.dj_a else b.dj_b end) then
    raise exception 'The judges'' totals say the other DJ wins (% to %).', greatest(p_score_a, p_score_b), least(p_score_a, p_score_b);
  end if;
  update public.challenger_battles
     set winner = p_winner, score_a = p_score_a, score_b = p_score_b
   where id = b.id;
end;
$$;

-- ---------------------------------------------------- 8. publish / undo

/**
 * Publish a Challenger night: every battle on it needs a winner. Losers still
 * 'active' are marked 'eliminated' and what they were is kept on the battle.
 * One transaction, with the season and the night locked. Refused if already
 * published.
 */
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
  select string_agg(da.stage_name || ' vs ' || db.stage_name, ', ' order by b.position) into v_bad
    from public.challenger_battles b
    join public.djs da on da.id = b.dj_a
    join public.djs db on db.id = b.dj_b
   where b.season = p_season and b.event_id = p_event and b.winner is null;
  if v_bad is not null then
    raise exception 'Pick a winner for every battle first: %.', v_bad;
  end if;

  -- Lock the losers before reading their status.
  perform 1 from public.djs d
    join public.challenger_battles b on d.id = case when b.winner = b.dj_a then b.dj_b else b.dj_a end
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null
     for update of d;

  update public.challenger_battles b
     set loser_prior_status = case when d.status = 'active' then d.status::text else null end
    from public.djs d
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null
     and d.id = case when b.winner = b.dj_a then b.dj_b else b.dj_a end;

  with changed as (
    update public.djs d
       set status = 'eliminated'
      from public.challenger_battles b
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null
       and d.id = case when b.winner = b.dj_a then b.dj_b else b.dj_a end
       and b.loser_prior_status is not null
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

/**
 * Undo a published Challenger night: every loser this publish marked out goes
 * back to what they were (only where still 'eliminated'; anyone changed by
 * hand since is left and reported), and the results are private again. The
 * winners picked stay picked, so it can be published again in one tap.
 */
create or replace function public.challenger_unpublish_night(p_event uuid, p_season integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenger_seasons;
  ev public.events;
  v_restored uuid[];
  v_left uuid[];
begin
  c := public.challenger_lock_season(p_season, true);
  ev := public.challenger_lock_night(p_event, p_season);
  if ev.results_published_at is null
     or not exists (select 1 from public.challenger_battles where season = p_season and event_id = p_event and published_at is not null and dj_b is not null) then
    raise exception 'This night isn''t published.';
  end if;

  perform 1 from public.djs d
    join public.challenger_battles b on d.id = case when b.winner = b.dj_a then b.dj_b else b.dj_a end
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null
     for update of d;

  select coalesce(array_agg(d.id), '{}') into v_left
    from public.challenger_battles b
    join public.djs d on d.id = case when b.winner = b.dj_a then b.dj_b else b.dj_a end
   where b.season = p_season and b.event_id = p_event and b.dj_b is not null
     and b.loser_prior_status is not null and d.status <> 'eliminated';

  with restored as (
    update public.djs d
       set status = b.loser_prior_status::public.dj_status
      from public.challenger_battles b
     where b.season = p_season and b.event_id = p_event and b.dj_b is not null
       and d.id = case when b.winner = b.dj_a then b.dj_b else b.dj_a end
       and b.loser_prior_status is not null
       and d.status = 'eliminated'
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_restored from restored;

  update public.challenger_battles
     set published_at = null, loser_prior_status = null
   where season = p_season and event_id = p_event and dj_b is not null;
  update public.events set results_published_at = null where id = p_event;

  return jsonb_build_object('restored', to_jsonb(v_restored), 'left_alone', to_jsonb(v_left));
end;
$$;

-- -------------------------------- 9. a battle night has no line-up

-- Run the night writes round_scores directly when adding DJs; a night with
-- battles on it is run from its battles instead.
create or replace function public.round_scores_battle_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from public.challenger_battles b where b.event_id = new.event_id) then
    raise exception 'This is a Challenger night: its line-up is its battles.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists round_scores_battle_guard on public.round_scores;
create trigger round_scores_battle_guard
  before insert on public.round_scores
  for each row execute function public.round_scores_battle_guard();

-- ------------------------------------------------ 10. the email log

-- What each email was about (a DJ's night and opponent, "bye", ...), so a
-- change after the schedule is confirmed sends one corrected email.
alter table public.auto_emails add column if not exists ref text;
-- The morning-of email to entries still in the hat goes to a sign-up, not a DJ.
alter table public.auto_emails add column if not exists signup_id uuid references public.signups (id) on delete cascade;
alter table public.auto_emails alter column dj_id drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'auto_emails_someone') then
    alter table public.auto_emails add constraint auto_emails_someone check (dj_id is not null or signup_id is not null);
  end if;
end $$;
create unique index if not exists auto_emails_signup_kind_seq on public.auto_emails (signup_id, kind, seq);

-- Service role only, like 0038.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.challenger_lock_season(integer, boolean)',
    'public.challenger_lock_night(uuid, integer)',
    'public.challenger_lock(integer, jsonb, jsonb, text)',
    'public.challenger_unlock(integer)',
    'public.challenger_set_schedule(integer, jsonb)',
    'public.challenger_confirm(integer, text)',
    'public.challenger_set_result(uuid, integer, uuid, numeric, numeric)',
    'public.challenger_publish_night(uuid, integer)',
    'public.challenger_unpublish_night(uuid, integer)',
    'public.challenger_battles_touch()',
    'public.round_scores_battle_guard()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ------------------------------------------------------- 11. public view

-- One row per battle once the pairings are locked: who, their seeds, and the
-- winner once published (the bye's straight away). The night shows only once
-- the schedule is confirmed, so a draft never goes public. Never a score,
-- never an unpublished winner. Readable without signing in, so it runs as
-- its owner (security_invoker = false): the tables underneath stay private.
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
  -- Whether a venue photograph leads, and which (as standings shows it), so
  -- the same face shows here as on the board. Never the storage path.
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
  case when b.dj_b is null then null else b.published_at end as published_at
from public.challenger_seasons c
join public.challenger_battles b on b.season = c.season
left join public.events e on e.id = b.event_id
join public.djs da on da.id = b.dj_a
left join public.djs db on db.id = b.dj_b
where c.locked_at is not null;

grant select on public.public_challenger_battles to anon, authenticated;
