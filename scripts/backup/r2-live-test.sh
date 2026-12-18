#!/usr/bin/env bash
# This fixture uses disposable local PostgreSQL and a fresh age identity per invocation.
set -euo pipefail
umask 077
: "${R2_TEST_DIR:?}" "${POSTGRES_IMAGE:?}"
export REPO="$PWD"
id="r03-r2-test-$(openssl rand -hex 5)"

case "${1:-}" in
  prepare)
    mkdir "$R2_TEST_DIR"
    source_db="$id-source"
    network="$id-net"
    trap 'docker rm -f "$source_db" >/dev/null 2>&1 || true; docker network rm "$network" >/dev/null 2>&1 || true' EXIT
    docker network create --internal "$network" >/dev/null
    docker run -d --name "$source_db" --network "$network" -e POSTGRES_PASSWORD=synthetic-only "$POSTGRES_IMAGE" >/dev/null
    attempts=0
    until docker exec "$source_db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do
      (( attempts += 1 ))
      if (( attempts >= 25 )); then
        echo 'R2_TEST status=FAIL reason=synthetic_source_not_ready'
        exit 1
      fi
      sleep 1
    done
    pg() { docker exec -i "$source_db" psql -U postgres -qAXt -v ON_ERROR_STOP=1 "$@"; }
    pg <<'SQL'
create schema dpg_app;
create schema dpg_control;
create schema dpg_commerce;
create schema dpg_txn;
create table dpg_app.products(id int primary key);
create table dpg_control.target_contract(environment text);
create table dpg_commerce.orders(id int primary key);
create table dpg_txn.purchase(id int primary key);
insert into dpg_control.target_contract values ('ci_synthetic');
insert into dpg_commerce.orders values (1);
insert into dpg_txn.purchase values (1);
create role dpg_backup_reader login noinherit bypassrls connection limit 2 password 'synthetic-reader';
alter role dpg_backup_reader set default_transaction_read_only=on;
grant usage on schema dpg_app, dpg_control, dpg_commerce, dpg_txn to dpg_backup_reader;
grant select on all tables in schema dpg_app, dpg_control, dpg_commerce, dpg_txn to dpg_backup_reader;
SQL
    for ddl in 002-roles-schema 003-tables 020-indexes-fks; do
      pg -f - < "release/plans/prod-ca-catalogue/$ddl.sql" > /dev/null
    done
    pg <<'SQL'
insert into dpg_catalog.brand(code, name) values ('TOTO', 'TEST brand');
insert into dpg_catalog.product(brand, market, product_key, display_name, kind)
  values ('TOTO', 'VN', 'r03-proof', 'before', 'item');
update dpg_catalog.product set display_name='after' where product_key='r03-proof';
insert into dpg_catalog.sku(product_id, brand, market, mfr_code)
  select id, brand, market, 'R03-SYNTHETIC' from dpg_catalog.product where product_key='r03-proof';
SQL
    pg -f - < release/plans/prod-backup-catalogue/001-grant-catalogue-read.sql
    age-keygen -o "$R2_TEST_DIR/identity" 2>/dev/null
    AGE_RECIPIENT="$(age-keygen -y "$R2_TEST_DIR/identity")"
    export AGE_RECIPIENT BACKUP_PROFILE=extended DOCKER_NETWORK="$network"
    export DATABASE_URL="postgresql://dpg_backup_reader:synthetic-reader@$source_db:5432/postgres"
    bundle="$R2_TEST_DIR/bundle"
    bash scripts/backup/m4-scope-preflight.sh
    WORK="$bundle" bash scripts/backup/m4-backup-dump.sh
    test "$(grep -c '^dpg_catalog\.' "$bundle/row-counts.txt")" -eq 29
    tar -C "$bundle" -cf - production.dump.age content.txt.age manifest.txt row-counts.txt \
      objects.txt scope.json owners.txt security.txt roles.txt SHA256SUMS \
      | age -r "$AGE_RECIPIENT" -o "$R2_TEST_DIR/recovery-point.tar.age"
    ;;
  restore)
    restore_db="$id-restore"
    trap 'docker rm -f "$restore_db" >/dev/null 2>&1 || true' EXIT
    mkdir "$R2_TEST_DIR/restored-bundle"
    age -d -i "$R2_TEST_DIR/identity" "$R2_TEST_DIR/readback.tar.age" | tar -x -C "$R2_TEST_DIR/restored-bundle"
    AGE_IDENTITY="$(cat "$R2_TEST_DIR/identity")" BUNDLE="$R2_TEST_DIR/restored-bundle" CONTAINER="$restore_db" \
      bash scripts/backup/m4-restore-rehearsal.sh
    pg() { docker exec "$restore_db" psql -U postgres -d restored -qAXt -v ON_ERROR_STOP=1 -c "$1"; }
    test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$restore_db")" = none
    test "$(pg "select count(*) from pg_tables where schemaname='dpg_catalog'")" -eq 29
    test "$(pg "select count(*) from pg_constraint where connamespace='dpg_catalog'::regnamespace and contype='f' and convalidated")" -eq 36
    test "$(pg "select count(*) from dpg_catalog.sku s join dpg_catalog.product p on (s.product_id,s.brand,s.market)=(p.id,p.brand,p.market) where s.mfr_code='R03-SYNTHETIC' and p.product_key='r03-proof' and p.display_name='after'")" -eq 1
    echo 'R2_TEST_RESTORE status=PASS catalogue_tables=29 validated_fks=36 edited_product_sku=preserved network=none'
    ;;
  *)
    echo 'Usage: r2-live-test.sh prepare|restore' >&2
    exit 2
    ;;
esac
