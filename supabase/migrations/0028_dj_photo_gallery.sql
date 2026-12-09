-- More than two photographs per competitor.
--
-- A DJ had exactly two slots: `press_photo_url` for the venue's shot and
-- `photo_url` for their own. Assigning a second venue photo overwrote the
-- first, so the only way to add one was to lose one — and by the challenger
-- rounds a competitor has been shot on three separate nights.
--
-- Photographs now live in a table, one row each, and nothing overwrites
-- anything. Which one leads is a separate decision recorded on the DJ, so the
-- newest can lead by default and staff can change their mind later without
-- touching the files.

create table if not exists public.dj_photos (
  id uuid primary key default gen_random_uuid(),
  dj_id uuid not null references public.djs(id) on delete cascade,

  -- The private original in the same `press:` form the pool and the old column
  -- use, or a plain URL for a photograph hosted elsewhere. Assigning stays a
  -- copy of a string; no file is ever moved.
  ref text not null,

  -- Where it came from, which decides whether it gets the watermark. The
  -- venue's own shots are marked; a competitor's upload is theirs and is
  -- served untouched.
  source text not null default 'venue' check (source in ('venue', 'own')),

  -- What the camera called it, kept so a manager can match a preview against
  -- the folder they were sent.
  source_name text,

  created_at timestamptz not null default now(),
  created_by text,

  -- The same file cannot be attached to one competitor twice, which is the
  -- commonest way a gallery fills up with duplicates.
  unique (dj_id, ref)
);

create index if not exists dj_photos_dj_idx on public.dj_photos (dj_id, created_at desc);

-- Which photograph leads.
--
-- Held on the DJ rather than as a flag on the photo, so there is exactly one
-- and it cannot drift into two rows both claiming to be the default. Null
-- means "the newest", which is what a competitor who has never been curated
-- should show.
alter table public.djs
  add column if not exists default_photo_id uuid
    references public.dj_photos(id) on delete set null;

-- Everything already attached becomes a row, without losing the distinction
-- between the venue's shot and the competitor's own.
insert into public.dj_photos (dj_id, ref, source, created_by)
select id, press_photo_url, 'venue', 'migrated'
from public.djs
where press_photo_url is not null
on conflict (dj_id, ref) do nothing;

insert into public.dj_photos (dj_id, ref, source, created_by)
select id, photo_url, 'own', 'migrated'
from public.djs
where photo_url is not null
on conflict (dj_id, ref) do nothing;

-- The venue's shot keeps leading for everyone who already has one, because
-- that is what their profile and every link already sent shows today. Changing
-- what a published page displays is a decision for staff, not a migration.
update public.djs d
set default_photo_id = p.id
from public.dj_photos p
where p.dj_id = d.id
  and p.ref = d.press_photo_url
  and d.default_photo_id is null;

update public.djs d
set default_photo_id = p.id
from public.dj_photos p
where p.dj_id = d.id
  and p.ref = d.photo_url
  and d.press_photo_url is null
  and d.default_photo_id is null;

alter table public.dj_photos enable row level security;

drop policy if exists "dj photos are staff only" on public.dj_photos;
create policy "dj photos are staff only"
  on public.dj_photos for all
  using (false)
  with check (false);
