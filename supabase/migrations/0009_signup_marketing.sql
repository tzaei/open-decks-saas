-- Consent to be contacted, kept beside the entry that gave it.
--
-- Deliberately not part of the agreement. Permission to market to someone
-- should be a visible, separate choice rather than a clause inside a document
-- they signed for another reason — and a default of false means an entry that
-- never ticked it is never mailed.
alter table public.signups
  add column if not exists marketing_opt_in boolean not null default false;

comment on column public.signups.marketing_opt_in is
  'Ticked at sign-up. Never inferred from entering the competition itself.';
