#!/bin/sh
# Verifies the rev7 hash-locked files (docs/hashes/rev7-protected.sha256, 346 files: the Rev 7 recliner sources, media/ and
# the fab zips). Every file is checked against its locked hash, with ONE documented exception:
#
#   docs/hashes/rev7-scrubbed.sha256 lists the files whose public (GitHub) copy differs from the locked one. Only
#   media/import-sample.json and media/import-live-table.json: their "source" field carried a real customer session id, which
#   is replaced by "qa-sofa" in the copy on the upload-clean branch (scripts/make-upload-branch.sh does the replacement).
#   Those two files now pass only with their scrubbed hash (the public tree). The unscrubbed originals
#   are sha256-denylisted in docs/hashes/rev7-denied.sha256 and fail the check if they come back
#   (Gauge r125). A file in neither the denied nor the scrubbed state fails, and so does any other
#   file that differs. The scrubbed copy must also contain no session-id-shaped UUID, so the
#   exception can't hide a leak.
#
# Official pins (file count, lock root-list hash, denylist hash, and since
# Gauge r146 #1 the byte-exact lock-file hash) always apply (Gauge r138).
# The lock-file pin covers every byte of rev7-protected.sha256 (hash column,
# whitespace, line ends) except the hash fields of the two lines that lock
# this script and scripts/test-import.ts: those two files carry the pin, so
# their own lock hashes can't be inside it (a file can't contain a hash of
# itself). Their fields are read as 64 zeros for the pin, and the per-file
# check below still holds each of the two files to its lock line. Nothing in the tree can switch them off: the old
# docs/hashes/rev7-synthetic.flag switch is retired, and a flag (file, link or
# directory) at that path now FAILS the check (Gauge r143 #1). Synthetic
# fixtures (scripts/test-import.ts) run a temp copy of this script with their
# own pins compiled in. Paths with .., a leading /, a sha256sum * marker,
# or a case-variant root like Media/ are rejected in both the lock and the
# denylist.
cd "$(dirname "$0")/.." || exit 2
LOCK=docs/hashes/rev7-protected.sha256
SCRUB=docs/hashes/rev7-scrubbed.sha256
DENY=docs/hashes/rev7-denied.sha256
SYNTHETIC_FLAG=docs/hashes/rev7-synthetic.flag
EXPECTED_LOCK_FILES=346
OFFICIAL_LOCK_ROOT_SHA256=9d3bf7ed51f9e538d72c25ea53dd1130c6411e39c7f7035be5d5bf478e59617e
OFFICIAL_DENY_SHA256=cb048ed4336a6f85fa27cf4ee8e48a6158cccb70e0d3b9c11f683d269d320a33
OFFICIAL_LOCK_FILE_SHA256=fca1548df8f7a3c67803a5234a1efe796e5161b37454dbcae43499787e3cdc24
bad=0; n=0; locked=0; scrubbed=0

# Gauge r143 #1: the retired synthetic flag must not silently disable the pins.
if [ -e "$SYNTHETIC_FLAG" ] || [ -L "$SYNTHETIC_FLAG" ]; then
  echo "FAILED (docs/hashes/rev7-synthetic.flag is present: it no longer switches off the official pins; its presence fails the check)"
  exit 1
fi

# Normalise the denylist (strip CR, trailing space, /./ in paths) and fail on
# any malformed or conflicting-duplicate line (Gauge r135 M7). Reject ..,
# absolute paths, the sha256sum * marker, and case-variant roots (r138).
deny_norm=$(mktemp) || exit 2
lock_norm=$(mktemp) || exit 2
trap 'rm -f "$deny_norm" "$lock_norm"' EXIT

