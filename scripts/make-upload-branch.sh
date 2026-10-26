#!/bin/sh
# Builds the public upload branch `upload-clean`: ONE orphan commit holding the current tree with the two session-id files
# replaced by scrubbed copies (docs/hashes/rev7-scrubbed.sha256 pins them). The old history (which has session ids in file
# names and contents) is not part of it; the current branch (main) is not touched. Never pushes.
#   sh scripts/make-upload-branch.sh              (aborts if upload-clean exists; FORCE=1 deletes and rebuilds it)
set -e
cd "$(dirname "$0")/.."
BR=upload-clean
orig=$(git rev-parse --abbrev-ref HEAD)
[ -z "$(git status --porcelain)" ] || { echo "working tree not clean: commit first" >&2; exit 1; }
if git rev-parse --verify -q "$BR" >/dev/null; then
  [ "$FORCE" = 1 ] && git branch -D "$BR" || { echo "$BR exists (FORCE=1 to rebuild)" >&2; exit 1; }
fi
src=$(git rev-parse --short HEAD)
git checkout -q --orphan "$BR"
for f in media/import-sample.json media/import-live-table.json; do
  sed -E 's/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/qa-sofa/g' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
git add -A
sh scripts/check-protected.sh
sh scripts/audit-upload.sh --public
git commit -q -m "Maker CAD: initial public snapshot (single commit; scrubbed copy of the source tree at $src)

Built by scripts/make-upload-branch.sh. The private development history is not included.
The two rev7-locked sample files carry a scrubbed 'source' field (see docs/hashes/rev7-scrubbed.sha256 and scripts/check-protected.sh)."
git checkout -q -f "$orig"
echo "built $BR at $(git rev-parse --short $BR) from $src; back on $orig. Not pushed."
