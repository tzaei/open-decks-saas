#!/usr/bin/env bash
#
# Apply the OPEN DECKS schema and seed data to a Supabase project.
#
#   ./supabase/apply.sh "postgresql://postgres:PASSWORD@db.PROJECT.supabase.co:5432/postgres"
#
# The connection string is on your project's Database settings page, under
# "Connection string → URI". Pass it as an argument or set DATABASE_URL.
#
# Safe to re-run only on an empty database: the migration creates types and
# tables outright and will fail loudly rather than half-apply over an existing
# schema. That is deliberate — a partial migration is worse than a clear error.

set -euo pipefail

DB_URL="${1:-${DATABASE_URL:-}}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# No argument? Ask for it. Passing it on the command line means the password
# lands in shell history, and it invites pasting the example text by mistake.
if [[ -z "$DB_URL" ]]; then
  echo
  echo "Paste your Supabase connection string."
  echo "  Dashboard → Connect → any of the Postgres strings."
  echo "  It starts with postgresql:// and contains your database password."
  echo
  read -r -p "  > " DB_URL
  echo
fi

# Catch the example text being pasted verbatim — otherwise psql treats it as a
# local database name and the error points at a socket, which explains nothing.
if [[ "$DB_URL" != postgres* ]]; then
  echo "That isn't a connection string — it should start with postgresql://" >&2
  echo "Copy it from the dashboard's green Connect button." >&2
  exit 1
fi

if [[ "$DB_URL" == *"[YOUR-PASSWORD]"* || "$DB_URL" == *"[your-password]"* ]]; then
  echo "The string still has [YOUR-PASSWORD] in it — replace that with your" >&2
  echo "actual database password and try again." >&2
  exit 1
fi

# Prefer Homebrew's psql; the macOS system one is often absent or ancient.
PSQL="psql"
if [[ -x /opt/homebrew/opt/postgresql@17/bin/psql ]]; then
  PSQL=/opt/homebrew/opt/postgresql@17/bin/psql
fi

# The dashboard offers several connection strings, and two of them need fixing
# up before psql will take them.
#
# 1. The ORM/Prisma string carries `?pgbouncer=true` and friends. Those are
#    client-library hints, not libpq parameters — psql rejects the whole URI.
# 2. The transaction pooler (port 6543) cannot run migrations: it hands out a
#    different backend per statement, so CREATE TYPE / CREATE TABLE sequences
#    fall apart. The session pooler on 5432 is the same host and credentials
#    and does support DDL, so we move to it.
sanitize() {
  local raw="$1" base query kept=""
  base="${raw%%\?*}"
  query="${raw#*\?}"
  [[ "$query" == "$raw" ]] && query=""

  if [[ -n "$query" ]]; then
    local IFS='&' pair
    for pair in $query; do
      case "${pair%%=*}" in
        # Real libpq parameters, plus the two our local socket tests use.
        sslmode|host|port|options|application_name|connect_timeout|target_session_attrs)
          kept="${kept:+$kept&}$pair" ;;
        *) ;;  # pgbouncer, connection_limit, pool_timeout, schema — dropped
      esac
    done
  fi

  printf '%s%s' "$base" "${kept:+?$kept}"
}

CLEAN="$(sanitize "$DB_URL")"
if [[ "$CLEAN" != "$DB_URL" ]]; then
  echo "→ dropped connection parameters psql doesn't accept (pgbouncer, etc.)"
fi

if [[ "$CLEAN" == *"pooler.supabase.com:6543"* ]]; then
  CLEAN="${CLEAN/pooler.supabase.com:6543/pooler.supabase.com:5432}"
  echo "→ switched from the transaction pooler to the session pooler for migrations"
fi

DB_URL="$CLEAN"

# Re-running is common — someone loses their .env.local, or reruns setup after a
# typo. Applying a second time would fail halfway through on "type already
# exists", so check first and skip straight to verifying.
ALREADY="$("$PSQL" "$DB_URL" -tA -c "select coalesce(to_regclass('public.djs')::text, '')" 2>/dev/null || true)"

if [[ -n "$ALREADY" ]]; then
  echo "→ schema is already applied — leaving it alone"
  echo "   (to start over, drop the tables first; this script will not overwrite data)"
else
  echo "→ applying migrations"
  for file in "$HERE"/migrations/*.sql; do
    echo "   $(basename "$file")"
    "$PSQL" "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$file"
  done

  echo "→ loading seed data"
  "$PSQL" "$DB_URL" -v ON_ERROR_STOP=1 -q -f "$HERE/seed.sql"
fi

echo "→ verifying"
"$PSQL" "$DB_URL" -tA -c "
  select 'tables with RLS: '   || count(*) from pg_tables
    where schemaname='public' and rowsecurity
  union all
  select 'tables without RLS: '|| count(*) from pg_tables
    where schemaname='public' and not rowsecurity
  union all
  select 'policies: '          || count(*) from pg_policies where schemaname='public'
  union all
  select 'DJs: '               || count(*) from public.djs
  union all
  select 'nights: '            || count(*) from public.events;"

echo
echo "Done. Any 'tables without RLS' above zero is a bug — tell Claude."
