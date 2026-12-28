#!/bin/sh
# Linux VM operator commands. Compose parses secrets; do not source the env file.
set -eu
cd "$(dirname "$0")/.."
umask 077
compose() { docker compose --env-file "${RADAR_ENV_FILE:-.env.production}" -f compose.vm.yaml "$@"; }
check() { compose config --format json | python3 deploy/preflight.py; }
# Recreate to verify the current key before downtime.
check_agent() { compose up -d --no-deps --force-recreate --wait --wait-timeout 160 datadog-agent; }
start() {
    # Compose leaves previously enabled profile containers running.
    services=$(compose config --services)
    if ! printf '%s\n' "$services" | grep -Fxq waha; then
        compose --profile waha stop waha
    fi
    compose up -d --no-build --wait --wait-timeout 240
}
usage() {
    echo "Usage: sh scripts/radar-vm.sh check|build|start|status|backup|upgrade|restore DUMP --confirm|rollback RELEASE DUMP --confirm" >&2
    exit 2
}
check_images() {
    images=$(compose config --images)
    for image in $images; do
        case "$image" in radar-api:*|radar-web:*) docker image inspect "$image" >/dev/null ;; esac
    done
}
action=${1:-}
case "$action" in
    check) check; exit ;;
    status) compose ps -a; exit ;;
    build) compose build api web; exit ;;
    start|upgrade|backup|restore|rollback) ;;
    *) usage ;;
esac
# Serialize maintenance on this checkout. Scheduled backups take a second lock in /backups.
exec 8<compose.vm.yaml
flock -n 8 || { echo 'Another VM operation is running.' >&2; exit 1; }
check
case "$action" in
    start) check_agent; start ;;
    backup) compose run --rm --no-deps -T backup once ;;
    upgrade)
        check_images
        current=$(compose ps -q api)
        [ -n "$current" ] || { echo 'No running API. Use start for first install.' >&2; exit 1; }
        old=$(docker inspect --format '{{.Config.Image}}' "$current")
        case "$old" in radar-api:*) old=${old#radar-api:} ;; *) exit 1 ;; esac
        if compose config --images | grep -Fxq "radar-api:$old"; then
            echo 'Use a new release tag before upgrading.' >&2
            exit 1
        fi
        check_agent
        echo "Previous release: $old. Saving a verified restore point before migrations."
        compose stop web backup api
        compose run --rm --no-deps -T --entrypoint sh backup /opt/restore.sh snapshot "$old"
        start ;;
    rollback|restore)
        if [ "$action" = rollback ]; then
            [ "$#" -eq 4 ] && [ "$4" = --confirm ] || usage
            release=$2
            file=$3
            compose config --images | grep -Fxq "radar-api:$release" || {
                echo 'Restore the previous env file and RADAR_RELEASE first.' >&2
                exit 1
            }
        else
            [ "$#" -eq 3 ] && [ "$3" = --confirm ] || usage
            file=$2
            release=
        fi
        check_images
        check_agent
        compose up -d --wait --no-deps db
        compose run --rm --no-deps -T --entrypoint sh backup /opt/restore.sh verify "$file" "$release"
        compose stop web backup api
        compose run --rm --no-deps -T --entrypoint sh backup /opt/restore.sh restore "$file" "$release"
        start ;;
esac
