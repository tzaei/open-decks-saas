-- Season 2 rounds: made safe before go-live.
--
-- 0037 added the rounds. This makes them safe to run on a live season:
--
--   1. Each scored night has its own voting window (events.vote_opens_at /
--      vote_closes_at), so a night counts the votes cast for it and not a
--      DJ's old draw-week window.
--   2. Nights know their season. A round only goes on a night of its own
--      season. A scored round or final is used by one night; every draw
--      night shares the one "Draw nights" round.
--   3. Saves follow the owner's rule: none on draw nights or in a final,
--      never more than 3 on a night.
--   4. A round's scoring rules lock once any of its nights has scores.
--   5. The cut, saves, publish and unpublish run as single Postgres
--      transactions that lock the night first, so two phones pressing at
--      once can't double-publish or use a fourth save.
--   6. public_round_scores (Season 1's public score view) can't show a
--      Season 2 night with Season 1 arithmetic.
--
-- Additive, and safe to run twice. Functions are callable by the service role
-- only (the admin, after its own sign-in check); anon and signed-in users get
-- nothing.

-- ---------------------------------------------------------------- columns

-- Columns Run the night already uses on round_scores. They exist on the live
-- database but were never written into a migration file; declared here so a
-- fresh database matches. No-ops where they already exist.
alter table public.round_scores
  add column if not exists judge_4 integer check (judge_4 >= 0),
  add column if not exists judge_5 integer check (judge_5 >= 0),
  add column if not exists no_show boolean not null default false,
  add column if not exists advanced boolean;

-- 1. A night's own voting window. Null on nights that aren't scored.
alter table public.events
  add column if not exists vote_opens_at timestamptz,
  add column if not exists vote_closes_at timestamptz;

comment on column public.events.vote_opens_at is
  'When online votes start counting toward this night''s score. Default Friday 12:00 Denver before the night.';
comment on column public.events.vote_closes_at is
  'When online votes stop counting toward this night''s score. Default Monday 12:00 Denver before the night.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_vote_window_order') then
    alter table public.events
      add constraint events_vote_window_order
      check (vote_opens_at is null or vote_closes_at is null or vote_closes_at > vote_opens_at);
  end if;
end $$;

-- ------------------------------------------------------------ 2. seasons

-- 0037 added events.season but filled nothing in, and the live (pre-rounds)
-- code never writes it. Same rule the email audiences use: a night on or after
-- the first Season 2 entry is Season 2, anything earlier is Season 1. Only
-- nights with no season yet are touched, so this can run again later to catch
-- nights added in between.
update public.events e
   set season = case
     when e.starts_at >= (select min(s.created_at) from public.signups s where s.season = 2) then 2
     else 1
   end
 where e.season is null;

-- One night per scored round or final. The cut and the save limit are per
-- night, so a scored round shared by two nights would let each night take its
-- own top N and its own saves; a second night of the same stage gets its own
-- round. Draw nights are different: they have no cut and no saves, and every
-- draw night of the season shares the one "Draw nights" round.
--
-- A partial unique index can't see the round's kind (it lives on
-- season_rounds), so the rule is enforced by events_round_guard below, under a
-- per-round lock so two saves at once can't both get through. An earlier draft
-- of this file used a unique index on every round; drop it if it was made.
drop index if exists public.events_one_night_per_round;

-- A round only on a night of its own season; a scored round or final on one
-- night only; and a night's round can't be swapped once it has scores or is
-- published.
create or replace function public.events_round_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  r_season integer;
  r_kind text;
  v_other text;
