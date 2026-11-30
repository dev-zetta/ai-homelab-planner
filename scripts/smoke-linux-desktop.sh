#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  echo 'Usage: smoke-linux-desktop.sh <AppImage> <expected GPU data notice>' >&2
  exit 1
fi

if [[ $(id -u) == 0 || $(ip -o link show | wc -l) != 1 ]]; then
  echo 'Run the Linux desktop smoke test as a standard user in a loopback-only network namespace.' >&2
  exit 1
fi
ip -o link show dev lo

image=$(realpath "$1")
expected_notice=$(realpath "$2")
notice='usr/lib/AI Homelab Toolkit/licenses/rightnow-gpu-database.txt'
workspace=$(mktemp -d)
trap 'rm -rf "$workspace"' EXIT

cmp "$expected_notice" "/$notice"
if ! (cd "$workspace" && "$image" --appimage-extract) > "$workspace/appimage-extract.log" 2>&1; then
  tail -n 20 "$workspace/appimage-extract.log" >&2
  exit 1
fi
cmp "$expected_notice" "$workspace/squashfs-root/$notice"
for package in libwebkit2gtk-4.1-0 libjavascriptcoregtk-4.1-0 libgtk-3-0; do
  vendor_notice="usr/share/doc/$package/copyright"
  cmp "/$vendor_notice" "$workspace/squashfs-root/$vendor_notice"
done
diff --brief --recursive /usr/share/common-licenses "$workspace/squashfs-root/usr/share/common-licenses"

check_dashboard() (
  local label=$1 application=$2 profile="$workspace/$1"
  mkdir -p "$profile/runtime"
  chmod 700 "$profile/runtime"
  export GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1
  export XDG_CONFIG_HOME="$profile/config" XDG_CACHE_HOME="$profile/cache"
  export XDG_DATA_HOME="$profile/data" XDG_STATE_HOME="$profile/state" XDG_RUNTIME_DIR="$profile/runtime"

  "$application" > "$profile/app.log" 2>&1 &
  local pid=$!
  trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT

  local attempt window
  for ((attempt = 0; attempt < 60; attempt++)); do
    kill -0 "$pid" 2>/dev/null || break
    if window=$(xwininfo -name 'AI Homelab Toolkit' 2>/dev/null | awk '/Window id:/ {print $4}') &&
       [[ -n "$window" ]] &&
       timeout 3s ffmpeg -nostdin -loglevel error -f x11grab -window_id "$window" -i "$DISPLAY" \
         -frames:v 1 -y "$profile/dashboard.png" 2>> "$profile/capture.log" &&
       timeout 3s tesseract "$profile/dashboard.png" stdout > "$profile/dashboard.txt" 2>> "$profile/capture.log" &&
       grep -Fq 'Plan the machine.' "$profile/dashboard.txt"; then
      printf '%s rendered the planner dashboard offline.\n' "$label"
      exit 0
    fi
    sleep 0.25
  done

  printf '%s did not render the planner dashboard offline.\n' "$label" >&2
  tail -n 20 "$profile/app.log" "$profile/capture.log" "$profile/dashboard.txt" >&2 || true
  exit 1
)

check_dashboard Debian /usr/bin/ai-homelab-planner
check_dashboard AppImage "$workspace/squashfs-root/AppRun"
