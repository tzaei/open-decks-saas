-- Whether a DJ has signed the competition agreement.
--
-- The agreement itself is a paper form signed at the venue and filed there.
-- This column is only the record that it happened, so staff can see at a glance
-- who still needs to sign before they play. Nothing about it is public: the
-- column sits on a table anon can only read through the standings view, and
-- that view never selects it.

alter table public.djs
  add column if not exists signed_agreement boolean not null default false;

comment on column public.djs.signed_agreement is
  'Paper agreement signed at the venue and filed there. Admin-only.';
