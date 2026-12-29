#!/usr/bin/env bash
# Starts the app that is installed, without a screen, and checks that it and its overlay go on running, and that
# it quits well. The checks of every package use it, in a container.
#
# Usage: packaging/check-start.sh <user that starts it>
set -euo pipefail

[[ $(id -u) == 0 && -e /.dockerenv ]] || { echo 'Only in a container, as root' >&2; exit 1; }

cat >/tmp/start.sh <<'START'
zsa-helper >/tmp/app.log 2>&1 &
app=$!
owned() { gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus -m org.freedesktop.DBus.NameHasOwner dev.ajmasia.ZsaHelper | grep -q true; }
for _ in $(seq 50); do owned && break; sleep 0.2; done
owned || exit 1
overlay() { pgrep -f 'zsa-helper/.*overlay/main.js'; }
for _ in $(seq 50); do overlay >/dev/null && break; sleep 0.2; done
first="$(overlay)" || exit 1
# The app starts it again if it fails, so it has to be the same one.
sleep 4
[[ "$(overlay)" == "$first" ]] || exit 1
! grep 'JS ERROR' /tmp/app.log || exit 1
gapplication action dev.ajmasia.ZsaHelper quit
wait "$app"
START
timeout 40 runuser -u "$1" -- env HOME="/home/$1" xvfb-run -a dbus-run-session -- bash /tmp/start.sh >/tmp/start.log 2>&1 ||
    { cat /tmp/start.log /tmp/app.log; exit 1; }