path_awk='
  function trim(s) {
    gsub(/\r/, "", s)
    sub(/[ 	]+$/, "", s)
    sub(/^[ 	]+/, "", s)
    return s
  }
  function normpath(p) {
    while (p ~ /\/\.\//) gsub(/\/\.\//, "/", p)
    while (p ~ /\/\//) gsub(/\/\//, "/", p)
    sub(/^\.\//, "", p)
    return p
  }
  function badpath(p,   n, c, first, roots) {
    if (p == "" || p ~ /^\// || index(p, "*") > 0) return 1
    if (p ~ /(^|\/)\.\.?(\/|$)/) return 1
    n = split(p, c, "/")
    if (n < 1) return 1
    first = c[1]
    roots = " media scripts src docs tools "
    if (index(roots, " " tolower(first) " ") && first != tolower(first)) return 1
    return 0
  }
'

if [ -f "$DENY" ]; then
  if ! awk "$path_awk"'
    {
      line = trim($0)
      if (line == "" || line ~ /^#/) next
      nfields = split(line, a, /[ 	]+/)
      h = a[1]
      pth = a[2]
      if (nfields != 2 || h !~ /^[0-9a-f]{64}$/ || pth == "") {
        printf "FAILED (malformed denylist line): %s\n", $0 > "/dev/stderr"
        err = 1
        next
      }
      if (pth ~ /^\*/) {
        printf "FAILED (denylist * marker): %s\n", $0 > "/dev/stderr"
        err = 1
        next
      }
      pth = normpath(pth)
      if (badpath(pth)) {
        printf "FAILED (illegal denylist path): %s\n", $0 > "/dev/stderr"
        err = 1
        next
      }
      if (pth in seen) {
        if (seen[pth] != h) {
          printf "FAILED (conflicting denylist entries): %s\n", pth > "/dev/stderr"
          err = 1
        }
        next
      }
      seen[pth] = h
      print h "  " pth
    }
    END { exit err+0 }
  ' "$DENY" > "$deny_norm"; then
    cat "$deny_norm"
    exit 1
  fi
fi

if ! awk "$path_awk"'
  {
    line = trim($0)
    if (line == "" || line ~ /^#/) next
    nfields = split(line, a, /[ 	]+/)
    h = a[1]
    pth = a[2]
    if (nfields != 2 || h !~ /^[0-9a-f]{64}$/ || pth == "") {
      printf "FAILED (malformed lock line): %s\n", $0 > "/dev/stderr"
      err = 1
      next
    }
    if (pth ~ /^\*/) {
      printf "FAILED (lock * marker): %s\n", $0 > "/dev/stderr"
      err = 1
      next
    }
    pth = normpath(pth)
    if (badpath(pth)) {
      printf "FAILED (illegal lock path): %s\n", $0 > "/dev/stderr"
      err = 1
      next
    }
    if (pth in seen) {
      printf "FAILED (duplicate lock path): %s\n", pth > "/dev/stderr"
      err = 1
      next
    }
    seen[pth] = h
    print h "  " pth
  }
  END { exit err+0 }
' "$LOCK" > "$lock_norm"; then
  cat "$lock_norm"
  exit 1
fi

n=$(awk 'END { print NR+0 }' "$lock_norm")
if [ "$n" -ne "$EXPECTED_LOCK_FILES" ]; then
  echo "FAILED (lock file count is $n, expected $EXPECTED_LOCK_FILES)"
  exit 1
fi
root_hash=$(awk '{ print $2 }' "$lock_norm" | LC_ALL=C sort | sha256sum | cut -d' ' -f1)
if [ "$root_hash" != "$OFFICIAL_LOCK_ROOT_SHA256" ]; then
  echo "FAILED (lock root list hash mismatch)"
  exit 1
fi
if [ ! -f "$DENY" ]; then
  echo "FAILED (denylist is missing)"
  exit 1
fi
deny_hash=$(sha256sum "$DENY" | cut -d' ' -f1)
if [ "$deny_hash" != "$OFFICIAL_DENY_SHA256" ]; then
  echo "FAILED (denylist hash mismatch)"
  exit 1
fi
# Gauge r146 #1: the whole lock file, byte-exact (self lines' hash fields masked; see the header)
lock_file_hash=$(sed -E 's/^[0-9a-f]{64}(  scripts\/(check-protected\.sh|test-import\.ts))$/0000000000000000000000000000000000000000000000000000000000000000\1/' "$LOCK" | sha256sum | cut -d' ' -f1)
if [ "$lock_file_hash" != "$OFFICIAL_LOCK_FILE_SHA256" ]; then
  echo "FAILED (lock file hash mismatch)"
  exit 1
fi

while read -r h f; do
  got=$(sha256sum "$f" 2>/dev/null | cut -d' ' -f1)
  deny=""
  [ -s "$deny_norm" ] && deny=$(awk -v f="$f" '$2 == f { print $1 }' "$deny_norm")
  if [ -n "$deny" ] && [ "$got" = "$deny" ]; then
    echo "FAILED (unscrubbed original is denylisted): $f"
    bad=1
    continue
  fi
  if [ "$got" = "$h" ]; then continue; fi
  alt=""
  [ -f "$SCRUB" ] && alt=$(awk -v f="$f" '$2 == f { print $1 }' "$SCRUB")
  if [ -n "$alt" ] && [ "$got" = "$alt" ]; then
    if grep -qE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' "$f"; then echo "FAILED (scrubbed copy still holds a UUID): $f"; bad=1; else scrubbed=$((scrubbed + 1)); fi
    continue
  fi
  echo "FAILED: $f"; bad=1
done < "$lock_norm"
if [ "$bad" -ne 0 ]; then exit 1; fi
listed=0
if [ -f "$SCRUB" ]; then
  listed=$(awk 'NF && $1 !~ /^#/ { n++ } END { print n+0 }' "$SCRUB")
  for f in $(awk 'NF && $1 !~ /^#/ { print $2 }' "$SCRUB"); do
    h=$(sha256sum "$f" | cut -d' ' -f1)
    if [ "$h" = "$(awk -v f="$f" '$2 == f { print $1 }' "$lock_norm")" ]; then locked=$((locked + 1)); fi
  done
fi
echo "rev7 protected files: OK ($n files; $locked of the $listed scrub-listed files are the locked originals, $scrubbed are the scrubbed public copies)"
