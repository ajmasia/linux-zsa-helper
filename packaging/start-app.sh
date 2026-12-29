#!/usr/bin/env bash
# Starts the app that is installed and its overlay, checks that they go on running, and quits. It needs a session
# of its own, with D-Bus and a screen, which the checks of the packages give it: never the one of the user.
# Each wait has two minutes, for virtual machines without acceleration.
set -u

zsa-helper >/tmp/app.log 2>&1 &
app=$!
owned() { gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus -m org.freedesktop.DBus.NameHasOwner dev.ajmasia.ZsaHelper | grep -q true; }
for _ in $(seq 600); do owned && break; sleep 0.2; done
owned || exit 1
overlay() { pgrep -f 'zsa-helper/.*overlay/main.js'; }
for _ in $(seq 600); do overlay >/dev/null && break; sleep 0.2; done
first="$(overlay)" || exit 1
# The app starts it again if it fails, so it has to be the same one.
sleep 4
[[ "$(overlay)" == "$first" ]] || exit 1
! grep 'JS ERROR' /tmp/app.log || exit 1
# With what the app itself was started with: without TLS, it cannot download the layout.
# shellcheck disable=SC2016
xargs -0 -a "/proc/$app/environ" sh -c 'exec env -i "$@" gjs -c "if (!imports.gi.Gio.TlsBackend.get_default().supports_tls()) throw new Error(\"There is no TLS\")"' _ || exit 1
gapplication action dev.ajmasia.ZsaHelper quit
wait "$app"
