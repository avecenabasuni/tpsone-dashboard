#!/bin/sh
# VM entry point. Never source .env.production or enable shell tracing here.
set -eu
umask 077
cd "$(dirname "$0")"
for tool in python3 docker flock; do
    command -v "$tool" >/dev/null || { echo "Install $tool on the Linux VM first." >&2; exit 1; }
done
exec 8<compose.vm.yaml
flock -n 8 || { echo "Another RADAR VM operation is running." >&2; exit 1; }
if [ "${1:-}" = trial ]; then
    shift
    exec python3 -B deploy/trial.py "$@"
fi
exec python3 -B deploy/vm.py "$@"
