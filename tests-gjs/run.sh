#!/usr/bin/env bash
# Runs the tests of GJS, once they are built. What they write goes away with them.
set -euo pipefail

folder="$(mktemp -d)"
trap 'rm -rf "$folder"' EXIT
TMPDIR="$folder" GSETTINGS_BACKEND=memory gjs -m "$(dirname "$0")/../dist-tests/tests-gjs/main.js"
