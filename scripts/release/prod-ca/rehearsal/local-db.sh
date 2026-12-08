#!/usr/bin/env bash
# Isolated LOCAL Postgres for the Production Catalogue rehearsal (#670). Never connects to Supabase, TEST or Production.
# usage: local-db.sh start|stop|psql [psql args]|url   (data dir: $PRODCA_PGDIR, default /tmp/prodca-pg; port: $PRODCA_PGPORT, default 54329)
set -euo pipefail
DIR="${PRODCA_PGDIR:-/tmp/prodca-pg}"
PORT="${PRODCA_PGPORT:-54329}"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"
run_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
case "${1:-}" in
  start)
    if [ ! -d "$DIR/data" ]; then
      mkdir -p "$DIR"; [ "$(id -u)" = 0 ] && chown postgres "$DIR"
      run_pg "$BIN/initdb -D '$DIR/data' -U supabase_admin --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null"
    fi
    run_pg "$BIN/pg_ctl -D '$DIR/data' -o '-p $PORT -k $DIR -c listen_addresses=127.0.0.1 -c timezone=UTC -c log_timezone=UTC' -l '$DIR/log' -w start" >/dev/null
    "$BIN/psql" -h 127.0.0.1 -p "$PORT" -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q -f "$(dirname "$0")/bootstrap-production-like.sql"
    echo "local Postgres ready on 127.0.0.1:$PORT" ;;
  stop) run_pg "$BIN/pg_ctl -D '$DIR/data' -m fast stop" >/dev/null || true ;;
  psql) shift; exec "$BIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -d rehearsal "$@" ;;
  url) echo "postgres://postgres@127.0.0.1:$PORT/rehearsal" ;;
  *) echo "usage: $0 start|stop|psql|url" >&2; exit 2 ;;
esac
