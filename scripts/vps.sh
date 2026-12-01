#!/usr/bin/env bash
# Trade platform on a Linux VPS. Installed as /opt/trade-platform/vps.sh next to compose.vps.yml, Caddyfile and
# .env.vps. Run as the deploy user (member of the docker group). See docs/VPS-DEPLOYMENT.md.
#
#   vps.sh init <domain>            create .env.vps once (random database password); never overwrites
#   vps.sh load <archive> <tag>     load a release built on the office PC; does not start anything
#   vps.sh migrate <backup-dir>     first start from a Windows/VPS backup folder; only into an empty database
#   vps.sh fresh                    first start with an empty system (admin = ADMIN_USER / ADMIN_PASSWORD)
#   vps.sh start | stop | status | logs [service]
#   vps.sh backup                   daily backup (cron 12:30); keeps 30 days + the first backup of 12 months
#   vps.sh update <archive> <tag>   backup, load, switch to the new release; keeps the previous one
#   vps.sh rollback                 switch back to the previous release images
#   vps.sh restore <backup-dir>     replace ALL current data with a backup (asks for confirmation)
#   vps.sh offsite <YYYYMMDD-HHMMSS> record that the office PC holds a verified copy (vps-remote.ps1 -Action pull)
set -euo pipefail
shopt -s inherit_errexit
umask 077

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${TRADE_VPS_ENV:-$DIR/.env.vps}"
PROJECT="${TRADE_VPS_PROJECT:-trade-platform}"
BACKUP_DIR="${TRADE_BACKUP_DIR:-$DIR/backups}"
KEEP_DAILY="${KEEP_DAILY:-30}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"
LOG="$BACKUP_DIR/backup.log"

die() { echo "ERROR: $*" >&2; [ -z "${LOG_ERRORS:-}" ] || log "FAILED $*"; exit 1; }
dc() { docker compose --env-file "$ENV_FILE" -p "$PROJECT" -f "$DIR/compose.vps.yml" "$@"; }
conf() { [ -f "$ENV_FILE" ] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 | tr -d '\r' || true; }
set_conf() {
  if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; fi
}
need_env() { [ -f "$ENV_FILE" ] || die "$ENV_FILE is missing. Run: $0 init <domain>"; }
need_release() { [ -n "$(conf IMAGE_TAG)" ] || die "No release loaded yet. Run scripts\vps-remote.ps1 -Action release on the office PC."; }
valid_tag() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$ ]] || die "Invalid release tag: $1"; }
lock() {
  exec 9> "$DIR/.lock"
  flock -n 9 || die "Another vps.sh command (backup or update) is running. Try again in a minute."
}

db_id() { dc ps -q db 2>/dev/null || true; }
wait_db() {
  dc up -d --quiet-pull db >/dev/null
  local id
  for _ in $(seq 1 40); do
    id="$(db_id)"
    if [ -n "$id" ] && docker exec "$id" pg_isready -q -U trade_user -d trade_platform 2>/dev/null; then echo "$id"; return; fi
    sleep 2
  done
  die "The database did not become ready. Check: $0 logs db"
}
sql() { docker exec -i "$1" psql -U trade_user -d trade_platform -At -v ON_ERROR_STOP=1 -c "$2"; }
table_count() { sql "$1" "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"; }
COUNTS="SELECT 'packing_rows='||(SELECT count(*) FROM t_packing_source_row)||' invoice_rows='||(SELECT count(*) FROM t_invoice_source_row)||' deadline_permits='||(SELECT count(*) FROM t_deadline_permit)||' registrations='||(SELECT count(*) FROM t_export_registration)||' users='||(SELECT count(*) FROM m_user);"
log() { mkdir -p "$BACKUP_DIR"; printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; }
up_all() { dc up -d --quiet-pull --wait --wait-timeout 180 || die "Containers did not become healthy. Check: $0 status, $0 logs backend"; }