begin
  if new.round_id is not null then
    -- Same lock as season_rounds_rules_lock takes when a round's kind
    -- changes, so "is anyone else on this round?" can't race.
    perform pg_advisory_xact_lock(hashtext('events_one_night_per_round'), hashtext(new.round_id::text));
    select sr.season, sr.kind into r_season, r_kind from public.season_rounds sr where sr.id = new.round_id;
    if r_season is null or new.season is distinct from r_season then
      raise exception 'A night can only use a round from its own season.'
        using errcode = 'check_violation';
    end if;
    if r_kind in ('scored', 'final') then
      select e.label into v_other
        from public.events e
       where e.round_id = new.round_id
         and e.id is distinct from new.id
       limit 1;
      if v_other is not null then
        raise exception '“%” already uses this round. A scored round or final is for one night only: add another round in Season setup for a second night.', v_other
          using errcode = 'check_violation';
      end if;
    end if;
  end if;

  if tg_op = 'UPDATE'
     and old.round_id is not null
     and (new.round_id is distinct from old.round_id or new.season is distinct from old.season) then
    if old.results_published_at is not null then
      raise exception 'This night''s results are published. Unpublish them before changing its round.'
        using errcode = 'check_violation';
    end if;
    if exists (
      select 1 from public.round_scores rs
       where rs.event_id = old.id
         and (rs.judge_1 is not null or rs.judge_2 is not null or rs.judge_3 is not null
              or rs.judge_4 is not null or rs.judge_5 is not null or rs.crowd is not null
              or rs.votes is not null or rs.advanced is not null)
    ) then
      raise exception 'This night already has scores, so its round can''t change.'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists events_round_guard on public.events;
create trigger events_round_guard
  before insert or update of round_id, season on public.events
  for each row execute function public.events_round_guard();

-- --------------------------------------------------------------- 3. saves

-- Bring any existing rounds into line before the rule is enforced.
update public.season_rounds set saves_max = 0 where kind in ('draw', 'final') and saves_max <> 0;
update public.season_rounds set saves_max = 3 where saves_max > 3;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'season_rounds_saves_rule') then
    alter table public.season_rounds
      add constraint season_rounds_saves_rule
      check (saves_max between 0 and 3 and (kind = 'scored' or saves_max = 0));
  end if;
end $$;

-- ------------------------------------------------------ 4. rules lock

create or replace function public.season_rounds_rules_lock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_nights integer;
begin
  -- A round several draw nights share can't become a scored round or final,
  -- which are one night each (see events_round_guard, same lock).
  if new.kind is distinct from old.kind and new.kind in ('scored', 'final') then
    perform pg_advisory_xact_lock(hashtext('events_one_night_per_round'), hashtext(old.id::text));
    select count(*) into v_nights from public.events where round_id = old.id;
    if v_nights > 1 then
      raise exception '% nights use this round. A scored round or final is for one night only: give the others a different round first.', v_nights
        using errcode = 'check_violation';
    end if;
  end if;

  if (new.season, new.kind, new.judges, new.judge_max, new.crowd_max, new.vote_points_max,
      new.advance_mode, new.advance_count, new.min_score, new.saves_max)
     is distinct from
     (old.season, old.kind, old.judges, old.judge_max, old.crowd_max, old.vote_points_max,
      old.advance_mode, old.advance_count, old.min_score, old.saves_max)
     and exists (
       select 1
         from public.events e
         join public.round_scores rs on rs.event_id = e.id
        where e.round_id = old.id
          and (rs.judge_1 is not null or rs.judge_2 is not null or rs.judge_3 is not null
               or rs.judge_4 is not null or rs.judge_5 is not null or rs.crowd is not null
               or rs.votes is not null or rs.advanced is not null)
     ) then
    raise exception 'A night using this round already has scores, so its scoring rules are locked. You can still change the name and the note.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists season_rounds_rules_lock on public.season_rounds;
create trigger season_rounds_rules_lock
  before update on public.season_rounds
  for each row execute function public.season_rounds_rules_lock();

-- --------------------------------------------- 5. one-transaction steps

-- Every change to a score row moves updated_at, so the cut can tell whether
-- the sheet it ranked is still the sheet in the database.
create or replace function public.round_scores_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists round_scores_touch on public.round_scores;
create trigger round_scores_touch
  before update on public.round_scores
  for each row execute function public.round_scores_touch();

/**
 * Locks a night (SELECT ... FOR UPDATE on its events row) and checks it is a
 * scored night of p_season whose line-up is all p_season DJs. Returns its
 * round. Every step below starts here, so two presses on one night queue up
 * instead of interleaving.
 */
