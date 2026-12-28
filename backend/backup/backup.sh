#!/bin/sh
# Daily PostgreSQL backup with a restore test. "backup.sh once" runs one backup and exits.
# Connection: PGHOST, PGUSER, PGPASSWORD, PGDATABASE. The user needs CREATEDB.
set -u
umask 077

DIR=/backups
CHECK_DB=radar_restore_check
HOUR=${RADAR_BACKUP_HOUR:-1}
KEEP_DAILY=${RADAR_BACKUP_KEEP_DAILY:-14}
KEEP_WEEKLY=${RADAR_BACKUP_KEEP_WEEKLY:-8}
# Jakarta, without needing time zone data.
export TZ=WIB-7

# Sign-in sessions stay out of the files: whoever reads one could otherwise sign in as somebody else.
SECRET_DATA="--exclude-table-data=public.session --exclude-table-data=public.verification"

# One line per fact, so that the live database and the restored copy can be compared.
FACTS="
select 'migration ' || version || ' ' || success || ' ' || encode(checksum, 'hex') from _sqlx_migrations
union all
select 'table ' || schemaname || '.' || tablename || ' ' ||
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', schemaname, tablename),
                                            false, true, '')))[1]::text
from pg_tables where schemaname not in ('pg_catalog', 'information_schema')
  and tablename not in ('session', 'verification')
order by 1"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

drop_check() { PGOPTIONS="-c client_min_messages=warning" dropdb --if-exists --force "$CHECK_DB"; }

millis() { echo "$(date +%s)000"; }

record() { # state, size, restore checked, error code
    psql -X -q -v ON_ERROR_STOP=1 -v started="$STARTED" -v finished="$(millis)" \
        -v state="$1" -v size="$2" -v checked="$3" -v code="$4" <<'SQL'
insert into backup_runs(started_at, finished_at, state, size_bytes, restore_checked, error_code)
values (:started, :finished, :'state', nullif(:'size', '')::bigint, :checked, nullif(:'code', ''));
SQL
}

# The dump and the facts come from one snapshot, so writes during the backup do not matter.
dump() {
    PARTIAL="$1.partial" psql -X -q -At -v ON_ERROR_STOP=1 <<SQL
begin isolation level repeatable read;
select pg_export_snapshot() as snapshot \\gset
\\setenv SNAPSHOT :snapshot
\\! pg_dump -Fc $SECRET_DATA --snapshot="\$SNAPSHOT" -f "\$PARTIAL" && touch "\$PARTIAL.done"
\\o $WORK/live
$FACTS;
\\o
commit;
SQL
    [ -f "$1.partial.done" ]
}

restore_matches() { # file; sets CODE on failure
    CODE=check_create_failed
    drop_check && createdb "$CHECK_DB" || return 1
    CODE=restore_failed
    # Its messages can quote rows, so they stay out of the log.
    pg_restore --exit-on-error --no-owner -d "$CHECK_DB" "$1" 2>"$WORK/restore.err" || return 1
    CODE=restore_mismatch
    psql -X -q -At -v ON_ERROR_STOP=1 -d "$CHECK_DB" -c "$FACTS" >"$WORK/restored" || return 1
    [ -s "$WORK/live" ] && diff "$WORK/live" "$WORK/restored" || return 1
    CODE=
}

