#!/usr/bin/env bash
# Deploy the pushed HEAD to the Hetzner box by hand (CI does it on every push to master).
# The box fetches the commit and runs deploy/box.sh itself (app-deploy, in bjj-stats server/box/).
# Run from the repo root:  SERVER=root@<server-ip> ./deploy/sync.sh
set -euo pipefail

: "${SERVER:?set SERVER=root@<ip>}"
ssh "$SERVER" /usr/local/bin/app-deploy sofa "$(git rev-parse HEAD)"
