#!/usr/bin/env bash
# Builds the package in a clean Arch, installs it, starts the app without a screen, and removes it.
# It changes the system it runs in: only for a container, as root.
#
# Usage: docker run --rm -v "$PWD:/src:ro" archlinux /src/packaging/arch/check.sh
set -euo pipefail

[[ $(id -u) == 0 && -e /.dockerenv ]] || { echo 'Only in a container, as root' >&2; exit 1; }
check() {
    if "${@:2}"; then echo "PASS $1"; else echo "FAIL $1"; exit 1; fi
}
# Everything but the homes, and what the tools of the system write for every package.
files() { find /usr /etc /var /opt /root -xdev \( -path /var/lib/pacman -o -path /var/cache -o -path /var/log \) -prune -o -print | sort; }
quiet() { "$@" >/tmp/command.log 2>&1 || { tail -40 /tmp/command.log; return 1; }; }

useradd -m tester
quiet pacman -Syu --noconfirm --needed base-devel git
# The repository belongs to someone else.
git config --system safe.directory '*'
runuser -u tester -- git clone -q /src /home/tester/src
cd /home/tester/src/packaging/arch
# What the package needs comes first, to see only what it leaves itself.
# shellcheck disable=SC2016
mapfile -t needs < <(bash -c 'source ./PKGBUILD; printf "%s\n" "${depends[@]}" "${makedepends[@]}"')
quiet pacman -S --noconfirm --needed --asdeps "${needs[@]}" xorg-server-xvfb xorg-xauth desktop-file-utils namcap
files >/tmp/before

# The versions that people try go before the release, and those after it, later.
check 'the versions are in order' bash -c '[[ $(vercmp 0.1.0dev9 0.1.0dev10) == -1 && $(vercmp 0.1.0dev10 0.1.0) == -1 && $(vercmp 0.1.0 0.1.0+dev11) == -1 && $(vercmp 0.1.0+dev11 0.1.1dev12) == -1 ]]'
build() { quiet runuser -u tester -- env HOME=/home/tester makepkg; }
check 'makepkg builds it' build
package="$(echo ./*.pkg.tar.*)"
namcap PKGBUILD "$package"
check 'the repository is as it was' test -z "$(runuser -u tester -- git status --porcelain)"
check 'it installs' quiet pacman -U --noconfirm "$package"
desktop=/usr/share/applications/dev.ajmasia.ZsaHelper.desktop
version="$(cat /usr/share/zsa-helper/version)"
check "its version, $version, is the one of the app and of the commit" \
    bash -c '[[ $(pacman -Q zsa-helper) == "zsa-helper ${1//\~}-1" && $1 == "$(runuser -u tester -- /home/tester/src/packaging/version.sh)" ]]' _ "$version"
check 'its entry in the list of apps is right' desktop-file-validate "$desktop"
check 'the icon of the entry is there' test -f "/usr/share/icons/hicolor/scalable/apps/$(sed -n 's/^Icon=//p' "$desktop").svg"
check 'the settings are known' sh -c 'gsettings list-keys dev.ajmasia.ZsaHelper >/dev/null'
check 'the rule of the keyboard is right' udevadm verify --no-style /usr/lib/udev/rules.d/70-zsa-helper.rules
check 'zsa-helper starts the app and its overlay, and quits well' /src/packaging/check-start.sh tester

check 'it is removed' quiet pacman -Rn --noconfirm zsa-helper
files >/tmp/after
check 'nothing is left behind' diff /tmp/before /tmp/after
