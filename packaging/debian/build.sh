#!/usr/bin/env bash
# Builds the package for Debian 13 and later.
#
# Usage: pnpm deb [folder of the package, `build` if it is not given]
set -euo pipefail

out="$(realpath -m "${1:-build}")"
cd "$(dirname "$0")/../.."
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
chmod 755 "$root"
umask 022

packaging/install.sh "$root"
doc="$root/usr/share/doc/zsa-helper"
install -Dm644 packaging/debian/copyright -t "$doc"
gzip -9n <CHANGELOG.md >"$doc/changelog.gz"

install -d "$root/DEBIAN"
size="$(du -sk --exclude=DEBIAN "$root" | cut -f1)"
sed "s/@VERSION@/$version/; s/@SIZE@/$size/" packaging/debian/control >"$root/DEBIAN/control"
(cd "$root" && find usr -type f -print0 | sort -z | xargs -0 md5sum) >"$root/DEBIAN/md5sums"

# The same code gives the same package.
SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct 2>/dev/null || date +%s)}"
export SOURCE_DATE_EPOCH
find "$root" -print0 | xargs -0 touch -hd "@$SOURCE_DATE_EPOCH"
mkdir -p "$out"
dpkg-deb --root-owner-group -Zxz --build "$root" "$out/zsa-helper_${version}_all.deb"
