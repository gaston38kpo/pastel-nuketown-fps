#!/usr/bin/env bash
# POSIX wrapper for scripts/build.mjs, which bundles
# node_modules/three/build/three.min.js and the manifest-ordered src/ modules into index.html.
set -euo pipefail
cd "$(dirname "$0")"
exec node scripts/build.mjs "$@"