# A backup folder is YYYYMMDD-HHMMSS with database.dump and manifest.txt (same format as scripts/lab.ps1 on Windows).
resolve_backup() {
  local src="$1" latest
  if [ ! -f "$src/database.dump" ]; then
    latest="$(find "$src" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}' 2>/dev/null | sort | tail -n 1)"
    [ -n "$latest" ] && src="$latest"
  fi
  [ -f "$src/database.dump" ] && [ -f "$src/manifest.txt" ] || die "No backup (database.dump + manifest.txt) in $1"
  echo "$src"
}
manifest_value() { tr -d '\r' < "$1/manifest.txt" | tr ' ' '\n' | sed -n "s/^$2=//p" | head -n 1; }
verify_backup() {
  local want have
  want="$(manifest_value "$1" database_sha256)"
  have="$(sha256sum "$1/database.dump" | cut -d' ' -f1)"
  [ -n "$want" ] && [ "$want" = "$have" ] || die "Checksum mismatch: $1/database.dump is damaged or incomplete. Copy it again."
}
check_counts() {
  local counts pair k v want
  counts="$(sql "$1" "$COUNTS")"
  for pair in $counts; do
    k="${pair%%=*}"; v="${pair#*=}"; want="$(manifest_value "$2" "$k")"
    [ -z "$want" ] || [ "$want" = "$v" ] || die "Restored $k=$v does not match the backup ($want)."
  done
  echo "$counts"
}
restore_into() { # $1 db container, $2 backup folder; the database must have no tables
  docker exec -i "$1" pg_restore --exit-on-error --single-transaction --no-owner -U trade_user -d trade_platform \
    < "$2/database.dump" || die "Database restore failed; the application was not started."
}

do_backup() ( # runs in a subshell, so the EXIT trap only cleans up this backup's staging folder
  local id stamp stage dir size hash counts removed
  id="$(db_id)"
  [ -n "$id" ] || die "The database container is not running. Run: $0 start"
  mkdir -p "$BACKUP_DIR"
  stamp="$(date +%Y%m%d-%H%M%S)"
  dir="$BACKUP_DIR/$stamp"
  stage="$BACKUP_DIR/.pending-$stamp-$$"
  [ ! -e "$dir" ] || die "$dir already exists"
  mkdir "$stage"
  trap 'rm -f "$stage/database.dump" "$stage/manifest.txt"; rmdir "$stage" 2>/dev/null || true' EXIT
  docker exec "$id" pg_dump -U trade_user -d trade_platform -Fc > "$stage/database.dump"
  docker exec -i "$id" pg_restore -l < "$stage/database.dump" > /dev/null || die "The new dump cannot be read back"
  counts="$(sql "$id" "$COUNTS")"
  hash="$(sha256sum "$stage/database.dump" | cut -d' ' -f1)"
  size="$(stat -c %s "$stage/database.dump")"
  printf 'created=%s\ndatabase_sha256=%s\ndatabase_bytes=%s\n%s\nrestore=see docs/VPS-DEPLOYMENT.md\n' \
    "$stamp" "$hash" "$size" "$counts" > "$stage/manifest.txt"
  chmod 640 "$stage/database.dump" "$stage/manifest.txt"
  mv "$stage" "$dir"
  removed="$(prune_backups)"
  log "OK $stamp $size bytes $counts (removed $removed old)"
  # Lets the application warn administrators when no backup succeeded for a day (BACKUP_CHECK_ENABLED).
  sql "$id" "DO \$\$ BEGIN IF to_regclass('public.t_backup_run') IS NOT NULL THEN INSERT INTO t_backup_run(folder,database_bytes) VALUES('$stamp',$size); END IF; END \$\$;" \
    > /dev/null 2>&1 || log "WARN backup $stamp could not be recorded in the database"
  echo "$dir"
)

