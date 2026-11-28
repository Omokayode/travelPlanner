#!/usr/bin/env bash
# Refresh the place cache for every region listed in osm/regions.txt (one Geofabrik path per
# line, e.g. north-america/us/wisconsin; # comments allowed). Meant for a monthly cron:
#
#   0 4 3 * *  cd /opt/travelplanner/src && scripts/poi-refresh.sh >> /var/log/tp-poi-refresh.log 2>&1
#
# Low on disk/RAM friendly: node locations go to a temporary file instead of memory, and each
# download is deleted after its import (set OSM_KEEP=1 to keep them for faster re-runs).
# Env as poi-import.sh (DB_CONTAINER, OSM_DIR).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dir="${OSM_DIR:-$(pwd)/osm}"
list="$dir/regions.txt"
[ -f "$list" ] || { echo "no $list — add one Geofabrik region path per line"; exit 1; }
status=0
while IFS= read -r line; do
  region="$(echo "${line%%#*}" | xargs)"
  [ -n "$region" ] || continue
  echo "== $(date -Is) $region"
  if POI_INDEX_FILE="$dir/.nodes.idx" "$here/poi-import.sh" "$region"; then
    [ "${OSM_KEEP:-0}" = 1 ] || rm -f -- "$dir/$(basename "$region")-latest.osm.pbf"
  else
    echo "!! $region failed"; status=1
  fi
done < "$list"
exit $status
