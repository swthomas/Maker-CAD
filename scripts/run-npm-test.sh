#!/usr/bin/env bash
# Gauge r116/r117: private maker-npm-* run folder; NODE_COMPILE_CACHE is a FRESH
# path inside it. Never move/rename/delete anything already in the caller's TMPDIR
# (including a pre-existing node-compile-cache).
#
# Known limitation: the *outer* `npm test` CLI writes its own module compile
# cache into the caller's $TMPDIR/node-compile-cache (~96 files under
# v24.*-x64-*/). npm's lib/cli.js calls module.enableCompileCache() on the
# first lines, before any project package.json script or repo .npmrc is read.
# With NODE_COMPILE_CACHE unset, Node defaults to
# path.join(os.tmpdir(), 'node-compile-cache'). package.json script forms
# (env prefix, npm-run-all, etc.) and a repo .npmrc (including node-options)
# cannot redirect or disable that write — they run too late. Only the caller's
# environment (NODE_COMPILE_CACHE=<other-dir> or NODE_DISABLE_COMPILE_CACHE=1)
# set *before* invoking npm can. This wrapper still points children at a
# fresh cache inside the owned folder; it must not pretend the outer npm
# wrote zero entries.
set -euo pipefail
CALLER_TMPDIR="${TMPDIR:-}"
PARENT="${CALLER_TMPDIR}"
if [[ -z "$PARENT" ]]; then
  PARENT="$(node -e 'process.stdout.write(require("os").tmpdir())')"
fi
PARENT="$(realpath "$PARENT")"
OWN="$(mktemp -d "$PARENT/maker-npm-XXXXXX")"
NCC_DEST="$OWN/node-compile-cache"
mkdir -p "$NCC_DEST"

export TMPDIR="$OWN"
export NODE_COMPILE_CACHE="$NCC_DEST"
export MAKER_NPM_BOOTSTRAP="$OWN"
export MAKER_NPM_PARENT_TMP="$PARENT"
exec node "$(dirname "$0")/run-npm-test.mjs"
