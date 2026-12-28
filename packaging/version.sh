#!/usr/bin/env bash
# Tells the version of the app. Only the commit of a release has the one of package.json alone; any other has
# its own, which grows with each commit: `0.1.0~dev12` before 0.1.0 and `0.1.0+dev12` after it, in the order of Debian.
set -euo pipefail

cd "$(dirname "$0")/.."
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)"
# The code of a release comes without its history, and the folder may be inside another repository.
if [[ "$(git rev-parse --show-toplevel 2>/dev/null)" == "$(pwd -P)" ]] && ! git tag --points-at HEAD | grep -qxF "v$version"; then
    mark='~'
    [[ -z "$(git tag --list "v$version")" ]] || mark='+'
    version+="${mark}dev$(git rev-list --count HEAD)"
fi
echo "$version"
