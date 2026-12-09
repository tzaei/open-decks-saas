-- Staff page views (admin_audit action 'page.view') are for the platform
-- owner account alone.
--
-- The app reads the log through the service role and leaves these rows out
-- for everyone but the owner. This keeps the database in step: a superadmin
-- reading admin_audit directly with their own session (the public key plus
-- their sign-in) sees every other row as before, but no page views unless
-- their account is marked platform = owner.
--
-- Also an index for one person's timeline (actor, action, newest first),
-- which the Staff activity page and the page-view dedupe check both read.
--
-- Safe to run twice.

drop policy if exists admin_audit_superadmin_read on public.admin_audit;
create policy admin_audit_superadmin_read on public.admin_audit
  for select to authenticated
  using (
    public.is_superadmin()
    and (
      action <> 'page.view'
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'platform', '') = 'owner'
    )
  );

create index if not exists admin_audit_actor_action_idx
  on public.admin_audit (actor_id, action, created_at desc);
