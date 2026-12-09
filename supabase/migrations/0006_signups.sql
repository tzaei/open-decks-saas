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
