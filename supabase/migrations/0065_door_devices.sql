-- Door devices (an iPad or a phone): only count Knockout door tickets.
--
-- A manager makes a setup code in the admin (Door tickets). On the iPad,
-- someone opens /door and types the code: the iPad gets its own long-lived
-- pass (a cookie), and from then on /door shows tonight's door sheet and
-- nothing else. No staff account, password or two-step code on the iPad.
--
--   code_hash / code_expires_at   the setup code (hashed), single use,
--                                 good for an hour; cleared once used.
--   secret_hash                   the iPad's pass (hashed), set when the code
--                                 is used. Only the iPad holds the pass.
--   revoked_at                    "Turn off": the pass stops working at once.
--
-- Only the app's server (service role) reads or writes this table.

create table if not exists public.door_devices (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(trim(label)) between 1 and 60),
  code_hash text unique,
  code_expires_at timestamptz,
  secret_hash text unique,
  created_by uuid references auth.users (id) on delete set null,
  created_by_email text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz
);

alter table public.door_devices enable row level security;
revoke all on table public.door_devices from public, anon, authenticated;
grant all on table public.door_devices to service_role;
