#!/usr/bin/env bash
# Apply every migration to a throwaway local Postgres, then run the SQL tests.
#
#   PGHOST=/var/tmp/odpg PGPORT=5499 bash supabase/test/run.sh
#
# Needs a local Postgres you can create databases on. Never point this at a
# real project: it drops and recreates the database named below.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB="${TEST_DB:-opendecks_test}"
psql -q -U postgres -d postgres -c "drop database if exists $DB" -c "create database $DB"
run() { psql -q -v ON_ERROR_STOP=1 -U postgres -d "$DB" "$@"; }
run -f "$HERE/supabase-stub.sql"
for f in "$HERE"/../migrations/*.sql; do
  # The stub stands in for these two extensions.
  sed -E '/create extension if not exists (pg_net|pg_cron)/d' "$f" | run -f - >/dev/null 2>"$HERE/.last-error" || { echo "FAILED: $(basename "$f")"; cat "$HERE/.last-error"; exit 1; }
done
echo "migrations: ok"
for t in "$HERE"/*.test.sql; do
  [ -e "$t" ] || continue
  run -f "$t" >/dev/null 2>"$HERE/.last-error" || { echo "FAILED: $(basename "$t")"; cat "$HERE/.last-error"; exit 1; }
  echo "$(basename "$t"): ok"
done
rm -f "$HERE/.last-error"
