#!/usr/bin/env bash
# Checks the app in headless GNOME Shells with their own home, settings, bus and runtime folder, and a
# fake keyboard. Nothing opens in the real session, and nothing of it gets in (`env -i`).
#
# Usage: pnpm test:shell [folder for the screenshots and logs] [names of the checks to run, in quotes]
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
boxes="$(mktemp -d)"
clean() {
    # The document portal mounts a folder in the runtime one.
    for mount in "$boxes"/*/run/doc; do fusermount3 -u "$mount" 2>/dev/null || true; done
    rm -rf --one-file-system "$boxes"
}
trap clean EXIT
results="$(realpath -m "${1:-$boxes/results}")"

# name, check, scale of each monitor, options of the shell
run() {
    local box="$boxes/$1" out="$results/$1"
    mkdir -p "$out" "$box"/{home,config,cache,state,tmp} "$box/data/gnome-shell/extensions"
    mkdir -m 700 "$box/run"
    # What an earlier run left would be counted again, and its orders obeyed.
    rm -f "$out"/*.{txt,log,err,png} "$out"/keyboard*
    if [[ $1 == shortcut* || $1 == preferences ]]; then
        # The desktop only takes shortcuts of apps with a desktop file, and opening at login needs one.
        mkdir -p "$box/data/applications"
        printf '[Desktop Entry]\nType=Application\nName=ZSA Helper\nExec=true\n' >"$box/data/applications/dev.ajmasia.ZsaHelper.desktop"
    fi
    ln -s "$here/probe@zsa-helper" "$box/data/gnome-shell/extensions/"
    if [[ $1 == tray* ]]; then
        # The one of the computer, which the check switches on in its own shell.
        local id=appindicatorsupport@rgcjonas.gmail.com folder
        for folder in "$HOME/.local/share" /usr/share; do
            [[ ! -d $folder/gnome-shell/extensions/$id ]] || { ln -s "$folder/gnome-shell/extensions/$id" "$box/data/gnome-shell/extensions/"; break; }
        done
    fi
    env -i PATH=/usr/bin:/bin LANG=C.UTF-8 USER="$USER" SHELL=/bin/bash \
        XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME \
        HOME="$box/home" XDG_CONFIG_HOME="$box/config" XDG_DATA_HOME="$box/data" \
        XDG_CACHE_HOME="$box/cache" XDG_STATE_HOME="$box/state" XDG_RUNTIME_DIR="$box/run" TMPDIR="$box/tmp" \
        PROBE_CHECK="$2" PROBE_SCALES="$3" PROBE_OUT="$out" SHELL_OPTIONS="${4:-}" \
        PROBE_APP="$here/../dist-tests/tests-shell/fake-app.js" PROBE_TARGET="$here/../dist-tests/tests-shell/target.js" \
        dbus-run-session -- bash -c '
            gsettings set org.gnome.shell enabled-extensions "[\"probe@zsa-helper\"]"
            gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
            gsettings set org.gnome.mutter experimental-features "[\"scale-monitor-framebuffer\", \"xwayland-native-scaling\"]"
            timeout 75 gnome-shell --headless --wayland $SHELL_OPTIONS \
                --virtual-monitor 1920x1080 --virtual-monitor 1920x1080 >"$PROBE_OUT/shell.log" 2>&1 &
            shell=$!
            while kill -0 "$shell" 2>/dev/null && ! grep -qs "^DONE" "$PROBE_OUT/result.txt"; do sleep 0.1; done
            kill "$shell" 2>/dev/null || true
            wait "$shell" 2>/dev/null || true
        ' >"$out/bus.log" 2>&1
}

checks=(
    "window window 1,1"
    "no-xwayland no-xwayland 1,1 --no-x11"
    "preferences preferences 1,1"
    "base-layer base-layer 1,1"
    "screens screens 1,1"
    "screenshots screenshots 1,1"
    "shortcut-tool screenshot-tool 1,1"
    "peek peek 1,1"
    "drag-1 drag 1,1"
    "drag-mixed drag 1.75,1"
    "first-start first-start 1,1"
    "in-use-1 screen-in-use 1,1"
    "in-use-mixed screen-in-use 1.75,1"
    "tray tray 1,1"
    "tray-start tray-start 1,1"
    "shortcut shortcut 1,1"
    "shortcut-refused shortcut-refused 1,1"
    "overlay-1 overlay 1,1"
    "overlay-1.75 overlay 1.75,1.75"
    "overlay-mixed overlay 1.75,1"
)
# In one line, and nothing if it is blank.
read -r -d '' -a wanted <<<"${2:-}" || true
for name in "${wanted[@]}"; do
    if [[ " ${checks[*]%% *} " != *" $name "* ]]; then
        echo "There is no check called $name" >&2
        exit 1
    fi
done
names=()
for check in "${checks[@]}"; do
    read -r -a options <<<"$check"
    ((${#wanted[@]} == 0)) || [[ " ${wanted[*]} " == *" ${options[0]} "* ]] || continue
    names+=("${options[0]}")
    # More at once make the computer too slow for their waits.
    (($(jobs -rp | wc -l) < 4)) || wait -n
    run "${options[@]}" &
done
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
