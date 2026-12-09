-- Every email the panel writes, kept.
--
-- Two problems, one table. A half-written email currently lives only in the
-- browser's memory: a reload, a stray back button, or a laptop closing loses
-- it, and the writing is the expensive part. And once something is sent there
-- is no record of what it actually said — the audit log stores that a send
-- happened and to which group, which is enough to reconstruct blame and
-- nothing else. When a competitor replies "you told me the 12th", staff need
-- to read the sentence they were sent.
--
-- `status` is the only thing separating the two. A draft is a row nobody has
-- pressed send on yet; sending stamps the counts and the timestamp onto the
-- same row, so a sent email is provably the thing that was drafted rather
-- than a separate record that could drift from it.

create table if not exists public.email_campaigns (
  id            uuid primary key default gen_random_uuid(),
  status        text not null default 'draft'
                  check (status in ('draft', 'sent')),

  -- Which group, or 'custom' for a hand-picked list.
  audience      text not null,

  subject       text not null default '',
  preheader     text not null default '',
  body          text not null default '',
  cta_label     text not null default '',
  cta_url       text not null default '',

  -- Only for hand-picked sends, where the audience name says nothing about
  -- who was mailed. Null for group sends, which can be re-derived.
  recipients    text[],

  sent_count    integer,
  failed_count  integer,
  sent_at       timestamptz,
  sent_by       text,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- The list view is always "newest first", drafts and sends shown separately.
create index if not exists email_campaigns_status_updated_idx
  on public.email_campaigns (status, updated_at desc);

comment on table public.email_campaigns is
  'Drafts and the record of everything sent from the admin email composer.';
comment on column public.email_campaigns.recipients is
  'Addresses actually mailed, for hand-picked sends only.';

-- Written and read only through the service role in admin server actions.
-- No policies are added, so with RLS on, anon and authenticated clients get
-- nothing — which is right: these rows contain competitors'' addresses.
alter table public.email_campaigns enable row level security;
