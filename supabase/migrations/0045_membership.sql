-- The venue's Open Decks membership: which plan, any founding deal, and
-- onboarding. One row today (this venue); when the site serves several
-- venues this becomes one row per venue. Prices live in code (src/lib/plans.ts).
-- Server-only: RLS on, no policies, read with the service key.

create table if not exists public.membership (
  id boolean primary key default true check (id),
  -- starter | pro | season_pass | annual | multi
  plan_id text not null default 'pro',
  -- How they pay once any free period ends; null until they choose.
  billing_choice text,
  founding boolean not null default false,
  discount_pct integer not null default 0 check (discount_pct between 0 and 100),
  -- Free through the end of this season (null: not free).
  free_through_season integer,
  -- quick_start | branded | custom, and whether it was paid, waived or included.
  onboarding_id text,
  onboarding_status text,
  -- When the current paid period renews; null while free.
  renews_on date,
  updated_at timestamptz not null default now()
);

alter table public.membership enable row level security;

-- The Warehouse: the founding venue. Free Pro through Season 2, then 50% off
-- for as long as they stay; their site is a Custom Build, included.
insert into public.membership (id, plan_id, founding, discount_pct, free_through_season, onboarding_id, onboarding_status)
values (true, 'pro', true, 50, 2, 'custom', 'included')
on conflict (id) do nothing;
