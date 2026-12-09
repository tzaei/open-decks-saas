-- The payment lock, enforced by the database too.
--
-- Until now the lock was a screen: a locked venue admin saw "Payment needed"
-- instead of the admin, but their sign-in could still read and change what
-- is_admin() allows, straight through the database API. Now:
--
--   * public.billing_locked() is the lock rule in one place, the same rule as
--     readBillingLock (src/lib/billing-lock.ts): billing.lock "on", or a
--     billing.lock_on date that has passed (Denver) unless billing.lock is
--     "paid" or "off"; an "I've paid" claim (billing.claimed_at) holds it off
--     for 48 hours. Anything unreadable counts as not locked, so a typo never
--     locks a venue out.
--   * is_admin() and is_superadmin() are false for a locked venue admin. The
--     Open Decks team (app_metadata.platform = 'owner') is never locked.
--
-- The app calls billing_locked() as well, before any admin page or action.

create or replace function public.billing_locked()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_on text;
  v_claimed text;
  v_settled boolean;
  v_due boolean;
  v_pending boolean;
begin
  select lower(nullif(trim(value), '')) into v_mode from public.site_copy where key = 'billing.lock';
  select nullif(trim(value), '') into v_on from public.site_copy where key = 'billing.lock_on';
  select nullif(trim(value), '') into v_claimed from public.site_copy where key = 'billing.claimed_at';
  v_mode := coalesce(v_mode, '');
  v_settled := v_mode in ('paid', 'off');
  v_due := v_on ~ '^\d{4}-\d{2}-\d{2}$' and (now() at time zone 'America/Denver')::date > v_on::date;
  v_pending := not v_settled and v_claimed is not null
    and v_claimed::timestamptz > now() - interval '48 hours'
    and v_claimed::timestamptz <= now() + interval '1 minute';
  return not coalesce(v_pending, false) and (v_mode = 'on' or (not v_settled and coalesce(v_due, false)));
exception when others then
  return false;
end;
$$;

revoke all on function public.billing_locked() from public, anon;
grant execute on function public.billing_locked() to authenticated, service_role;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'superadmin')
      and (auth.jwt() ->> 'aal') = 'aal2'
      and (coalesce(auth.jwt() -> 'app_metadata' ->> 'platform', '') = 'owner' or not public.billing_locked()),
    false
  );
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'superadmin'
      and (auth.jwt() ->> 'aal') = 'aal2'
      and (coalesce(auth.jwt() -> 'app_metadata' ->> 'platform', '') = 'owner' or not public.billing_locked()),
    false
  );
$$;
