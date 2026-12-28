#!/usr/bin/env bash
# Checks the app in headless GNOME Shells with their own home, settings, bus and runtime folder, and a
# fake keyboard. Nothing opens in the real session, and nothing of it gets in (`env -i`).
#
# Usage: pnpm test:shell [folder for the screenshots and logs]
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
boxes="$(mktemp -d)"
trap 'rm -rf "$boxes"' EXIT
results="$(realpath -m "${1:-$boxes/results}")"

# name, check, scale of each monitor, options of the shell
run() {
    local box="$boxes/$1" out="$results/$1"
    mkdir -p "$out" "$box"/{home,config,cache,state} "$box/data/gnome-shell/extensions"
    mkdir -m 700 "$box/run"
    # What an earlier run left would be counted again.
    rm -f "$out"/*.{txt,log,err,png}
    ln -s "$here/probe@zsa-helper" "$box/data/gnome-shell/extensions/"
    env -i PATH=/usr/bin:/bin LANG=C.UTF-8 USER="$USER" SHELL=/bin/bash \
        XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME \
        HOME="$box/home" XDG_CONFIG_HOME="$box/config" XDG_DATA_HOME="$box/data" \
        XDG_CACHE_HOME="$box/cache" XDG_STATE_HOME="$box/state" XDG_RUNTIME_DIR="$box/run" \
        PROBE_CHECK="$2" PROBE_SCALES="$3" PROBE_OUT="$out" SHELL_OPTIONS="${4:-}" \
        PROBE_APP="$here/../dist-tests/tests-shell/fake-app.js" PROBE_TARGET="$here/../dist-tests/tests-shell/target.js" \
        dbus-run-session -- bash -c '
            gsettings set org.gnome.shell enabled-extensions "[\"probe@zsa-helper\"]"
            gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
            gsettings set org.gnome.mutter experimental-features "[\"scale-monitor-framebuffer\", \"xwayland-native-scaling\"]"
            timeout 50 gnome-shell --headless --wayland $SHELL_OPTIONS \
                --virtual-monitor 1920x1080 --virtual-monitor 1920x1080 >"$PROBE_OUT/shell.log" 2>&1 &
            shell=$!
            while kill -0 "$shell" 2>/dev/null && ! grep -qs "^DONE" "$PROBE_OUT/result.txt"; do sleep 0.1; done
            kill "$shell" 2>/dev/null || true
            wait "$shell" 2>/dev/null || true
        ' >"$out/bus.log" 2>&1
}

names=(window no-xwayland overlay-1 overlay-1.75 overlay-mixed)
run window window 1,1 &
run no-xwayland no-xwayland 1,1 --no-x11 &
run overlay-1 overlay 1,1 &
run overlay-1.75 overlay 1.75,1.75 &
run overlay-mixed overlay 1.75,1 &
wait

failed=0
for name in "${names[@]}"; do
    echo "== $name"
    out="$results/$name"
    cat "$out/result.txt" 2>/dev/null || tail -20 "$out/shell.log"
    cat "$out/app.err" 2>/dev/null || true
    grep -qs '^DONE' "$out/result.txt" && ! grep -q '^FAIL' "$out/result.txt" || failed=1
done
exit "$failed"