# Keeps the newest file of each of the last KEEP_DAILY days and KEEP_WEEKLY weeks that have one.
# Only files this script names are ever touched.
prune() {
    days=0 weeks=0 last_day= last_week=
    for file in $(ls -1 "$DIR" | grep -E '^radar-[0-9]{8}-[0-9]{6}\.dump$' | sort -r); do
        day=${file#radar-}
        day=${day%%-*}
        week=$(date -d "$(echo "$day" | sed -E 's/(....)(..)(..)/\1-\2-\3/')" +%G%V)
        keep=
        if [ "$day" != "$last_day" ]; then
            last_day=$day
            days=$((days + 1))
            [ "$days" -le "$KEEP_DAILY" ] && keep=1
        fi
        if [ "$week" != "$last_week" ]; then
            last_week=$week
            weeks=$((weeks + 1))
            [ "$weeks" -le "$KEEP_WEEKLY" ] && keep=1
        fi
        [ -n "$keep" ] || rm -f "$DIR/$file" "$DIR/$file.sha256"
    done
    ls -1 "$DIR" | grep -E '^radar-[0-9]{8}-[0-9]{6}\.dump\.(partial|partial\.done|unverified)$' |
        while read -r file; do rm -f "$DIR/$file"; done
}

fail() { # error code
    log "Backup failed: $1"
    record failed "" false "$1" || log "The failure could not be recorded."
    return 1
}

backup() {
    STARTED=$(millis)
    name="radar-$(date +%Y%m%d-%H%M%S).dump"
    file="$DIR/$name"
    dump "$file" || { rm -f "$file.partial" "$file.partial.done"; fail dump_failed; return 1; }
    rm -f "$file.partial.done"
    size=$(stat -c %s "$file.partial")
    restore_matches "$file.partial"
    restored=$?
    drop_check || log "The check database could not be dropped."
    if [ "$restored" -ne 0 ]; then
        # The latest one is kept for a look, but never counted as a backup.
        rm -f "$DIR"/radar-????????-??????.dump.unverified
        mv "$file.partial" "$file.unverified"
        fail "$CODE"
        return 1
    fi
    # Publish only verified files. A cancelled restore check must not suppress the next run.
    hash=$(sha256sum "$file.partial") &&
        printf '%s  %s\n' "${hash%% *}" "$name" >"$file.sha256" &&
        mv "$file.partial" "$file" || { fail write_failed; return 1; }
    if [ -n "${RADAR_SNAPSHOT_RELEASE:-}" ]; then
        case "$RADAR_SNAPSHOT_RELEASE" in *[!A-Za-z0-9_.-]*|.*|-*) return 1 ;; esac
        archive="$DIR/releases/$RADAR_SNAPSHOT_RELEASE"
        mkdir -p "$archive" && cp "$file" "$file.sha256" "$archive/" &&
            (cd "$archive" && sha256sum -c "$name.sha256") || { fail write_failed; return 1; }
        log "Rollback point: $RADAR_SNAPSHOT_RELEASE $name"
    fi
    record ok "$size" true "" || { log "The backup is complete but could not be recorded."; return 1; }
    prune
    log "Backup complete: $name ($size bytes), restore checked."
}

# One run at a time: two would share the check database.
run() (
    flock -n 9 || { log "Another backup is running."; exit 1; }
    WORK=$(mktemp -d) || exit 1
    trap 'drop_check >/dev/null 2>&1; rm -rf "$WORK"' EXIT
    trap 'exit 1' INT TERM
    backup
) 9>"$DIR/.radar-backup.lock"

if [ -z "${RADAR_BACKUP_DIR:-}" ] || [ ! -d "$DIR" ]; then
    log "Set RADAR_BACKUP_DIR to a folder on the host."
    exit 1
fi
if [ "${PGDATABASE:-}" = "$CHECK_DB" ] || [ -z "${PGDATABASE:-}" ]; then
    log "PGDATABASE must name the application database."
    exit 1
fi

whole() { # value, lowest, highest
    case "$1" in "" | *[!0-9]* | ?????*) return 1 ;; esac
    [ "$1" -ge "$2" ] && [ "$1" -le "$3" ]
}
if ! whole "$HOUR" 0 23 || ! whole "$KEEP_DAILY" 1 9999 || ! whole "$KEEP_WEEKLY" 0 9999; then
    log "RADAR_BACKUP_HOUR must be 0 to 23, RADAR_BACKUP_KEEP_DAILY at least 1, RADAR_BACKUP_KEEP_WEEKLY at least 0."
    exit 1
fi

if [ "${1:-}" = once ]; then
    run
    exit
fi

# As the first process of the container it would otherwise ignore "docker stop".
trap 'exit 0' INT TERM
log "Daily backup at $HOUR:00 Jakarta."
tried=
while true; do
    today=$(date +%Y%m%d)
    # A server that was off at the planned time catches up as soon as it starts.
    if [ "$(date +%-H)" -ge "$HOUR" ] && [ "$tried" != "$today" ]; then
        tried=$today
        ls "$DIR"/radar-"$today"-*.dump >/dev/null 2>&1 || run
    fi
    sleep 60 &
    wait $!
done
