#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .local
if ! command -v initdb >/dev/null; then
  echo 'PostgreSQL is required. Install PostgreSQL or set DATABASE_URL to an existing database.'
  exit 1
fi
if [ ! -f .local/postgres/PG_VERSION ]; then
  initdb -D .local/postgres -U crewx --auth-local=trust --auth-host=scram-sha-256 --pwfile=<(printf '%s' crewx) >/dev/null
fi
if ! pg_ctl -D .local/postgres status >/dev/null 2>&1; then
  pg_ctl -D .local/postgres -l .local/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
fi
if ! PGPASSWORD=crewx psql -h 127.0.0.1 -p 55432 -U crewx -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='crewx'" | /usr/bin/grep -q 1; then
  PGPASSWORD=crewx createdb -h 127.0.0.1 -p 55432 -U crewx crewx
fi
echo 'CrewX database ready on 127.0.0.1:55432'
