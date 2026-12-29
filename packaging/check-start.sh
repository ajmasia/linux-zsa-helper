#!/usr/bin/env bash
# Starts the app that is installed, without a screen, and checks that it and its overlay go on running, and that
# it quits well. The checks of every package use it, in a container.
#
# Usage: packaging/check-start.sh <user that starts it>
set -euo pipefail

[[ $(id -u) == 0 && -e /.dockerenv ]] || { echo 'Only in a container, as root' >&2; exit 1; }

timeout 40 runuser -u "$1" -- env HOME="/home/$1" xvfb-run -a dbus-run-session -- bash "$(realpath "$(dirname "$0")")/start-app.sh" >/tmp/start.log 2>&1 ||
    { cat /tmp/start.log /tmp/app.log; exit 1; }
