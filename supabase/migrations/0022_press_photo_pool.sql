-- Photographs that exist before anyone knows whose they are.
--
-- Week one's shots arrived already named, so they went straight onto the DJs.
-- Week two's did not: eighteen files off a camera roll, and the person who can
-- tell BBYROSE from ViaLOBO is a manager who was in the room, not whoever is
-- at a keyboard. Uploading them by guesswork puts the wrong face on a
-- competitor's page, which is worse than having no photograph at all.
--
-- So the upload and the naming come apart. Files land here first, watermarked
-- and viewable but attached to nobody, and a manager assigns each one from the
-- admin panel. Assigning is the only thing that writes `djs.press_photo_url`.
create table if not exists public.press_photo_pool (
  id uuid primary key default gen_random_uuid(),

  -- The private original, in the same `press:` form `djs.press_photo_url`
  -- uses, so assigning is a copy of this string and nothing has to be moved.
  original_ref text not null unique,

  -- What the camera called it, kept so a manager can match a preview against
  -- the folder they were sent.
  source_name text,

  uploaded_at timestamptz not null default now(),
  uploaded_by text,

  -- Null until somebody says whose it is.
  assigned_dj_id uuid references public.djs(id) on delete set null,
  assigned_at timestamptz,
  assigned_by text,

  -- "Second from the left on Thursday", or why one was set aside.
  notes text
);

create index if not exists press_photo_pool_unassigned
  on public.press_photo_pool (uploaded_at)
  where assigned_dj_id is null;

alter table public.press_photo_pool enable row level security;

-- No public grant of any kind. These are unwatermarked originals of people who
-- have not been told their photograph is up yet; the only way to see one is
-- through the admin preview, which watermarks on the way out.
revoke all on public.press_photo_pool from anon, authenticated;
