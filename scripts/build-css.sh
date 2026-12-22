#!/usr/bin/env bash
# Rebuilds joterie.css. Run it after changing Tailwind classes in
# Joterie.html; the result is committed, so the site itself still needs no
# build step.
set -euo pipefail
cd "$(dirname "$0")/.."
TAILWIND="${TAILWIND:-npx --yes tailwindcss@3.4.16}"
$TAILWIND -c scripts/tailwind/joterie.config.js -i scripts/tailwind/input.css -o joterie.css --minify