create or replace function public.round_lock_night(p_event uuid, p_season integer)
returns public.season_rounds
language plpgsql
security definer
set search_path = public
as $$
declare
  ev public.events;
  rd public.season_rounds;
begin
  select * into ev from public.events where id = p_event for update;
  if not found then
    raise exception 'That night doesn''t exist any more.';
  end if;
  if ev.season is distinct from p_season then
    raise exception 'That night isn''t part of Season %, so it can''t be run from here.', p_season;
  end if;
  if ev.round_id is null then
    raise exception 'That night has no round. Give it one in the Calendar.';
  end if;
  select * into rd from public.season_rounds where id = ev.round_id;
  if not found or rd.season <> p_season then
    raise exception 'That night''s round isn''t a Season % round.', p_season;
  end if;
  if rd.kind = 'draw' then
    raise exception 'Draw nights aren''t scored.';
  end if;
  if exists (
    select 1 from public.round_scores rs
      join public.djs d on d.id = rs.dj_id
     where rs.event_id = p_event and d.season is distinct from p_season
  ) then
    raise exception 'Someone on this line-up isn''t a Season % DJ. Remove them first.', p_season;
  end if;
  return rd;
end;
$$;

/**
 * Call the cut. p_through is who goes through, decided by the admin's ranking
 * (src/lib/rounds.ts); p_seen is the sheet it ranked, as
 * [{"dj_id": ..., "updated_at": ...}]. If any row changed, was added or was
 * removed since, nothing is written.
 */
create or replace function public.round_call_cut(
  p_event uuid,
  p_season integer,
  p_through uuid[],
  p_seen jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rd public.season_rounds;
  v_rows integer;
  v_through integer;
begin
  rd := public.round_lock_night(p_event, p_season);
  if (select results_published_at from public.events where id = p_event) is not null then
    raise exception 'This night is published. Unpublish it first to change anything.';
  end if;
  if exists (select 1 from public.round_scores where event_id = p_event and advanced is not null) then
    raise exception 'The cut is already called.';
  end if;
  select count(*) into v_rows from public.round_scores where event_id = p_event;
  if v_rows = 0 then
    raise exception 'Nobody is on the line-up.';
  end if;
  if exists (
    select 1
      from (select dj_id, updated_at from public.round_scores where event_id = p_event) rs
      full join (
        select (x->>'dj_id')::uuid as dj_id, (x->>'updated_at')::timestamptz as updated_at
          from jsonb_array_elements(coalesce(p_seen, '[]'::jsonb)) x
      ) seen on seen.dj_id = rs.dj_id
     where rs.dj_id is null or seen.dj_id is null or rs.updated_at is distinct from seen.updated_at
  ) then
    raise exception 'Something on the sheet changed while you were deciding (a score, a check-in or the line-up). Have another look, then call the cut again.';
  end if;
  if exists (
    select 1 from public.round_scores
     where event_id = p_event and arrived_at is null and not coalesce(no_show, false)
  ) then
    raise exception 'Check everyone in, or mark them a no-show, before calling the cut.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_through, '{}'::uuid[])) t(dj_id)
     where not exists (
       select 1 from public.round_scores rs
        where rs.event_id = p_event and rs.dj_id = t.dj_id
          and rs.arrived_at is not null and not coalesce(rs.no_show, false)
     )
  ) then
    raise exception 'Only DJs who played tonight can go through.';
  end if;

  update public.round_scores
     set advanced = (dj_id = any(coalesce(p_through, '{}'::uuid[]))),
         saved = false
   where event_id = p_event;
  get diagnostics v_rows = row_count;
  v_through := cardinality(coalesce(p_through, '{}'::uuid[]));
  return jsonb_build_object('through', v_through, 'below', v_rows - v_through);
end;
$$;

