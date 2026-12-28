#!/usr/bin/env bash
# Checks the app in a headless GNOME Shell with its own home, settings, bus and runtime folder, and a
# fake keyboard. Nothing opens in the real session, and nothing of it gets in (`env -i`).
#
# Usage: pnpm test:shell [folder for the screenshots and logs]
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
box="$(mktemp -d)"
trap 'rm -rf "$box"' EXIT
out="$(realpath -m "${1:-$box/out}")"
mkdir -p "$out" "$box"/{home,config,cache,state} "$box/data/gnome-shell/extensions"
mkdir -m 700 "$box/run"
rm -f "$out/result.txt"
ln -s "$here/probe@zsa-helper" "$box/data/gnome-shell/extensions/"

env -i PATH=/usr/bin:/bin LANG=C.UTF-8 USER="$USER" SHELL=/bin/bash \
    XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME \
    HOME="$box/home" XDG_CONFIG_HOME="$box/config" XDG_DATA_HOME="$box/data" \
    XDG_CACHE_HOME="$box/cache" XDG_STATE_HOME="$box/state" XDG_RUNTIME_DIR="$box/run" \
    PROBE_APP="$here/../dist-tests/tests-shell/fake-app.js" PROBE_OUT="$out" \
    dbus-run-session -- bash -c '
        gsettings set org.gnome.shell enabled-extensions "[\"probe@zsa-helper\"]"
        gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
        timeout 50 gnome-shell --headless --wayland --virtual-monitor 1280x800 >"$PROBE_OUT/shell.log" 2>&1 &
        shell=$!
        while kill -0 "$shell" 2>/dev/null && ! grep -qs "^DONE" "$PROBE_OUT/result.txt"; do sleep 0.1; done
        kill "$shell" 2>/dev/null || true
        wait "$shell" 2>/dev/null || true
    ' >"$out/bus.log" 2>&1

cat "$out/result.txt" || { tail -20 "$out/shell.log"; exit 1; }
cat "$out/app.err"
grep -q '^DONE' "$out/result.txt" && ! grep -q '^FAIL' "$out/result.txt"
