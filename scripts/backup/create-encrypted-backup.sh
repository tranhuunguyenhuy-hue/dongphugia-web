#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${AGE_RECIPIENT:?AGE_RECIPIENT is required}"

output_dir="${OUTPUT_DIR:-backup-output}"
backup_id="${BACKUP_ID:-leo540-$(date -u +%Y%m%dT%H%M%SZ)}"
retention_days="${BACKUP_RETENTION_DAYS:-}"
postgres_image="${POSTGRES_IMAGE:-postgres:17.6-bookworm@sha256:45cd22f8d32e189d245403954882f88e7a8714301fda80dab6da90f1265b25a3}"
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$repo_root/scripts/backup/exported-snapshot.sh"

if [[ ! "$backup_id" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo 'LEO540_BACKUP status=FAIL stage=preflight reason=invalid_backup_id'
  exit 1
fi
if [[ "$retention_days" != '14' ]]; then
  echo 'LEO540_BACKUP status=FAIL stage=preflight reason=retention_policy_mismatch'
  exit 1
fi
if [[ ! "$AGE_RECIPIENT" =~ ^age1[[:alnum:]]+$ ]]; then
  echo 'LEO540_BACKUP status=FAIL stage=preflight reason=recipient_contract_invalid'
  exit 1
fi

for command in age docker jq psql sha256sum; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "LEO540_BACKUP status=FAIL stage=preflight reason=missing_${command}"
    exit 1
  }
done
export PGOPTIONS='-c role=dpg_backup'

mkdir -p "$output_dir"
output_dir="$(cd "$output_dir" && pwd)"
tmp_dir="$(mktemp --directory /dev/shm/leo540-backup.XXXXXX)"

cleanup() {
  cleanup_snapshot_keeper 'ROLLBACK'
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

if ! mount_type="$(findmnt --noheadings --output FSTYPE --target "$tmp_dir" 2>/dev/null)" || [[ "$mount_type" != 'tmpfs' ]]; then
  echo 'LEO540_BACKUP status=FAIL stage=preflight reason=plaintext_workspace_not_tmpfs'
  exit 1
fi

target_contract="$tmp_dir/target-contract.txt"
if ! psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
  -c 'set role dpg_backup; select 1' \
  >"$tmp_dir/connection.status" 2>"$tmp_dir/connection.error"; then
  echo 'LEO540_BACKUP status=FAIL stage=connection reason=database_connection_failed'
  exit 1
fi
if ! psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
  -c "set role dpg_backup; select count(*) from dpg_control.target_contract where singleton and project_name = 'dongphugia-runtime' and region = 'ap-southeast-1' and environment = 'preview' and data_class = 'production-derived-reduced-runtime' and production_data_allowed is true and production_credentials_allowed is false and production_writes_allowed is false and hard_database_ceiling_bytes in (367001600, 419430400)" \
  >"$target_contract" 2>"$tmp_dir/target-contract.error"; then
  reason='target_contract_select_failed'
  if grep -Eqi 'permission denied|insufficient privilege' "$tmp_dir/target-contract.error"; then
    reason='target_attestation_permission_denied'
  elif grep -Eqi 'does not exist|undefined|undefined_function' "$tmp_dir/target-contract.error"; then
    reason='target_contract_relation_or_function_missing'
  elif grep -Eqi 'syntax error|invalid input syntax' "$tmp_dir/target-contract.error"; then
    reason='target_contract_syntax_failed'
  fi
  echo "LEO540_BACKUP status=FAIL stage=target_attestation reason=$reason"
  exit 1
fi
if [[ "$(<"$target_contract")" != '1' ]]; then
  echo "LEO540_BACKUP status=FAIL stage=target_attestation reason=target_contract_mismatch checks=$(<"$target_contract")"
  exit 1
fi

role_attestation="$tmp_dir/role-attestation.txt"
if ! psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
  -c "set role dpg_backup; select (current_user = 'dpg_backup') || '|' || (session_user = 'dpg_backup_login') || '|' || (current_setting('transaction_read_only') = 'on')" \
  >"$role_attestation" 2>"$tmp_dir/role-attestation.error"; then
  echo 'LEO540_BACKUP status=FAIL stage=target_attestation reason=backup_role_attestation_failed'
  exit 1
fi
if [[ "$(<"$role_attestation")" != 'true|true|true' ]]; then
  echo "LEO540_BACKUP status=FAIL stage=target_attestation reason=backup_role_state_mismatch checks=$(<"$role_attestation")"
  exit 1
fi

if ! psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
  -c "set role dpg_backup; select has_schema_privilege(current_user, 'dpg_v1', 'USAGE') and not exists (select 1 from pg_tables where schemaname in ('dpg_app', 'dpg_v1', 'dpg_control') and not has_table_privilege(current_user, schemaname || '.' || tablename, 'SELECT'))" \
  >"$tmp_dir/table-select.status" 2>"$tmp_dir/table-select.error"; then
  echo 'LEO540_BACKUP status=FAIL stage=target_attestation reason=table_select_attestation_failed'
  exit 1
fi
if [[ "$(<"$tmp_dir/table-select.status")" != 't' ]]; then
  echo 'LEO540_BACKUP status=FAIL stage=target_attestation reason=table_select_coverage_failed'
  exit 1
fi

if ! psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 \
  -c "set role dpg_backup; select case when pg_database_size(current_database()) >= hard_database_ceiling_bytes then 'HARD_STOP' when pg_database_size(current_database()) >= 393216000 then 'ALERT_375_MIB' when pg_database_size(current_database()) >= 367001600 then 'ALERT_350_MIB' else 'WITHIN_BUDGET' end from dpg_control.target_contract where singleton" \
  >"$tmp_dir/free-tier.status" 2>"$tmp_dir/free-tier.error"; then
  echo 'LEO540_BACKUP status=FAIL stage=free_tier_guard reason=database_query_failed'
  exit 1
fi
if [[ "$(<"$tmp_dir/free-tier.status")" != 'WITHIN_BUDGET' ]]; then
  echo 'LEO540_BACKUP status=FAIL stage=free_tier_guard reason=budget_not_within_contract'
  exit 1
fi

if ! start_snapshot_keeper "$DATABASE_URL" "$tmp_dir"; then
  echo "LEO540_BACKUP status=FAIL stage=snapshot reason=$snapshot_keeper_failure_reason"
  exit 1
fi
snapshot_id="$exported_snapshot_id"

manifest_raw="$tmp_dir/runtime-manifest.json"
if {
  printf 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n'
  printf "SET TRANSACTION SNAPSHOT '%s';\n" "$snapshot_id"
  printf 'SET ROLE dpg_backup;\n'
  cat "$repo_root/scripts/backup/runtime-manifest.sql"
  printf '\nCOMMIT;\n'
} | psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -v VERBOSITY=verbose \
  >"$manifest_raw" 2>"$tmp_dir/manifest.error"; then
  :
else
  psql_status="$?"
  reason='manifest_query_failed'
  if grep -Eqi 'permission denied|insufficient privilege' "$tmp_dir/manifest.error"; then
    reason='manifest_permission_denied'
  elif grep -Eqi 'statement timeout|canceling statement' "$tmp_dir/manifest.error"; then
    reason='manifest_query_timeout'
  elif grep -Eqi 'does not exist|undefined|undefined_function' "$tmp_dir/manifest.error"; then
    reason='manifest_catalog_or_function_missing'
  elif grep -Eqi 'syntax error|invalid input syntax' "$tmp_dir/manifest.error"; then
    reason='manifest_query_syntax_failed'
  fi
  sqlstate="$(awk '/SQL state:/{print $3; exit} /ERROR:/{for (field = 1; field <= NF; field++) if ($field != "ERROR:" && $field ~ /^[0-9A-Z]{5}:?$/) {gsub(/:/, "", $field); print $field; exit}}' "$tmp_dir/manifest.error")"
  if [[ ! "$sqlstate" =~ ^[0-9A-Z]{5}$ ]]; then sqlstate='unknown'; fi
  echo "LEO540_BACKUP status=FAIL stage=manifest reason=$reason sqlstate=$sqlstate exit_code=$psql_status"
  exit 1
fi
if ! node "$repo_root/scripts/backup/manifest-contract.mjs" validate "$manifest_raw" >/dev/null 2>"$tmp_dir/manifest-contract.error"; then
  echo 'LEO540_BACKUP status=FAIL stage=manifest reason=manifest_contract_failed'
  exit 1
fi

plain_dump="$tmp_dir/runtime.dump"
encrypted_dump="$output_dir/${backup_id}.dump.age"
manifest="$output_dir/${backup_id}.manifest.json"
checksums="$output_dir/${backup_id}.checksums.sha256"
if docker run --rm --network host --env DATABASE_URL --env SNAPSHOT_ID="$snapshot_id" "$postgres_image" \
  sh -ceu 'pg_dump "$DATABASE_URL" --snapshot="$SNAPSHOT_ID" --role=dpg_backup --enable-row-security --format=custom --no-owner --no-privileges --no-comments --schema=dpg_app --schema=dpg_v1 --schema=dpg_control' \
  >"$plain_dump" \
  2>"$tmp_dir/pg_dump.error"; then
  :
else
  pg_dump_status="$?"
  reason='pg_dump_failed'
  if grep -Eqi 'permission denied|insufficient privilege|must be owner' "$tmp_dir/pg_dump.error"; then
    reason='pg_dump_permission_denied'
  elif grep -Eqi 'timeout|canceling statement|could not obtain lock' "$tmp_dir/pg_dump.error"; then
    reason='pg_dump_timeout_or_lock_failure'
  elif grep -Eqi 'connection|could not connect|server closed' "$tmp_dir/pg_dump.error"; then
    reason='pg_dump_connection_failed'
  elif grep -Eqi 'query failed|query was' "$tmp_dir/pg_dump.error"; then
    reason='pg_dump_query_failed'
  elif grep -Eqi 'could not open|no space|disk full|write failed' "$tmp_dir/pg_dump.error"; then
    reason='pg_dump_output_failed'
  elif grep -Eqi 'server version|incompatible|unsupported' "$tmp_dir/pg_dump.error"; then
    reason='pg_dump_version_incompatible'
  fi
  sqlstate="$(sed -nE 's/.*ERROR:[[:space:]]*([0-9A-Z]{5}).*/\1/p' "$tmp_dir/pg_dump.error" | head -n 1)"
  if [[ ! "$sqlstate" =~ ^[0-9A-Z]{5}$ ]]; then sqlstate='unknown'; fi
  echo "LEO540_BACKUP status=FAIL stage=logical_dump reason=$reason sqlstate=$sqlstate exit_code=$pg_dump_status"
  exit 1
fi
if ! finalize_snapshot_keeper 'COMMIT'; then
  echo 'LEO540_BACKUP status=FAIL stage=snapshot reason=snapshot_keeper_finalize_failed'
  exit 1
fi
if ! age --encrypt --recipient "$AGE_RECIPIENT" --output "$encrypted_dump" "$plain_dump" \
  2>"$tmp_dir/age.error"; then
  echo 'LEO540_BACKUP status=FAIL stage=encryption reason=age_failed'
  exit 1
fi
rm -f "$plain_dump"

archive_sha="$(sha256sum "$encrypted_dump" | awk '{ print $1 }')"
created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if ! jq --arg backupId "$backup_id" --arg createdAt "$created_at" --arg archiveSha256 "$archive_sha" \
  '. + {backupId: $backupId, createdAt: $createdAt, archiveSha256: $archiveSha256, retentionDays: 14}' \
  "$manifest_raw" >"$manifest"; then
  echo 'LEO540_BACKUP status=FAIL stage=manifest reason=manifest_finalize_failed'
  exit 1
fi
manifest_sha="$(sha256sum "$manifest" | awk '{ print $1 }')"
{
  printf '%s  %s\n' "$archive_sha" "$(basename "$encrypted_dump")"
  printf '%s  %s\n' "$manifest_sha" "$(basename "$manifest")"
} >"$checksums"

printf 'LEO540_BACKUP status=PASS backup_id=%s archive_bytes=%s schemas=dpg_app+dpg_v1+dpg_control retention_days=14 encrypted=true manifest=PASS checksum=PASS\n' \
  "$backup_id" "$(wc -c <"$encrypted_dump" | tr -d ' ')"
