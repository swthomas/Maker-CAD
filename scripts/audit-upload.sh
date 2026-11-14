#!/bin/sh
# What would go up to GitHub, and is it safe? Read-only. Prints counts and file names, never secret values.
#   sh scripts/audit-upload.sh            working-tree audit; any session-id-shaped UUID in a tracked file name or
#                                         content fails, including at the two sample paths (the scrubbed copies in
#                                         the tree have none; see make-upload-branch.sh)
#   sh scripts/audit-upload.sh --public   same UUID rule (kept for callers); any session-id-shaped UUID fails
# Also checks: tracked files over 5 MB, env / key files, API-key / token / private-key / bearer patterns, password assignments,
# e-mail addresses. Exit 1 on any finding.
cd "$(dirname "$0")/.." || exit 2
public=0; [ "$1" = "--public" ] && public=1
UU='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
# Undashed 32-hex with RFC 4122 version (1-8) and variant (8/9/a/b) so an MD5
# or a 64-hex sha256 does not match. Any 32-hex token at the two sample paths
# is also caught (Gauge r135 M10).
UU_COMPACT='(^|[^0-9a-fA-F])[0-9a-fA-F]{8}[0-9a-fA-F]{4}[1-8][0-9a-fA-F]{3}[89abAB][0-9a-fA-F]{3}[0-9a-fA-F]{12}($|[^0-9a-fA-F])'
UU_ANY32='(^|[^0-9a-fA-F])[0-9a-fA-F]{32}($|[^0-9a-fA-F])'
SAMPLES='media/import-sample.json
media/import-live-table.json'
KEYS='sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_|gho_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9._-]{20,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}'
ASSIGN='(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"']{6,}'
bad=0
files=$(git ls-files | wc -l); bytes=$(git ls-files -z | xargs -0 du -b | awk '{ s += $1 } END { print s + 0 }')
echo "tracked: $files files, $bytes bytes ($((bytes / 1048576)) MiB)"
big=$(git ls-files -z | xargs -0 du -b | awk '$1 > 5242880 { print $2 " (" $1 " bytes)" }')
[ -n "$big" ] && { echo "FAIL tracked files over 5 MB:"; echo "$big"; bad=1; } || echo "ok   no tracked file over 5 MB (largest: $(git ls-files -z | xargs -0 du -b | sort -rn | head -1 | awk '{ printf "%s, %d bytes", $2, $1 }'))"
envs=$(git ls-files | grep -iE '(^|/)\.env|\.pem$|\.key$|\.p12$|\.pfx$|id_rsa|credentials' )
[ -n "$envs" ] && { echo "FAIL env / key files tracked:"; echo "$envs"; bad=1; } || echo "ok   no .env / key / credential files tracked"
# This script holds the two patterns as text, so it would match itself. It is left out of the git grep and scanned on its own
# with only its KEYS= and ASSIGN= definition lines removed, so a key pasted anywhere else in it is still caught.
SELF=scripts/audit-upload.sh
self() { grep -vE '^(KEYS|ASSIGN)=' "$SELF" | grep -Eiq "$1" && echo "$SELF"; }
k=$({ git grep -I -lE "$KEYS" -- . ":!$SELF"; self "$KEYS"; } | sort -u)
[ -n "$k" ] && { echo "FAIL key / token / private-key / bearer patterns in:"; echo "$k"; bad=1; } || echo "ok   no API-key, token, private-key or bearer patterns"
a=$({ git grep -I -ilE "$ASSIGN" -- . ":!$SELF"; self "$ASSIGN"; } | sort -u)
[ -n "$a" ] && { echo "FAIL password / secret assignments in:"; echo "$a"; bad=1; } || echo "ok   no password / secret assignments"
m=$(git grep -I -lE '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}' -- . ':!package-lock.json')
[ -n "$m" ] && { echo "FAIL e-mail-shaped strings in:"; echo "$m"; bad=1; } || echo "ok   no e-mail addresses"
un=$(git ls-files | grep -E "$UU|$UU_COMPACT")
uc=$(git grep -I -lE "$UU|$UU_COMPACT")
for f in $SAMPLES; do
  [ -f "$f" ] || continue
  if grep -qE "$UU_ANY32" "$f"; then
    case "$uc" in
      *"$f"*) ;;
      *) uc="${uc:+$uc
}$f" ;;
    esac
  fi
  echo "$f" | grep -qE "$UU_ANY32" && un="${un:+$un
}$f"
done

if [ -n "$un$uc" ]; then
  # Default and --public both fail: the scrubbed samples contain no session UUIDs,
  # so an original back at its own path must not be reported as "known".
  echo "FAIL session-id-shaped UUIDs in names/content:"; printf '%s\n%s\n' "$un" "$uc"; bad=1
else echo "ok   no session-id-shaped UUIDs in tracked names or content"; fi
un=$(git ls-files --others --exclude-standard); [ -n "$un" ] && echo "note untracked-not-ignored: $(printf '%s\n' "$un" | wc -l) files (commit or ignore them)"
[ "$bad" = 0 ] && echo "AUDIT OK" || { echo "AUDIT FAILED"; exit 1; }