/** Clear the call (and every save with it). Refused once published. */
create or replace function public.round_clear_cut(p_event uuid, p_season integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rd public.season_rounds;
begin
  rd := public.round_lock_night(p_event, p_season);
  if (select results_published_at from public.events where id = p_event) is not null then
    raise exception 'This night is published. Unpublish it first to change anything.';
  end if;
  update public.round_scores set advanced = null, saved = false where event_id = p_event;
end;
$$;

/**
 * Save a DJ who missed the cut, or undo a save. The limit is checked with the
 * night locked, so two phones can't each use "the last" save.
 */
create or replace function public.round_set_save(
  p_event uuid,
  p_season integer,
  p_dj uuid,
  p_on boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  rd public.season_rounds;
  r public.round_scores;
  v_allowed integer;
  v_used integer;
  v_name text;
begin
  rd := public.round_lock_night(p_event, p_season);
  if (select results_published_at from public.events where id = p_event) is not null then
    raise exception 'This night is published. Unpublish it first to change anything.';
  end if;
  select * into r from public.round_scores where event_id = p_event and dj_id = p_dj for update;
  if not found then
    raise exception 'That DJ isn''t on the line-up.';
  end if;
  select stage_name into v_name from public.djs where id = p_dj;

  if not p_on then
    if not r.saved then
      raise exception '% isn''t saved.', v_name;
    end if;
    update public.round_scores set saved = false where id = r.id;
    return;
  end if;

  v_allowed := case when rd.kind = 'scored' then least(greatest(rd.saves_max, 0), 3) else 0 end;
  if v_allowed = 0 then
    raise exception 'This round has no saves.';
  end if;
  if r.advanced is null then
    raise exception 'Call the cut before using saves.';
  end if;
  if r.advanced then
    raise exception '% is already through.', v_name;
  end if;
  if r.arrived_at is null or coalesce(r.no_show, false) then
    raise exception '% didn''t play tonight, so can''t be saved.', v_name;
  end if;
  if r.saved then
    raise exception '% is already saved.', v_name;
  end if;
  select count(*) into v_used from public.round_scores where event_id = p_event and saved;
  if v_used >= v_allowed then
    raise exception 'All % saves are used. Undo one to save somebody else.', v_allowed;
  end if;
  update public.round_scores set saved = true where id = r.id;
end;
$$;

/**
 * Publish: results go public and DJs who are out (below the line, not saved,
 * no-shows included) are marked eliminated, all in one transaction. Only DJs
 * still 'active' are changed, and each one's previous status is kept in
 * prior_status so Unpublish can put back exactly what this changed.
 */
create or replace function public.round_publish(p_event uuid, p_season integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rd public.season_rounds;
  v_now timestamptz := now();
  v_allowed integer;
  v_out uuid[];
  v_saved uuid[];
begin
  rd := public.round_lock_night(p_event, p_season);
  if (select results_published_at from public.events where id = p_event) is not null then
    raise exception 'Already published.';
  end if;
  if not exists (select 1 from public.round_scores where event_id = p_event) then
    raise exception 'Nobody is on the line-up.';
  end if;
  if exists (select 1 from public.round_scores where event_id = p_event and advanced is null) then
    raise exception 'Call the cut before publishing.';
  end if;
  v_allowed := case when rd.kind = 'scored' then least(greatest(rd.saves_max, 0), 3) else 0 end;
  if (select count(*) from public.round_scores where event_id = p_event and saved) > v_allowed then
    raise exception 'More saves are marked than this round allows. Undo one first.';
  end if;
  if exists (
    select 1 from public.round_scores
     where event_id = p_event and saved
       and (advanced or arrived_at is null or coalesce(no_show, false))
  ) then
    raise exception 'A save is marked on somebody who can''t be saved. Clear the call and redo it.';
  end if;

  -- Lock the DJs this night can change before reading their status.
  perform 1 from public.djs d
    join public.round_scores rs on rs.dj_id = d.id
   where rs.event_id = p_event
     for update of d;

  update public.round_scores set prior_status = null where event_id = p_event;

  update public.round_scores rs
     set prior_status = d.status::text
    from public.djs d
   where rs.event_id = p_event
     and d.id = rs.dj_id
     and rs.advanced = false
     and not rs.saved
     and d.status = 'active';

  with changed as (
    update public.djs d
       set status = 'eliminated'
      from public.round_scores rs
     where rs.event_id = p_event
       and rs.dj_id = d.id
       and rs.prior_status is not null
       and d.status = 'active'
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_out from changed;

  update public.round_scores
     set published_at = v_now,
         saved_published_at = case when saved then v_now else null end
   where event_id = p_event;

  select coalesce(array_agg(dj_id), '{}') into v_saved
    from public.round_scores where event_id = p_event and saved;

  update public.events set results_published_at = v_now where id = p_event;

  return jsonb_build_object('eliminated', to_jsonb(v_out), 'saved', to_jsonb(v_saved), 'published_at', v_now);
end;
$$;

/**
 * Unpublish: results go private, and every DJ this night's publish marked out
 * goes back to the status they had, but only where they are still
 * 'eliminated'. A DJ whose status somebody changed since (withdrawn, say) is
 * left as they are and reported. Refused while a later night of the season is
 * published, because that night was decided with these DJs out.
 */
create or replace function public.round_unpublish(p_event uuid, p_season integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rd public.season_rounds;
  v_starts timestamptz;
  v_later text;
  v_restored uuid[];
  v_left uuid[];
begin
  rd := public.round_lock_night(p_event, p_season);
  if (select results_published_at from public.events where id = p_event) is null then
    raise exception 'This night isn''t published.';
  end if;
  select starts_at into v_starts from public.events where id = p_event;
  select e.label into v_later
    from public.events e
   where e.season = p_season
     and e.id <> p_event
     and e.results_published_at is not null
     and e.starts_at > v_starts
   order by e.starts_at
   limit 1;
  if v_later is not null then
    raise exception '“%” is published, and it came after this night. Unpublish that one first.', v_later;
  end if;

  perform 1 from public.djs d
    join public.round_scores rs on rs.dj_id = d.id
   where rs.event_id = p_event
     for update of d;

  select coalesce(array_agg(rs.dj_id), '{}') into v_left
    from public.round_scores rs
    join public.djs d on d.id = rs.dj_id
   where rs.event_id = p_event
     and rs.prior_status is not null
     and d.status <> 'eliminated';

  with restored as (
    update public.djs d
       set status = rs.prior_status::public.dj_status
      from public.round_scores rs
     where rs.event_id = p_event
       and rs.dj_id = d.id
       and rs.prior_status is not null
       and d.status = 'eliminated'
    returning d.id
  )
  select coalesce(array_agg(id), '{}') into v_restored from restored;

  update public.round_scores
     set prior_status = null,
         published_at = null,
         saved_published_at = null
   where event_id = p_event;

  update public.events set results_published_at = null where id = p_event;

  return jsonb_build_object('restored', to_jsonb(v_restored), 'left_alone', to_jsonb(v_left));
end;
$$;

/**
 * Set a night's voting window, and give the same window to the DJs on that
 * night's line-up (still active, this season) so the public site and the vote
 * trigger (enforce_voting_window) agree with what Count votes will count.
 * Nobody else is touched: with no line-up yet, only the night's window is
 * set, and each DJ gets it when they are added to the line-up (Run the night
 * does that). Any frozen vote counts are cleared, since they were counted for
 * the old window. Returns {"djs": how many DJs were changed, "lineup": how
 * many are on the line-up}.
 */
create or replace function public.round_set_vote_window(
  p_event uuid,
  p_season integer,
  p_opens timestamptz,
  p_closes timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rd public.season_rounds;
  v_djs integer := 0;
  v_lineup integer;
begin
  rd := public.round_lock_night(p_event, p_season);
  if p_opens is null or p_closes is null or p_closes <= p_opens then
    raise exception 'Voting has to close after it opens.';
  end if;
  if (select results_published_at from public.events where id = p_event) is not null then
    raise exception 'This night is published. Unpublish it first to change anything.';
  end if;
  if exists (select 1 from public.round_scores where event_id = p_event and advanced is not null) then
    raise exception 'The cut has been called. Press “Clear the call” first to change this.';
  end if;

  update public.events
     set vote_opens_at = p_opens, vote_closes_at = p_closes
   where id = p_event;

  select count(*) into v_lineup from public.round_scores where event_id = p_event;
  if v_lineup > 0 then
    update public.djs d
       set voting_opens_at = p_opens, voting_closes_at = p_closes
      from public.round_scores rs
     where rs.event_id = p_event
       and rs.dj_id = d.id
       and d.status = 'active'
       and d.season = p_season;
    get diagnostics v_djs = row_count;
  end if;

  update public.round_scores
     set votes = null, vote_points = null
   where event_id = p_event
     and (votes is not null or vote_points is not null);

  return jsonb_build_object('djs', v_djs, 'lineup', v_lineup);
end;
$$;

/**
 * "Start from the standard format", once. The advisory lock makes a double
 * press (or two owners at once) queue, and the second finds rounds already
 * there and is refused instead of inserting a second copy.
 */
create or replace function public.seed_season_rounds(p_season integer, p_rounds jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('season_rounds_seed'), p_season);
  if exists (select 1 from public.season_rounds where season = p_season) then
    raise exception 'This season already has rounds. Edit them below instead.';
  end if;
  insert into public.season_rounds
    (season, position, name, kind, judges, judge_max, crowd_max, vote_points_max,
     advance_mode, advance_count, min_score, saves_max, notes)
  select p_season,
         x.ord::integer,
         x.r->>'name',
         x.r->>'kind',
         (x.r->>'judges')::integer,
         (x.r->>'judge_max')::integer,
         coalesce((x.r->>'crowd_max')::integer, 0),
         coalesce((x.r->>'vote_points_max')::integer, 0),
         x.r->>'advance_mode',
         (x.r->>'advance_count')::integer,
         (x.r->>'min_score')::numeric,
         coalesce((x.r->>'saves_max')::integer, 0),
         x.r->>'notes'
    from jsonb_array_elements(p_rounds) with ordinality as x(r, ord);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Service role only. Supabase grants EXECUTE on new public functions to anon
-- and authenticated by default, so that is taken away explicitly.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.round_lock_night(uuid, integer)',
    'public.round_call_cut(uuid, integer, uuid[], jsonb)',
    'public.round_clear_cut(uuid, integer)',
    'public.round_set_save(uuid, integer, uuid, boolean)',
    'public.round_publish(uuid, integer)',
    'public.round_unpublish(uuid, integer)',
    'public.round_set_vote_window(uuid, integer, timestamptz, timestamptz)',
    'public.seed_season_rounds(integer, jsonb)',
    'public.events_round_guard()',
    'public.season_rounds_rules_lock()',
    'public.round_scores_touch()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ------------------------------------------ 6. public_round_scores view

-- Season 1's public score view. It totals three judges plus guests at two
-- points each, which is wrong for any Season 2 night (up to five judges,
-- vote points, no door count), and a Season 2 publish stamps published_at,
-- which is all this view checks. Limited to Season 1 nights that aren't run
-- by a round. Same columns, same grants; the view's existing options (for
-- example security_invoker) are read first and put back after, so its
-- security settings don't change.
do $$
declare
  opts text[];
begin
  select c.reloptions into opts
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'public_round_scores';

  execute $view$
    create or replace view public.public_round_scores as
    select
      rs.event_id,
      rs.dj_id,
      e.label            as event_label,
      e.starts_at        as event_starts_at,
      rs.judge_1,
      rs.judge_2,
      rs.judge_3,
      rs.crowd,
      coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
        + coalesce(rs.crowd, 0) as judges_total,
      rs.guests,
      coalesce(rs.guests, 0) * 2 as door_points,
      coalesce(rs.judge_1, 0) + coalesce(rs.judge_2, 0) + coalesce(rs.judge_3, 0)
        + coalesce(rs.crowd, 0) + (coalesce(rs.guests, 0) * 2) as total,
      rs.published_at
    from public.round_scores rs
    join public.events e on e.id = rs.event_id
    where rs.published_at is not null
      and coalesce(e.season, 1) = 1
      and e.round_id is null
  $view$;

  if opts is not null and cardinality(opts) > 0 then
    execute format('alter view public.public_round_scores set (%s)', array_to_string(opts, ', '));
  end if;
end $$;

grant select on public.public_round_scores to anon, authenticated;
