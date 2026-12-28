#!/bin/sh
# Run from the checkout root. Uses a fresh PostgreSQL and the actual VM proxy.
set -eu
name="radar-stage3-$$"
docker network create "$name" >/dev/null
cleanup() {
    docker rm -fv "$name-api" "$name-web" "$name-db" >/dev/null 2>&1 || true
    docker network rm "$name" >/dev/null
}
trap cleanup EXIT
docker run -d --network "$name" --network-alias db --name "$name-db" \
    -e POSTGRES_PASSWORD=fixture postgres:17-alpine >/dev/null
docker run -d --network "$name" --network-alias web --name "$name-web" \
    -v "$PWD/deploy/nginx.conf:/etc/nginx/nginx.conf:ro" --user nginx \
    --entrypoint nginx nginx:stable-alpine -g 'daemon off;' >/dev/null
docker run --name "$name-api" --network "$name" --network-alias api \
    -v "$PWD/backend:/app/backend:ro" -v "$PWD/shared:/app/shared:ro" \
    -v "$PWD/package.json:/app/package.json:ro" -w /app/backend \
    -v radar-test-cargo:/usr/local/cargo/registry -v radar-test-target:/app/backend/target \
    -e DATABASE_URL=postgres://postgres:fixture@db/postgres \
    -e CARGO_PROFILE_TEST_DEBUG=0 rust:slim-bookworm sh -ec '
        cargo test --locked -- --test-threads=3 integrations:: system::tests ai:: session_and_scope http_tests::notifications::email http_tests::notifications::backups http_tests::contextual::
        cargo test --locked vm_stream_and_gateway -- --ignored
    '
