#!/bin/sh
# usage: sh scripts/mutation/run-mutants.sh <mutant-list> "<test command>" [name-prefix ...]
# Applies each mutant (name|file|perl-substitution, one per line) to a scratch copy of the working tree (under
# TMPDIR/mktemp, with node_modules linked), runs the test command there and prints CAUGHT / MISSED / DID NOT APPLY.
# The repo is never touched.
LIST=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); CMD=$2; shift 2
SRC=$(cd "$(dirname "$0")/../.." && pwd)
D=$(mktemp -d "${TMPDIR:-/tmp}/mutcopy.XXXXXX")
(cd "$SRC" && tar cf - --exclude=node_modules --exclude=.git --exclude=media-dev --exclude=dist .) | (cd "$D" && tar xf -)
ln -s "$SRC/node_modules" "$D/node_modules"; cd "$D"
while IFS='|' read -r name file expr; do
  [ -z "$name" ] && continue; case "$name" in \#*) continue;; esac
  if [ $# -gt 0 ]; then m=0; for p in "$@"; do case "$name" in $p*) m=1;; esac; done; [ $m = 1 ] || continue; fi
  cp "$SRC/$file" "$file"; perl -0pi -e "$expr" "$file"
  if cmp -s "$SRC/$file" "$file"; then echo "DID NOT APPLY $name"; continue; fi
  LOG=$(mktemp "${TMPDIR:-/tmp}/mut-$name.XXXXXX.log")
  if sh -c "$CMD" > "$LOG" 2>&1; then echo "MISSED  $name"; else echo "CAUGHT  $name  ($(grep -m1 -E 'FAIL|Error' "$LOG" | cut -c1-110))"; fi
  rm -f "$LOG"
  cp "$SRC/$file" "$file"
done < "$LIST"
rm -rf "$D"
