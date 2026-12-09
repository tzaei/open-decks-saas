-- The public's way in, and the competitor's way out.
--
-- 1. `contact_messages`: questions and edit requests from the public site.
--    Stored, not emailed — an inbox the admins work through, with replies
--    going out through the same branded send path as every other email.
--
-- 2. `djs.kit_token`: an unguessable id for each competitor's media kit — the
--    page holding their photo and the social posts we generate for them.
--    Access is the link itself: whoever staff give it to has it, nobody can
--    enumerate it, and it never exposes admin surfaces.

create table if not exists public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '',
  email       text not null,
  -- question | edit | other. What the sender said it was about, so edit
  -- requests from competitors can be picked out of the pile.
  topic       text not null default 'question',
  -- The stage name, when the sender says they're a competitor.
  dj_name     text not null default '',
  body        text not null,
  status      text not null default 'new'
                check (status in ('new', 'replied', 'closed')),
  replied_at  timestamptz,
  replied_by  text,
  created_at  timestamptz not null default now()
);

create index if not exists contact_messages_status_idx
  on public.contact_messages (status, created_at desc);

-- Written by the public form through the service role, read only by admins
-- through the service role. No policies: anon and authenticated get nothing.
alter table public.contact_messages enable row level security;

-- ------------------------------------------------------- automatic email log
--
-- The recipient ledger grows a `kind`, so the emails the system sends on its
-- own — the sign-up receipt, the you're-on-the-board notice — appear in the
-- admin's sent view alongside the composed campaigns: what went to whom,
-- when, and why. Voter verification codes are deliberately never logged here.
--
-- `kind` also fences the "never emailed" audience: an automatic receipt does
-- not count as us having written to someone, so only kind='campaign' rows
-- subtract from that group.

alter table public.email_recipients
  add column if not exists kind text not null default 'campaign',
  add column if not exists subject text not null default '';

create index if not exists email_recipients_kind_idx
  on public.email_recipients (kind, sent_at desc);

-- ---------------------------------------------------------------- media kits

alter table public.djs
  add column if not exists kit_token uuid not null default gen_random_uuid();

create unique index if not exists djs_kit_token_idx on public.djs (kit_token);

comment on column public.djs.kit_token is
  'Unguessable id for the competitor''s media-kit page. The link is the access.';
