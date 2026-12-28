#!/bin/sh
# Usage: sh scripts/test-radar-vm.sh <local-api-image> <local-web-image>
# Test only disposable resources. Never load the operator's production environment.
set -eu
cd "$(dirname "$0")/.."
if [ "${RADAR_ISOLATED_TEST:-}" != yes ]; then
    exec env -i PATH="$PATH" HOME="$HOME" RADAR_ISOLATED_TEST=yes sh "$0" "$@"
fi
[ "$#" -eq 2 ] || exit 2
umask 077
work=$(mktemp -d /tmp/radar-test-XXXXXXXX)
tag=check-$(openssl rand -hex 6)
export COMPOSE_PROJECT_NAME="radar-$tag" RADAR_ENV_FILE="$work/test.env"
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
mkdir "$work/backups" "$work/stack" "$work/stack/scripts" "$work/stack/backend"
cp -R deploy "$work/stack/"
chmod 644 "$work/stack/deploy/init-db.sh"
cp -R backend/backup "$work/stack/backend/"
cp scripts/radar-vm.sh "$work/stack/scripts/"
# Keep the real Agent and health check. Only the Datadog intake is simulated.
sed -e 's/^  telemetry: {}/  telemetry: {internal: true}/' \
    -e '/^      DD_SITE:/a\      DD_DD_URL: http://intake:8000' \
    compose.vm.yaml >"$work/stack/compose.vm.yaml"
cd "$work/stack"
cat >>compose.vm.yaml.tmp <<'EOF'
  intake:
    image: datadog/agent:7.87.0@sha256:209c46fefbac4d297df8aebeb35ffe81a45a98e83a19a822d6f78b583dace2be
    networks: [telemetry]
    healthcheck: {disable: true}
    logging: {driver: none}
    entrypoint: ["sh", "-ec", "mkdir -p /tmp/www/api/v1; echo '{\"valid\":true}' >/tmp/www/api/v1/validate; exec python3 -m http.server 8000 -d /tmp/www"]
EOF
sed -i '/^services:$/r compose.vm.yaml.tmp' compose.vm.yaml
cat >"$RADAR_ENV_FILE" <<EOF
RADAR_RELEASE=$tag
RADAR_WEB_PORT=$port
RADAR_ORIGIN=https://radar.example.org
RADAR_DB_PASSWORD=$(openssl rand -hex 32)
RADAR_DB_ADMIN_PASSWORD=$(openssl rand -hex 32)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
RADAR_INITIAL_ADMIN=fixture@berca.co.id
RADAR_JOBS=off
GOOGLE_CLIENT_ID=fixture
GOOGLE_CLIENT_SECRET=fixture
RADAR_BACKUP_DIR=$work/backups
DD_HOSTNAME=radar-$tag
DD_API_KEY=$(openssl rand -hex 16)
RADAR_BACKUP_HOUR=23
EOF
dc() { docker compose --env-file "$RADAR_ENV_FILE" -f compose.vm.yaml "$@"; }
vm() { sh scripts/radar-vm.sh "$@"; }
sql() { dc exec -T db psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d radar -c "$1"; }
cleanup() {
    dc down -v --timeout 15 || return
    docker image rm "radar-api:$tag" "radar-web:$tag" "radar-api:$tag-next" "radar-web:$tag-next" >/dev/null 2>&1 || true
    # The backup container writes root-owned archives.
    docker run --rm --network none -v "$work:/scratch" postgres:17-alpine sh -c 'rm -rf /scratch/backups/releases'
    cd /tmp
    rm -rf "$work"
}
trap cleanup EXIT
for release in "$tag" "$tag-next"; do
    docker tag "$1" "radar-api:$release"
    docker tag "$2" "radar-web:$release"
done
if BETTER_AUTH_SECRET=short vm check; then exit 1; fi
if DD_API_KEY=bad vm check; then exit 1; fi
if DD_API_KEY='' vm check; then exit 1; fi
if DD_SITE=example.org vm check; then exit 1; fi
if RADAR_WHATSAPP=managed vm check; then exit 1; fi
if COMPOSE_PROFILES=waha vm check; then exit 1; fi
(
    export COMPOSE_PROFILES=waha RADAR_WHATSAPP=managed
    if vm check; then exit 1; fi
    export RADAR_WAHA_API_KEY=$(openssl rand -hex 32)
    if RADAR_WAHA_HMAC="$RADAR_WAHA_API_KEY" vm check; then exit 1; fi
    export RADAR_WAHA_HMAC=$(openssl rand -hex 32)
    vm check
)
dc up -d intake
vm start
url="http://127.0.0.1:$port"
curl -fsS "$url/api/ready" | grep -q '"status":"ok"'
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$url/api/webhooks/waha")" = 404 ]
curl -fsS "$url/funnel" | grep -qi '<!doctype html>'
[ "$(sql 'SELECT count(*) FROM personnel WHERE is_admin AND active')" = 1 ]
[ "$(sql 'SELECT count(*) FROM tenant_members WHERE active')" = 1 ]
[ "$(sql "SELECT rolsuper OR rolcreatedb FROM pg_roles WHERE rolname='radar'")" = f ]
sql 'SELECT max(version) AS migration FROM _sqlx_migrations WHERE success'
api=$(dc ps -q api)
dc stop datadog-agent
curl -fsS "$url/api/ready"
[ "$(dc ps -q api)" = "$api" ]
dc up -d --wait --wait-timeout 160 datadog-agent
dc stop db
[ "$(curl -sS -o /dev/null -w '%{http_code}' "$url/api/ready")" = 503 ]
curl -fsS "$url/api/live"
dc up -d --wait db
curl --retry 10 --retry-delay 2 -fsS "$url/api/health"
vm backup
[ "$(sql "SELECT count(*) FROM backup_runs WHERE state='ok' AND restore_checked")" -gt 0 ]
# Same binary under a fresh tag tests the release switch without needing a registry.
RADAR_RELEASE="$tag-next" vm upgrade
dump=$(dc exec -T backup sh -c 'basename "/backups/releases/$1/"*.dump' sh "$tag")
sql "UPDATE personnel SET short_name='changed' WHERE is_admin"
vm rollback "$tag" "$dump" --confirm
[ "$(sql 'SELECT short_name FROM personnel WHERE is_admin')" = fixture ]
[ "$(sql "SELECT count(*) FROM pg_database WHERE datname LIKE 'radar_previous_%'")" = 1 ]
curl -fsS "$url/api/ready"
echo 'VM smoke passed'
