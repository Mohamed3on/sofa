#!/usr/bin/env bash
# Run on the box as root by app-deploy (bjj-stats server/box/app-deploy.sh), from a clean checkout of the commit CI
# tested: copies the server in, installs its units, restarts it and smoke-tests it.
#   /opt/sofa/        ← server.ts, api/, lib/, scripts/ (this rsync target)
#   /opt/sofa/.env    ← XTREAM_*, PLAYLIST_TOKEN, EPG_URLS, TYPESAFE_API_KEY; never synced
#   /opt/sofa/.cache/ ← the box's own data (feed quality, learned competitions, guide matches,
#                       library, …), written by the server and its jobs; never synced
set -euo pipefail
APP_DIR=/opt/sofa

rsync -a --delete server.ts api lib scripts "$APP_DIR/"
cp deploy/*.service deploy/*.timer /etc/systemd/system/
# ffprobe for the feed-quality timers (scripts/probe-box.sh)
command -v ffprobe >/dev/null || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ffmpeg >/dev/null)
chown -R sofa:sofa $APP_DIR && systemctl daemon-reload && systemctl enable --now sofa-library.timer sofa-probe.timer sofa-probe-live.timer && systemctl enable sofa && systemctl restart sofa

# A playlist build proves the server, the token and the provider all work.
[[ $(curl -sf --retry 5 --retry-connrefused --retry-delay 2 --max-time 120 \
  "http://127.0.0.1:8790/api/playlist?t=$(sed -n s/^PLAYLIST_TOKEN=//p $APP_DIR/.env)") == '#EXTM3U'* ]] || { echo "smoke test: no playlist" >&2; exit 1; }
