#!/usr/bin/env bash
# Deploys the current commit of this repository to the VPS (see docs/ops/deploy-vps.md).
#   scripts/deploy-vps.sh            deploy HEAD
#   scripts/deploy-vps.sh --rollback go back to the previous release
# Needs: ssh access to the server as root (key based).
set -euo pipefail
HOST="${VPS_HOST:-root@69.62.75.146}"
BASE=/opt/SAFHRAutomation

if [ "${1:-}" = "--rollback" ]; then
  ssh "$HOST" "bash $BASE/deploy.sh --rollback"
  exit 0
fi

cd "$(git rev-parse --show-toplevel)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "There are uncommitted changes. Only committed work is deployed; commit or stash first." >&2
  exit 1
fi
SHA=$(git rev-parse --short HEAD)
echo "Deploying $SHA ($(git log -1 --format=%s | cut -c1-70)) to $HOST"
git archive --format=tar.gz HEAD -o "/tmp/saf-release-$SHA.tgz"
scp -q "/tmp/saf-release-$SHA.tgz" "$HOST:/tmp/saf-release-$SHA.tgz"
rm -f "/tmp/saf-release-$SHA.tgz"
ssh "$HOST" "bash $BASE/deploy.sh $SHA /tmp/saf-release-$SHA.tgz"
