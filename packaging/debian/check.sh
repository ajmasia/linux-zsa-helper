#!/usr/bin/env bash
# Installs the package in a clean Debian, starts the app without a screen, and removes it.
# It changes the system it runs in: only for a container, as root.
#
# Usage: docker run --rm -v "$PWD:/src:ro" debian:trixie /src/packaging/debian/check.sh /src/build/<package>
set -euo pipefail

deb="$(realpath "$1")"
[[ $(id -u) == 0 && -e /.dockerenv ]] || { echo 'Only in a container, as root' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
check() {
    if "${@:2}"; then echo "PASS $1"; else echo "FAIL $1"; exit 1; fi
}
# Everything but the home of the user, and what the tools of the system write for every package.
files() { find /usr /etc /var /opt /root -xdev \( -path /var/lib/dpkg -o -path /var/lib/apt -o -path /var/cache -o -path /var/log \) -prune -o -print | sort; }

apt-get -qq update
# What the app needs comes first, to see only what the package itself leaves.
apt-get -qq install -y --no-install-recommends xvfb xauth dbus-daemon desktop-file-utils udev libglib2.0-bin >/dev/null
needs="$(dpkg-deb -f "$deb" Depends | sed 's/([^)]*)//g; s/|[^,]*//g; s/,/ /g')"
# shellcheck disable=SC2086
apt-get -qq install -y --no-install-recommends $needs >/dev/null
useradd -m tester
files >/tmp/before

check 'it installs' apt-get -qq install -y --no-install-recommends "$deb"
desktop=/usr/share/applications/dev.ajmasia.ZsaHelper.desktop
check 'its entry in the list of apps is right' desktop-file-validate "$desktop"
check 'the icon of the entry is there' test -f "/usr/share/icons/hicolor/scalable/apps/$(sed -n 's/^Icon=//p' "$desktop").svg"
check 'the settings are known' sh -c 'gsettings list-keys dev.ajmasia.ZsaHelper >/dev/null'
check 'the rule of the keyboard is right' udevadm verify --no-style /usr/lib/udev/rules.d/70-zsa-helper.rules

check 'zsa-helper starts the app and its overlay, and quits well' "$(dirname "$0")/../check-start.sh" tester

check 'it is removed' apt-get -qq purge -y zsa-helper
files >/tmp/after
check 'nothing is left behind' diff /tmp/before /tmp/after
