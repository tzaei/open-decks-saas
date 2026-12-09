-- Entries only come in through the site's sign-up action, which writes with
-- the service role after its checks (src/lib/signup-guard.ts). The public
-- insert policy let anyone holding the anon key (every browser has it) write
-- rows straight into the draw, skipping those checks; in November a script
-- did exactly that. Remove the policy and the table privilege behind it.
drop policy if exists "anyone may enter" on public.signups;
revoke insert, update, delete on public.signups from anon, authenticated;
