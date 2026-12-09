-- Editable page copy.
--
-- Only overrides live here. The defaults are in the application code, so this
-- table starts empty and stays sparse: a row exists only for a line someone
-- has actually changed. That keeps "reset to default" a delete rather than a
-- second copy of every sentence to maintain.

create table if not exists public.site_copy (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.site_copy enable row level security;

-- The public site reads copy through the service role during render, so anon
-- needs no access at all. Staff read and write it through the admin panel.
create policy site_copy_admin_all on public.site_copy
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.site_copy from anon, authenticated;
grant select, insert, update, delete on public.site_copy to authenticated;
grant select, insert, update, delete on public.site_copy to service_role;
