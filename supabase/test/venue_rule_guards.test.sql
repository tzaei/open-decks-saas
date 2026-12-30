-- Only these functions may skip the venue rule (security definer). Each reads
-- the caller's own token or one row by id, or is a platform job. A function
-- ported from the Tavern site, or written new, must not quietly join them.
\set ON_ERROR_STOP 1
do $$
declare extra text;
begin
  select string_agg(p.proname, ', ') into extra
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and p.proname not in ('is_admin', 'is_superadmin', 'dj_voting_open', 'billing_locked', 'call_hourly_check');
  if extra is not null then
    raise exception 'these functions skip the venue rule: %', extra;
  end if;
end $$;

-- Every view reads as its caller, so the venue rule applies through it.
do $$
declare bad text;
begin
  select string_agg(c.relname, ', ') into bad
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
     and not coalesce('security_invoker=true' = any(c.reloptions) or 'security_invoker=on' = any(c.reloptions), false);
  if bad is not null then
    raise exception 'these views skip the venue rule: %', bad;
  end if;
end $$;

-- Browsers (the public key, signed-in staff) can't read or write any table or view.
do $$
declare bad text;
begin
  select string_agg(distinct table_name || ' (' || grantee || ')', ', ') into bad
    from information_schema.role_table_grants
   where table_schema = 'public' and grantee in ('anon', 'authenticated');
  if bad is not null then
    raise exception 'browsers can reach these directly: %', bad;
  end if;
end $$;

-- The site's venue role can still run the Knockout publishing it needs.
do $$ begin
  if not has_function_privilege('venue_server', 'public.challenger_publish_night(uuid, integer)', 'execute')
     or not has_function_privilege('venue_server', 'public.challenger_save_dj(uuid, integer, uuid, boolean)', 'execute') then
    raise exception 'venue_server can''t publish Knockout nights';
  end if;
end $$;
