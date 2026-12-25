#!/bin/bash
# Build and (re)start production from the commit currently checked out.
#
# This script does not update the checkout. The crontab line does that first, so
# a broken version of this file can always be repaired by pushing a fix to main.
# It must run in a dedicated clone, because that line discards local changes.
# Crontab line and setup: see "Self-hosted deploy" in README.md.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

HEALTH_URL="${HEALTH_URL:-http://localhost:3003/}"
HEALTH_TRIES="${HEALTH_TRIES:-30}"

log() {
    echo "$(date '+%Y-%m-%d %H:%M:%S') - $1"
}

# The commit last deployed successfully. Comparing against this, rather than
# against origin/main, means a failed deploy is retried on the next run.
STAMP=$(git rev-parse --git-path deployed-sha)
HEAD_SHA=$(git rev-parse HEAD)
DEPLOYED=$(cat "$STAMP" 2>/dev/null || true)

if [ "$HEAD_SHA" = "$DEPLOYED" ]; then
    exit 0
fi

trap 'log "Deploy FAILED: ${HEAD_SHA:0:7} (will retry on the next run)"' ERR

log "Deploying ${DEPLOYED:0:7} -> ${HEAD_SHA:0:7}"

docker compose build
docker compose up -d

healthy=
for ((i = 0; i < HEALTH_TRIES; i++)); do
    if curl -fsS -o /dev/null --max-time 5 "$HEALTH_URL" 2>/dev/null; then
        healthy=1
        break
    fi
    sleep 1
done
if [ -z "$healthy" ]; then
    log "No healthy response from $HEALTH_URL"
    false
fi

echo "$HEAD_SHA" > "$STAMP"
log "Deploy complete: ${HEAD_SHA:0:7}"

# Each rebuild leaves the previous image untagged. Remove only this project's.
docker image prune -f --filter label=com.docker.compose.project=officer-votes >/dev/null \
    || log "WARNING: image prune failed"
