#!/usr/bin/env bash
# Tells the version of the app. Only the commit of a release has the one of package.json alone; any other has
# its own, which grows with each commit: `0.1.0~dev12` before 0.1.0 and `0.1.0+dev12` after it, in the order of Debian.
set -euo pipefail

cd "$(dirname "$0")/.."
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)"
# The code of a release comes without its history. With it, a failure of git ends the build: the number of a release
# in a package for trying would keep the next ones, and the release itself, from replacing it.
if [[ -e .git ]]; then
    tags="$(git tag --points-at HEAD)"
    if ! grep -qxF "v$version" <<<"$tags"; then
        released="$(git tag --list "v$version")"
        commits="$(git rev-list --count HEAD)"
        [[ "$(git rev-parse --is-shallow-repository)" == false ]] || echo 'Part of the history is missing, so the number of the version is too low' >&2
        version+="${released:+"+"}"
        [[ -n $released ]] || version+='~'
        version+="dev$commits"
    fi
fi
echo "$version"
