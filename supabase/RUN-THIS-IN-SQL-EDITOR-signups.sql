-- Pre-sign-ups, and the agreement each one signs.
--
-- The format changed: DJs now enter before the night rather than on it, and the
-- Wednesday draw picks from everyone who entered. So an entry is not a DJ. It
-- is an application that may never be drawn, and most of them won't be — which
-- is exactly why they are kept apart from `djs` rather than added there as
-- drafts. `djs` is the board the public sees; this is the hat the names come
-- out of. Promotion is a deliberate act by staff, not a status flag someone
-- could flip by accident.
--
-- ON THE SIGNATURE
--
-- This has to stand up if a competitor later disputes that they agreed. Under
-- the federal E-SIGN Act an electronic signature is "a sound, symbol, or
-- process attached to or logically associated with a record and executed or
-- adopted by a person with the intent to sign". Two things make that hold: the
-- signer must intend to sign, and you must be able to show *what* they signed.
--
-- So this table stores more than a ticked box:
--
--   * the typed name, which is the signature itself — the act of typing your
--     own name under a statement is the "symbol executed with intent";
--   * the exact terms text they were shown, copied in full at the moment of
--     signing. Not a version number pointing at a document that can later be
--     edited — the words themselves. If the agreement is reworded next season,
--     every earlier signature still carries the wording it was given.
--   * a SHA-256 of that text, so tampering with the stored copy is detectable;
--   * when, from what address, and in what browser.
--
-- None of it is a substitute for legal advice on the terms themselves. It is
-- the evidence that a specific person adopted a specific document.

create type public.signup_status as enum (
  'pending',    -- entered, waiting on a draw
  'drawn',      -- pulled out of the hat, now on the board
  'declined',   -- withdrew, or no-showed the night they were drawn
  'duplicate'   -- same person, entered twice
);

