#!/bin/sh
# Run inside a one-off backup container with the application stopped.
set -eu
umask 077
cd /backups
if [ "$1" = snapshot ]; then
    release=${2:?Missing previous release}
    case "$release" in *[!A-Za-z0-9_.-]*|.*|-*) exit 1 ;; esac
    export RADAR_SNAPSHOT_RELEASE="$release"
    exec sh /opt/radar/backup.sh once
fi
exec 9>.radar-backup.lock
flock -n 9 || { echo 'Backup in progress' >&2; exit 1; }
file=${2:?Specify a verified dump filename}
if [ -n "${3:-}" ]; then
    case "$3" in *[!A-Za-z0-9_.-]*|.*|-*) exit 1 ;; esac
    cd "releases/$3"
fi
printf '%s\n' "$file" | grep -Eq '^radar-[0-9]{8}-[0-9]{6}\.dump$' || exit 1
[ "${#file}" -eq 26 ] && [ -f "$file" ] && [ ! -L "$file" ] || exit 1
[ "$(sha256sum "$file")" = "$(cat "$file.sha256")" ] || { echo 'Checksum mismatch' >&2; exit 1; }
[ "$1" = verify ] && exit 0
[ "$1" = restore ] || exit 1
stamp=$(date -u +%Y%m%d_%H%M%S)
candidate=radar_candidate_$stamp
prior=radar_previous_$stamp
createdb -O radar "$candidate"
# Never drop the active database. A failed candidate can be inspected separately.
pg_restore --exit-on-error --no-owner --role=radar -d "$candidate" "$file" 2>/dev/null || {
    echo "Restore failed. Active database untouched. Inspect candidate $candidate." >&2
    exit 1
}
psql -X -v ON_ERROR_STOP=1 -d "$candidate" <<'SQL'
SET ROLE radar;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM _sqlx_migrations WHERE success)
        OR EXISTS (SELECT FROM _sqlx_migrations WHERE NOT success)
        OR NOT EXISTS (SELECT FROM personnel WHERE active AND is_admin)
        OR EXISTS (SELECT FROM session) OR EXISTS (SELECT FROM verification)
    THEN RAISE EXCEPTION 'Invalid restore state'; END IF;
END $$;
SQL
# deploy.sh supplies the migration fingerprint recorded on the selected release.
if [ -n "${4:-}" ]; then
    rows=$(psql -XAtq -v ON_ERROR_STOP=1 -d "$candidate" \
        -c "SELECT version, success, encode(checksum,'hex') FROM _sqlx_migrations ORDER BY version")
    digest=$(printf '%s' "$rows" | sha256sum)
    [ "${digest%% *}" = "$4" ] || {
        echo "Migration mismatch. Active database untouched. Inspect candidate $candidate." >&2
        exit 1
    }
fi
psql -X -v ON_ERROR_STOP=1 -d postgres -v candidate="$candidate" -v prior="$prior" <<'SQL'
BEGIN;
REVOKE ALL ON DATABASE :"candidate" FROM PUBLIC;
ALTER DATABASE radar RENAME TO :"prior";
ALTER DATABASE :"candidate" RENAME TO radar;
COMMIT;
SQL
echo "Restored $file. Previous database retained as $prior."
