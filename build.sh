#!/usr/bin/env bash
# POSIX wrapper for scripts/build.mjs, which bundles
# node_modules/three/build/three.min.js, the shared modules and src/ into index.html.
set -euo pipefail
cd "$(dirname "$0")"
exec node scripts/build.mjs "$@"
