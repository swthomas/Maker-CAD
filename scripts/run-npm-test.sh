#!/usr/bin/env bash
# Gauge r116/r117: private maker-npm-* run folder; NODE_COMPILE_CACHE is a FRESH
# path inside it. Never move/rename/delete anything already in the caller's TMPDIR
# (including a pre-existing node-compile-cache).
#
# Known limitation (not fixed from inside the repo): the *outer* npm CLI
# writes its own module compile cache before any project package.json script,
# repo .npmrc (including node-options), or this wrapper runs (npm's
# lib/cli.js calls module.enableCompileCache() on its first lines). A
# relative TMPDIR is resolved against cwd, so `TMPDIR=rel npm test` from the
# repo writes into the tree, and this script's later refusal (exit 1) cannot
# undo that. Proven 2026-11-10 (America/Denver), Node v24.22.1, npm 11.21.1,
# DISABLE/NODE_COMPILE_CACHE unset: `npm --version` from the repo → 79
# files (81 entries) under $PWD/<rel>/node-compile-cache/v24.* (70 files /
# 72 entries only from a non-repo cwd). Relative-TMPDIR compile cache is
# npm's own behaviour before any of our code runs. `npm test` (even with a
# script-prefix disable or a repo .npmrc) → 95 files (97 entries).
# NODE_DISABLE_COMPILE_CACHE=1 set *before* npm → nothing written.
# Plain `npm test` with an absolute TMPDIR still adds ~96 entries to
# $TMPDIR/node-compile-cache for the same reason (README-only interim).
# Only the caller's environment (NODE_DISABLE_COMPILE_CACHE=1 or
# NODE_COMPILE_CACHE=<other-dir>) set *before* invoking npm can prevent the
# write. This wrapper still points children at a fresh cache inside the
# owned folder; it must not pretend the outer npm wrote zero entries.
# Inner children get NODE_DISABLE_COMPILE_CACHE=1. Callers should also set it
# (or a private NODE_COMPILE_CACHE) on the outer command, because npm writes
# its cache before any repo file is read:
#   NODE_DISABLE_COMPILE_CACHE=1 npm test
set -euo pipefail
CALLER_TMPDIR="${TMPDIR:-}"
PARENT="${CALLER_TMPDIR}"
if [[ -z "$PARENT" ]]; then
  PARENT="$(node -e 'process.stdout.write(require("os").tmpdir())')"
fi
# Relative TMPDIR would be realpath'd against cwd (the repo). That is how the
# stray ${PROBE2}/ folder landed in the tree (code review H1). Refuse it.
if [[ "$PARENT" != /* ]]; then
  echo "run-npm-test.sh: TMPDIR must be an absolute path (got: ${PARENT@Q})" >&2
  echo "A relative TMPDIR is resolved against the repo and can write test output into the tree." >&2
  exit 1
fi
if [[ ! -d "$PARENT" ]]; then
  echo "run-npm-test.sh: TMPDIR is not a directory: ${PARENT@Q}" >&2
  exit 1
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