# Keep the newest KEEP_DAILY backups plus the first backup of each of the newest KEEP_MONTHLY months.
# Only complete folders (with manifest.txt) are considered, and only their two known files are deleted.
prune_backups() {
  local all keep name removed=0
  all="$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}' \
        -exec test -f '{}/manifest.txt' ';' -printf '%f\n' | sort)"
  keep="$( { printf '%s\n' "$all" | tail -n "$KEEP_DAILY"
             printf '%s\n' "$all" | awk 'NF && !seen[substr($0,1,6)]++' | tail -n "$KEEP_MONTHLY"; } | sort -u)"
  for name in $all; do
    if ! printf '%s\n' "$keep" | grep -qx "$name"; then
      if [ -z "$(find "$BACKUP_DIR/$name" -mindepth 1 ! -name database.dump ! -name manifest.txt)" ]; then
        rm -f "$BACKUP_DIR/$name/database.dump" "$BACKUP_DIR/$name/manifest.txt"
        rmdir "$BACKUP_DIR/$name" && removed=$((removed + 1))
      fi
    fi
  done
  echo "$removed"
}

load_release() { # $1 archive, $2 tag
  [ -f "$1" ] || die "Release archive not found: $1"
  valid_tag "$2"
  docker load -i "$1" > /dev/null
  docker image inspect "trade-platform-backend:$2" "trade-platform-frontend:$2" > /dev/null 2>&1 \
    || die "The archive does not contain trade-platform-backend:$2 and trade-platform-frontend:$2"
  local current; current="$(conf IMAGE_TAG)"
  if [ -n "$current" ] && [ "$current" != "$2" ]; then set_conf PREVIOUS_TAG "$current"; fi
  set_conf IMAGE_TAG "$2"
  rm -f "$1"
  echo "Loaded release $2"
}
prune_images() { # keep only the current and the previous release
  local cur prev img
  cur="$(conf IMAGE_TAG)"; prev="$(conf PREVIOUS_TAG)"
  for img in $(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^trade-platform-(backend|frontend):' || true); do
    case "${img#*:}" in "$cur"|"$prev") ;; *) docker rmi "$img" > /dev/null || true ;; esac
  done
  docker image prune -f > /dev/null
}

