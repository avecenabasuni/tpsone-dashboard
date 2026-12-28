#!/bin/sh
# Sourced by the official Postgres entrypoint on an empty volume only.
(
    set -eu
    case "$RADAR_DB_PASSWORD" in
        *[!a-fA-F0-9]*) echo 'RADAR_DB_PASSWORD must be hexadecimal' >&2; exit 1 ;;
    esac
    [ "${#RADAR_DB_PASSWORD}" -ge 32 ] && [ "${#POSTGRES_PASSWORD}" -ge 32 ] &&
        [ "$RADAR_DB_PASSWORD" != "$POSTGRES_PASSWORD" ] || {
        echo 'Use distinct database passwords of at least 32 characters' >&2
        exit 1
    }
    psql -X -v ON_ERROR_STOP=1 -U postgres -d radar <<'SQL'
\getenv password RADAR_DB_PASSWORD
CREATE ROLE radar LOGIN PASSWORD :'password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
ALTER DATABASE radar OWNER TO radar;
REVOKE ALL ON DATABASE radar FROM PUBLIC;
SQL
)
