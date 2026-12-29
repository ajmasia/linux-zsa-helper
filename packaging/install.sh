#!/usr/bin/env bash
# Builds the app and copies its files as a package has them. Every package uses it.
#
# Usage: packaging/install.sh <root of the package> [prefix, /usr if it is not given]
set -euo pipefail

root="$(realpath -m "${1:?the root of the package is missing}")"
root="${root%/}"
prefix="${2:-/usr}"
cd "$(dirname "$0")/.."

id=dev.ajmasia.ZsaHelper
share="$root$prefix/share"
# To a new folder, as `dist` keeps files that are gone from the code.
rm -rf "$share/zsa-helper"
node_modules/.bin/tsc --outDir "$share/zsa-helper"
packaging/version.sh >"$share/zsa-helper/version"

install -d "$root$prefix/bin"
printf '#!/bin/sh\nexec gjs -m %s/share/zsa-helper/main.js "$@"\n' "$prefix" >"$root$prefix/bin/zsa-helper"
chmod 755 "$root$prefix/bin/zsa-helper"

install -Dm644 "data/$id.desktop" -t "$share/applications"
install -Dm644 "data/$id.gschema.xml" -t "$share/glib-2.0/schemas"
install -Dm644 "data/icons/$id.svg" -t "$share/icons/hicolor/scalable/apps"
install -Dm644 "data/icons/$id-symbolic.svg" "data/icons/$id-disconnected-symbolic.svg" -t "$share/icons/hicolor/symbolic/apps"
install -Dm644 data/70-zsa-helper.rules -t "$root$prefix/lib/udev/rules.d"
