#!/usr/bin/env bash
# Rebuilds the libraries behind live co-writing and compressed storage from npm.
# The results are committed, so the site itself still needs no build step.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp scripts/vendor/*.js "$WORK/"
cd "$WORK"
npm init -y >/dev/null
npm install --silent --no-audit --no-fund yjs@13.6.33 lib0@0.2.121 trystero@0.27.0 esbuild@0.28.2 lz-string@1.5.0
cp node_modules/lz-string/libs/lz-string.min.js node_modules/lz-string/LICENSE "$ROOT/vendor/lz-string/"
npx esbuild yjs.js --bundle --minify --format=iife --global-name=WTYjs --target=es2022 --legal-comments=none --outfile="$ROOT/vendor/yjs/yjs.min.js"
npx esbuild trystero.js --bundle --minify --format=iife --global-name=WTPeer --target=es2022 --legal-comments=none --outfile="$ROOT/vendor/trystero/trystero.min.js"