cmd="${1:-status}"; shift || true
case "$cmd" in
  init)
    domain="${1:-}"
    [[ "$domain" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$ ]] || die "Usage: $0 init platform.example.com"
    [ ! -e "$ENV_FILE" ] || die "$ENV_FILE already exists; settings were not changed."
    rnd() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
    printf 'SITE_DOMAIN=%s\nDB_PASSWORD=%s\nADMIN_USER=admin\nADMIN_PASSWORD=%s\nIMAGE_TAG=\nPREVIOUS_TAG=\n' \
      "${domain,,}" "$(rnd)" "$(rnd)" > "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    echo "Created $ENV_FILE (passwords are not printed)."
    ;;
  load)
    need_env; lock
    [ $# -eq 2 ] || die "Usage: $0 load <archive> <tag>"
    load_release "$1" "$2"
    ;;
  migrate)
    need_env; need_release; lock
    [ $# -eq 1 ] || die "Usage: $0 migrate <backup-dir>"
    src="$(resolve_backup "$1")"; verify_backup "$src"
    echo "Using backup $(manifest_value "$src" created) from $src"
    id="$(wait_db)"
    [ "$(table_count "$id")" = "0" ] || die "The database is not empty. Migration refused to protect existing data."
    restore_into "$id" "$src"
    counts="$(check_counts "$id" "$src")"
    echo "Migrated: $counts"
    up_all
    echo "Started. Open https://$(conf SITE_DOMAIN) and sign in with the same accounts as before."
    ;;
  fresh)
    need_env; need_release; lock
    id="$(wait_db)"
    [ "$(table_count "$id")" = "0" ] || die "The database already has data; use: $0 start"
    up_all
    echo "Started an empty system. Administrator: $(conf ADMIN_USER), password: ADMIN_PASSWORD in $ENV_FILE"
    ;;
  start)
    need_env; need_release
    id="$(wait_db)"
    [ "$(table_count "$id")" != "0" ] || die "The database is empty. Run '$0 migrate <backup-dir>' (or '$0 fresh' for a new system)."
    up_all; dc ps
    ;;
  stop) need_env; need_release; dc stop ;;
  logs) need_env; dc logs --tail=200 "$@" ;;
  status)
    need_env
    echo "Release: $(conf IMAGE_TAG)   previous: $(conf PREVIOUS_TAG)   site: https://$(conf SITE_DOMAIN)"
    [ -z "$(conf IMAGE_TAG)" ] || dc ps
    echo; free -h | sed -n '1,3p'; echo; df -h "$DIR" | tail -n 1
    echo; echo "Last backups:"; tail -n 3 "$LOG" 2>/dev/null || echo "  none yet"
    ;;
  backup)
    need_env; lock
    LOG_ERRORS=1
    # shellcheck disable=SC2154 # rc is assigned inside the trap
    trap 'rc=$?; [ $rc -eq 0 ] || tail -n 1 "$LOG" 2>/dev/null | grep -q " FAILED " || log "FAILED (exit $rc)"' EXIT
    dir="$(do_backup)"
    echo "Backup written to $dir"
    ;;
  update)
    need_env; lock
    [ $# -eq 2 ] || die "Usage: $0 update <archive> <tag>"
    if [ -n "$(db_id)" ]; then before="$(do_backup)"; echo "Backup before update: $before"; fi
    load_release "$1" "$2"
    up_all
    prune_images
    echo "Updated to $2. Previous release $(conf PREVIOUS_TAG) is kept for '$0 rollback'."
    ;;
  rollback)
    need_env; lock
    prev="$(conf PREVIOUS_TAG)"; cur="$(conf IMAGE_TAG)"
    [ -n "$prev" ] || die "No previous release is recorded."
    docker image inspect "trade-platform-backend:$prev" "trade-platform-frontend:$prev" > /dev/null 2>&1 || die "Images for $prev are gone."
    set_conf IMAGE_TAG "$prev"; set_conf PREVIOUS_TAG "$cur"
    dc up -d --wait --wait-timeout 180 \
      || die "The previous release did not start. If the new release changed the database, restore the backup taken before the update: $0 restore <backup-dir>"
    echo "Rolled back to $prev."
    ;;
  restore)
    need_env; need_release; lock
    [ $# -eq 1 ] || die "Usage: $0 restore <backup-dir>"
    src="$(resolve_backup "$1")"; verify_backup "$src"
    echo "This replaces ALL current data with backup $(manifest_value "$src" created). A safety backup is taken first."
    read -r -p "Type RESTORE to continue: " answer
    [ "$answer" = "RESTORE" ] || die "Cancelled."
    safety="$(do_backup)"; echo "Safety backup: $safety"
    dc stop gateway frontend backend
    id="$(wait_db)"
    sql "$id" "SET client_min_messages TO warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public;" > /dev/null
    restore_into "$id" "$src"
    counts="$(check_counts "$id" "$src")"
    echo "Restored: $counts"
    up_all
    ;;
  offsite)
    # The application warns administrators when no copy reached the office PC for 3 days (BACKUP_OFFSITE_CHECK).
    need_env
    [ $# -eq 1 ] && [[ "$1" =~ ^[0-9]{8}-[0-9]{6}$ ]] || die "Usage: $0 offsite <YYYYMMDD-HHMMSS>"
    [ -f "$BACKUP_DIR/$1/manifest.txt" ] || die "No backup $1 on this server."
    id="$(db_id)"; [ -n "$id" ] || die "The database is not running."
    sql "$id" "INSERT INTO t_backup_offsite(folder) VALUES('$1');" > /dev/null
    echo "Recorded the office copy of $1."
    ;;
  *) sed -n '5,16p' "$0"; exit 1 ;;
esac
