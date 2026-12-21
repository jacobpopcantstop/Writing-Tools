#!/usr/bin/env bash
# Rebuilds joterie.css and thisbutthat.css. Run it after changing Tailwind
# classes in Joterie.html or ThisButThat.html; the result is committed, so
# the site itself still needs no build step.
set -euo pipefail
cd "$(dirname "$0")/.."
TAILWIND="${TAILWIND:-npx --yes tailwindcss@3.4.16}"
for tool in joterie thisbutthat; do
  $TAILWIND -c "scripts/tailwind/$tool.config.js" -i scripts/tailwind/input.css -o "$tool.css" --minify
done
