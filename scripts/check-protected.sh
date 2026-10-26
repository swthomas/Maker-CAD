#!/bin/sh
# Verifies the rev7 hash-locked files (docs/hashes/rev7-protected.sha256, 343 files: the Rev 7 recliner sources, media/ and
# the fab zips). Every file is checked against its locked hash, with ONE documented exception:
#
#   docs/hashes/rev7-scrubbed.sha256 lists the files whose public (GitHub) copy differs from the locked one. Only
#   media/import-sample.json and media/import-live-table.json: their "source" field carried a real customer session id, which
#   is replaced by "qa-sofa" in the copy on the upload-clean branch (scripts/make-upload-branch.sh does the replacement).
#   A file in that list passes with EITHER its locked hash (the private working tree) OR its scrubbed hash (the public tree),
#   and the output says which. A file in neither state fails, and so does any other file that differs.
#   The scrubbed copy must also contain no session-id-shaped UUID, so the exception can't hide a leak.
cd "$(dirname "$0")/.." || exit 2
LOCK=docs/hashes/rev7-protected.sha256
SCRUB=docs/hashes/rev7-scrubbed.sha256
bad=0; n=0; locked=0; scrubbed=0
while read -r h f; do
  n=$((n + 1))
  got=$(sha256sum "$f" 2>/dev/null | cut -d' ' -f1)
  if [ "$got" = "$h" ]; then continue; fi
  alt=""
  [ -f "$SCRUB" ] && alt=$(awk -v f="$f" '$2 == f { print $1 }' "$SCRUB")
  if [ -n "$alt" ] && [ "$got" = "$alt" ]; then
    if grep -qE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' "$f"; then echo "FAILED (scrubbed copy still holds a UUID): $f"; bad=1; else scrubbed=$((scrubbed + 1)); fi
    continue
  fi
  echo "FAILED: $f"; bad=1
done < "$LOCK"
if [ "$bad" -ne 0 ]; then exit 1; fi
if [ -f "$SCRUB" ]; then
  for f in $(awk '{ print $2 }' "$SCRUB"); do
    h=$(sha256sum "$f" | cut -d' ' -f1)
    if [ "$h" = "$(awk -v f="$f" '$2 == f { print $1 }' "$LOCK")" ]; then locked=$((locked + 1)); fi
  done
fi
echo "rev7 protected files: OK ($n files; $locked of the 2 scrub-listed files are the locked originals, $scrubbed are the scrubbed public copies)"