create table public.signups (
  id             uuid primary key default gen_random_uuid(),

  -- Who they are.
  stage_name     text not null check (char_length(trim(stage_name)) between 1 and 80),
  real_name      text not null check (char_length(trim(real_name)) between 1 and 120),
  email          citext not null,
  phone          text,
  city           text not null default 'Denver',

  -- How they sound. Three keywords, no more — a long list says nothing, and the
  -- cap is enforced here rather than only in the form so it holds however the
  -- row arrives.
  genres         text[] not null default '{}'
                 check (array_length(genres, 1) is null or array_length(genres, 1) <= 3),
  bio_short      text check (char_length(bio_short) <= 280),

  -- Where to find them. Free-form keys so a platform nobody uses yet doesn't
  -- need a migration; the form writes website, instagram, soundcloud, youtube,
  -- twitch, tiktok, spotify.
  links          jsonb not null default '{}'::jsonb,

  -- Their photo, in the public signup bucket. Uploaded by the applicant, so it
  -- is never shown anywhere public until staff have looked at it.
  photo_url      text,

  -- ---- the signature -------------------------------------------------------
  -- Typed by the signer. This is the signature, not a name field: it is
  -- compared against `real_name` in the form, and stored separately so the
  -- comparison stays visible afterwards.
  signature_name text not null check (char_length(trim(signature_name)) between 2 and 120),
  -- The full text of what they agreed to, as shown to them.
  terms_text     text not null check (char_length(terms_text) > 200),
  -- SHA-256 of `terms_text`, hex. Lets a mismatch be spotted without re-reading
  -- every stored copy.
  terms_hash     text not null check (terms_hash ~ '^[0-9a-f]{64}$'),
  terms_version  text not null,
  signed_at      timestamptz not null default now(),
  signed_ip      inet,
  signed_agent   text,

  -- ---- the draw ------------------------------------------------------------
  status         public.signup_status not null default 'pending',
  -- Which night they were drawn for, and which DJ row they became.
  drawn_event_id uuid references public.events(id) on delete set null,
  dj_id          uuid references public.djs(id) on delete set null,
  drawn_at       timestamptz,
  -- Staff notes. Never public.
  notes          text,

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- One entry per person. A second attempt should update the first rather than
-- quietly stacking duplicates in the hat and doubling someone's odds.
create unique index signups_email_key on public.signups (email);

create index signups_status_idx on public.signups (status, created_at desc);

comment on table public.signups is
  'Pre-sign-ups for the Wednesday draw, with the signed agreement. Staff-only.';
comment on column public.signups.terms_text is
  'The agreement exactly as shown to this signer. Never rewrite in place.';

-- ---------------------------------------------------------------- row security
alter table public.signups enable row level security;

-- Anyone may enter. Nobody may read.
--
-- Applications contain a real name, an email, a phone number and a signature —
-- an anon read policy here would publish the entire entrant list. So there is
-- an insert policy and no select policy for anon at all: the form writes, and
-- only staff can look. The insert is further narrowed to rows that arrive in
-- the un-drawn state, so a crafted request cannot post itself onto the board.
create policy "anyone may enter"
  on public.signups for insert
  to anon, authenticated
  with check (
    status = 'pending'
    and dj_id is null
    and drawn_event_id is null
    and drawn_at is null
  );

create policy "staff read signups"
  on public.signups for select
  using (public.is_admin());

create policy "staff update signups"
  on public.signups for update
  using (public.is_admin())
  with check (public.is_admin());

create policy "superadmin deletes signups"
  on public.signups for delete
  using (public.is_superadmin());

-- Keep updated_at honest, the same way every other table here does.
create trigger signups_touch before update on public.signups
  for each row execute function public.touch_updated_at();
-- Points: the door count, and the judges.
--
-- Two things now feed a competitor's standing that are not votes — guests who
-- give their name at the door, and judges' bonus points in the knockout rounds.
-- Both are recorded here, and neither is written into the vote tables.
--
-- WHY THEY ARE NOT VOTES
--
-- The site has promised, publicly and in the agreement, that final vote counts
-- will be published at the end. If a door count were stored as votes, that
-- published number would no longer be the number of people who voted, and the
-- transparency promise would quietly become false. So votes stay votes, points
-- stay points, and the ranking is the sum of the two. All three numbers can be
-- shown, which is a better answer than one number nobody can decompose.
--
-- WHY A LEDGER, NOT A TALLY COLUMN
--
-- A single `points` column on `djs` cannot answer "why does this DJ have 84
-- points?" — and that question will be asked, on a loud night, by someone who
-- counted their own friends coming through the door. Every award is a row with
-- who entered it, when, which night, and how many guests it represents. A
-- miscount is corrected by voiding the row, not by editing a total, so the
-- history of the correction survives.

create type public.point_kind as enum (
  'door',   -- guests who named this DJ at the door
  'judge',  -- a judge's award in a knockout round
  'bonus',  -- anything else the organizers announce
  'penalty' -- deductions, so the ledger can go both ways
);

create table public.dj_points (
  id           uuid primary key default gen_random_uuid(),
  dj_id        uuid not null references public.djs(id) on delete cascade,
  event_id     uuid references public.events(id) on delete set null,
  kind         public.point_kind not null,

  -- How many guests this row represents, for door rows. Kept alongside the
  -- points rather than derived from them: the rate per guest is set by the
  -- organizers and may change between rounds, so a row from week 2 must still
  -- say what it meant at the time.
  guests       integer check (guests is null or guests >= 0),
  points       integer not null,

  -- Why. Required for anything a competitor could dispute.
  note         text,

  -- Corrections void rather than delete, so a disputed count keeps its history.
  voided_at    timestamptz,
  voided_by    uuid references auth.users(id) on delete set null,
  void_reason  text,

  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index dj_points_dj_idx on public.dj_points (dj_id) where voided_at is null;
create index dj_points_event_idx on public.dj_points (event_id, created_at desc);

comment on table public.dj_points is
  'Door counts and judge awards. Never votes — see the 0007 header.';

alter table public.dj_points enable row level security;

create policy "staff read points"
  on public.dj_points for select using (public.is_admin());
create policy "staff add points"
  on public.dj_points for insert to authenticated with check (public.is_admin());
create policy "staff void points"
  on public.dj_points for update using (public.is_admin()) with check (public.is_admin());
create policy "superadmin deletes points"
  on public.dj_points for delete using (public.is_superadmin());

-- The rate per guest lives in settings, which is a single-row table of columns
-- rather than a key/value store — so it is a column, and changing it between
-- rounds is one update in one place.
alter table public.settings
  add column if not exists points_per_guest integer not null default 2;

-- ---------------------------------------------------------------- standings
--
-- Rebuilt so ranking follows the combined score while the two components stay
-- separately visible. Every column the old view exposed is kept exactly as it
-- was — the site selects them by name — and the new ones are added on the end,
-- so nothing that reads this view has to change.
--
-- `total_votes` still means votes, and only votes. That is the number the site
-- promised to publish, so it keeps its meaning; `point_total` and `score` sit
-- beside it rather than being folded into it.

create or replace view public.standings
with (security_invoker = false)
as
select
  d.id,
  d.slug,
  d.stage_name,
  d.city,
  d.genres,
  d.photo_url,
  d.ladder_rank,
  rank() over (
    order by
      (coalesce(t.total_votes, 0) + coalesce(p.point_total, 0)) desc,
      d.stage_name asc
  ) as vote_rank,
  case when s.tally_visibility = 'public' then coalesce(t.total_votes, 0) end as total_votes,
  case when s.tally_visibility = 'public' then coalesce(
         case when t.today_date = public.denver_today() then t.today_votes else 0 end, 0)
  end as today_votes,
  s.tally_visibility,
  -- New. Points are not hidden behind tally_visibility: the rank has always
  -- been public, and a door count is something the room can see happening.
  coalesce(p.point_total, 0)::bigint as point_total,
  (coalesce(t.total_votes, 0) + coalesce(p.point_total, 0))::bigint as score
from public.djs d
left join public.vote_tallies t on t.dj_id = d.id
left join (
  select dj_id, sum(points)::bigint as point_total
  from public.dj_points
  where voided_at is null
  group by dj_id
) p on p.dj_id = d.id
cross join public.settings s
where d.status = 'active';

grant select on public.standings to anon, authenticated;
-- The 72-hour window.
--
-- A competitor's voting opens when staff put them on the board for their night,
-- and closes at midnight Denver time three days later. Everyone gets the same
-- window whichever week they were drawn, which is the whole point: without it, a
-- week-1 competitor would be collecting votes for ten weeks while a week-4
-- competitor collected them for seven.
--
-- WHY IT CLOSES AT MIDNIGHT AND NOT 72 HOURS TO THE MINUTE
--
-- Sets do not start on time. If the window ran exactly 72 hours from the moment
-- staff hit the toggle, two competitors on the same night would get different
-- deadlines because one was switched on while the other was still setting up,
-- and every one of those differences is an argument. Closing at the end of the
-- third day gives everyone on a night the identical deadline, and it is a
-- deadline you can say out loud: "midnight Saturday".
--
-- Denver time, not UTC. Midnight here means midnight in the room.

alter table public.djs
  add column if not exists voting_opens_at  timestamptz,
  add column if not exists voting_closes_at timestamptz;

comment on column public.djs.voting_opens_at is
  'Set when the DJ is switched on for their night. Null means never opened.';
comment on column public.djs.voting_closes_at is
  'Midnight Denver, three days after the night. See the 0008 header.';

-- How many days a window runs. A column rather than a constant because the
-- organizers have reserved the right to change the format between rounds, and
-- "72 hours" is a rule that will be re-argued.
alter table public.settings
  add column if not exists voting_window_days integer not null default 3;

/**
 * When voting closes for a night that opened at `opened`.
 *
 * Takes the Denver calendar date of the opening moment, adds the window, and
 * returns the following midnight — so a Wednesday night set closes at midnight
 * at the end of Saturday.
 */
create or replace function public.voting_close_for(opened timestamptz)
returns timestamptz
language sql
stable
as $$
  select (
    ((opened at time zone 'America/Denver')::date
      + ((select voting_window_days from public.settings) + 1))::timestamp
  ) at time zone 'America/Denver';
$$;

/**
 * Opens a competitor's window. Idempotent: called twice, the deadline does not
 * move, because a staff member toggling someone off and on again to fix a typo
 * must not hand them another three days.
 */
create or replace function public.open_voting_for(dj uuid, at_time timestamptz default now())
returns void
language sql
security definer
set search_path = public
as $$
  update public.djs
     set voting_opens_at  = at_time,
         voting_closes_at = public.voting_close_for(at_time)
   where id = dj
     and voting_opens_at is null;
$$;

revoke all on function public.open_voting_for(uuid, timestamptz) from anon;

/** Is this competitor inside their window right now? */
create or replace function public.dj_voting_open(dj uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select d.voting_opens_at is not null
        and now() >= d.voting_opens_at
        and now() <  d.voting_closes_at
       from public.djs d
      where d.id = dj),
    false)
    -- The global switch still wins. A closed competition closes every window.
    and coalesce((select voting_open from public.settings), false);
$$;

-- Enforced in the database, not only in the action that writes the vote. The
-- window is the fairness guarantee the agreement makes, so it should not be
-- possible to vote outside it by any route.
--
-- A trigger, not a CHECK constraint: a CHECK is only allowed to depend on the
-- row it is checking, and this depends on two other tables. Postgres will let
-- you put a function call in a CHECK, but it is re-evaluated on every future
-- table rewrite, which would retroactively invalidate old votes the moment a
-- window closed.

create or replace function public.enforce_voting_window()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.dj_voting_open(new.dj_id) then
    raise exception 'Voting for this DJ is not open.'
      using errcode = 'check_violation',
            hint = 'Their 72-hour window has not opened yet, or has closed.';
  end if;
  return new;
end;
$$;

create trigger votes_within_window
  before insert on public.votes
  for each row execute function public.enforce_voting_window();
