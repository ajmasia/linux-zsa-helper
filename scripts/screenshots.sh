#!/usr/bin/env bash
# Draws the images of docs/images again, from a layout of the tests. Only needed after changing the overlay.
set -euo pipefail

cd "$(dirname "$0")/.."
pnpm build:tests
gjs -m dist-tests/scripts/screenshots.js tests/fixtures/oryx-graphql-aOa9o-m57ozV.json docs/images
