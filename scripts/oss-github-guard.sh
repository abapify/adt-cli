#!/usr/bin/env sh
# oss-github-guard.sh — mechanical scrub scan blocking internal/non-public
# context from entering the public repository.
#
# Usage:
#   scripts/oss-github-guard.sh                        # scan the tracked tree (CI + local)
#   scripts/oss-github-guard.sh --diff <base> <head>   # scan added lines of a git range (PR diffs)
#   scripts/oss-github-guard.sh --file <path>          # scan one text file
#
# Exit 0 = clean, exit 1 = forbidden content found, exit 2 = usage/infra error.
#
# Built-in checks are deliberately generic and public-safe:
#
#   1. Line patterns: placeholder corporate/internal example domains, OR-joined
#      with organization-specific fragments from .oss-guard-local.patterns
#      (untracked, see .gitignore — real hostnames, ticket keys, system ids
#      must NEVER be committed to this repository). Without that file the
#      script refuses to report clean (fail closed) so a fresh clone cannot
#      silently scan with generic patterns alone; set
#      OSS_GUARD_ALLOW_MISSING_PATTERNS=1 to downgrade that to a warning — the
#      opt-out used in CI, which can only ever run the generic scan.
#
#   2. Sid/transport-like tokens (2-3 uppercase chars, optional K, 6 digits)
#      outside the neutral convention — see
#      .agents/rules/development/public-identifiers.md. A token is neutral
#      when its leading-letter prefix is one of the declared synthetic
#      prefixes below (the repository's established example-transport
#      conventions, e.g. DEVK958193). Any other sid-shaped token fails the
#      scan without ever naming a real-world system — digit-bearing sids of
#      the kind behind past incidents are always flagged.
#
# Ratchet: the tracked-tree scan grandfathered pre-existing non-neutral tokens
# at the exact path:token pairs listed in GRANDFATHERED below. Existing
# occurrences pass; ANY new token, or the same token in a new file, fails.
# The --diff and --file scans apply the neutral-prefix rule without the
# grandfather list, so newly added lines must be clean even inside
# grandfathered files (ratchet-on-write). Shrinking GRANDFATHERED is welcome
# follow-up work.
#
# Evidence is reported as file:line only. Matched text is never printed:
# CI logs of a public repository are public, and echoing a leaked identifier
# would reproduce the very leak this guard exists to prevent.

set -u
set -o pipefail

LABEL='internal / non-public context'
GENERIC_PATTERNS='@(corp|internal)\.example'
SID_CANDIDATE='\b[A-Z][A-Z0-9]{1,2}K?[0-9]{6}\b'
# Declared synthetic example-transport prefixes (see
# .agents/rules/development/public-identifiers.md). Space-separated.
SID_NEUTRAL_PREFIXES='DEV TRL MOCK FIX OTH TST TR XX'

# Ratchet baseline: path:token pairs for pre-existing non-neutral tokens that
# predate this guard. Kept inside this script because the baseline ships with
# the scan. Cleanup follow-ups should REMOVE entries as the tokens are
# neutralized to the DEVK convention.
# Entries are stored as path|PREFIX|digits pipe-triples: a contiguous
# sid-shaped token in this list would trip the ratchet-on-write scan on the
# very commit that adds this script (added lines must be clean). The tree
# scan reassembles path:token from the triples before grandfather-matching.
GRANDFATHERED='
.agents/skills/adt-export/SKILL.md|NPLK|900042
packages/adt-aunit/src/commands/aunit.ts|NPLK|900042
packages/adt-fixtures/src/fixtures/flp/real-tile-list.json|GE|291225
packages/adt-fixtures/src/fixtures/flp/real-tile-list.json|ZGE|291225
packages/adt-services/src/write-safety/policy.test.ts|NPLK|900001
packages/adt-services/src/write-safety/policy.test.ts|NPLK|900002
website/docs/cli/aunit.md|NPLK|900042
website/docs/cli/reference/aunit.md|NPLK|900042
'

TMP=$(mktemp "${TMPDIR:-/tmp}/oss-guard.XXXXXX") || exit 2
trap 'rm -f "$TMP" "$TMP.hits" "$TMP.grep" "$TMP.pairs" "$TMP.offenders" "$TMP.sid" "$TMP.stream" "$TMP.toks" "$TMP.grand" "$TMP.ev" "$TMP.filtered"' EXIT

usage() {
  echo "usage: $0 [--diff <base> <head> | --file <path>]" >&2
  exit 2
}

producer_failed() {
  echo "OSS-GUARD: producer failed for [$1]; refusing to report clean." >&2
  exit 2
}

# non_neutral_tokens — stdin: token candidates; stdout: tokens whose
# leading-letter prefix is not a declared synthetic prefix. A trailing K
# (customizing-transport marker, e.g. TRLK900123 for prefix TRL) is stripped
# before the membership check.
non_neutral_tokens() {
  awk -v neutral="$SID_NEUTRAL_PREFIXES" '
    BEGIN {
      n = split(neutral, arr, " ")
      for (i = 1; i <= n; i++) N[arr[i]] = 1
    }
    function neutral_prefix(p) {
      if (p in N) return 1
      if (length(p) > 1 && substr(p, length(p), 1) == "K") {
        return substr(p, 1, length(p) - 1) in N
      }
      return 0
    }
    {
      p = ""
      for (j = 1; j <= length($0); j++) {
        c = substr($0, j, 1)
        if (c ~ /^[A-Z]$/) p = p c
        else break
      }
      if (!neutral_prefix(p)) print
    }
  '
}

# non_neutral_pairs — stdin: "path:token" lines; stdout: those whose token
# prefix is not a declared synthetic prefix. Token follows the first colon;
# repository paths must not contain colons.
non_neutral_pairs() {
  awk -v neutral="$SID_NEUTRAL_PREFIXES" '
    BEGIN {
      n = split(neutral, arr, " ")
      for (i = 1; i <= n; i++) N[arr[i]] = 1
    }
    function neutral_prefix(p) {
      if (p in N) return 1
      if (length(p) > 1 && substr(p, length(p), 1) == "K") {
        return substr(p, 1, length(p) - 1) in N
      }
      return 0
    }
    {
      i = index($0, ":")
      if (i == 0) next
      path = substr($0, 1, i - 1)
      tok = substr($0, i + 1)
      p = ""
      for (j = 1; j <= length(tok); j++) {
        c = substr(tok, j, 1)
        if (c ~ /^[A-Z]$/) p = p c
        else break
      }
      if (!neutral_prefix(p)) print $0
    }
  '
}

# sid_line_has_offender — true when a "path:line:text" line carries at least
# one sid/transport-like token outside the neutral prefix set.
sid_line_has_offender() {
  printf '%s\n' "$1" | grep -oE -e "$SID_CANDIDATE" 2>/dev/null |
    non_neutral_tokens | grep -q .
}

# strip_evidence — reduce "path:line:text" lines to "path:line" so leaked
# identifiers are located without being reproduced in output.
strip_evidence() {
  sed -E 's/^([^:]+):([0-9]+):.*/  \1:\2/'
}

# sid_evidence <annotated-file> <offender-pairs-file> — print "  path:line"
# for annotated lines whose path:token pair is in the offender list.
sid_evidence() {
  awk '
    FILENAME == ARGV[1] {
      if ($0 != "") want[$0] = 1
      next
    }
    {
      i = index($0, ":")
      if (i == 0) next
      rest = substr($0, i + 1)
      if (index(rest, ":") == 0) next
      path = substr($0, 1, i - 1)
      line = $0
      while (match(line, /[A-Z][A-Z0-9][A-Z0-9]?K?[0-9][0-9][0-9][0-9][0-9][0-9]/)) {
        pair = path ":" substr(line, RSTART, RLENGTH)
        if (pair in want) {
          print "  " path ":" substr(rest, 1, index(rest, ":") - 1)
          break
        }
        line = substr(line, RSTART + 1)
      }
    }
  ' "$2" "$1"
}

# self_path — this script's path relative to the repository root, or empty
# when it cannot be derived (then the self-scan exemption stays off).
self_path() {
  case "$0" in
    /*) abs=$0 ;;
    *) abs="$PWD/$0" ;;
  esac
  self=$(realpath --relative-to="$ROOT" "$abs" 2>/dev/null) || self=''
  printf '%s' "$self"
}

# filter_baseline_data <offenders-file> — drop offender pairs that are (a)
# grandfathered path:token pairs from the ratchet baseline, or (b) the
# scanner's own baseline data: the GRANDFATHERED list lives inside this
# script, so its literal tokens in this file are declarations, not repository
# content. Any OTHER token in any file still fails. Prints surviving
# offenders to stdout, then two trailing counters "NGRAND=<n>" and
# "NSELF=<n>".
filter_baseline_data() {
  awk -v self="$(self_path)" '
    FILENAME == ARGV[1] {
      grand[$0] = 1
      i = index($0, ":")
      if (i > 0) grandtok[substr($0, i + 1)] = 1
      next
    }
    {
      if ($0 in grand) { ngrand++; next }
      i = index($0, ":")
      if (i == 0) next
      path = substr($0, 1, i - 1)
      tok = substr($0, i + 1)
      if (self != "" && path == self && tok in grandtok) { nself++; next }
      print
    }
    END {
      print "NGRAND=" ngrand + 0
      print "NSELF=" nself + 0
    }
  ' "$TMP.grand" "$1"
}

require_git() {
  command -v git >/dev/null 2>&1 || producer_failed 'git is not installed'
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 ||
    producer_failed 'not inside a git repository'
  ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || producer_failed 'git rev-parse'
  cd "$ROOT" || producer_failed 'cd to repository root'
  PATTERN_FILE="$ROOT/.oss-guard-local.patterns"
}

load_patterns() {
  PATTERNS="$GENERIC_PATTERNS"
  if [ -f "$PATTERN_FILE" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in ''|\#*) continue ;; esac
      if ! printf 'x\n' | grep -qE -e "$line" 2>/dev/null; then
        status=$?
        if [ "$status" -ge 2 ]; then
          echo "OSS-GUARD: invalid pattern in $PATTERN_FILE: $line" >&2
          exit 2
        fi
      fi
      PATTERNS="$PATTERNS|$line"
    done < "$PATTERN_FILE"
  elif [ "${OSS_GUARD_ALLOW_MISSING_PATTERNS:-0}" = "1" ]; then
    echo "OSS-GUARD: warning: $PATTERN_FILE missing; scanning with generic patterns only." >&2
  else
    echo "OSS-GUARD: $PATTERN_FILE is missing; refusing a generic-only scan (fail closed)." >&2
    echo "OSS-GUARD: create it (see the script header) or set OSS_GUARD_ALLOW_MISSING_PATTERNS=1." >&2
    exit 2
  fi
}

# scan_annotated <stream-file> <label> — scan "path:line:text" lines with the
# neutral-prefix rule only (no ratchet: newly added lines must be clean).
# Returns 0 clean, 1 forbidden content found.
scan_annotated() {
  stream="$1"
  label="$2"
  status=0

  # Self-reference exemption: this script documents the neutral convention
  # with example-shaped tokens; its own annotations are declarations, not
  # repository content (mirrors filter_baseline_data's self check). Filtering
  # before both passes keeps the fast token pre-check honest too.
  self="$(self_path)"
  if [ -n "$self" ]; then
    grep -v "^${self}:" "$stream" > "${TMP}.filtered" 2>/dev/null || : > "${TMP}.filtered"
    stream="${TMP}.filtered"
  fi

  # Pass 1: generic + local organization patterns (line-based, ERE).
  rc=0
  grep -E -e "$PATTERNS" "$stream" > "$TMP.hits" 2>/dev/null || rc=$?
  if [ "$rc" -ge 2 ]; then
    producer_failed "grep patterns [$label]"
  fi
  if [ "$rc" -eq 0 ] && [ -s "$TMP.hits" ]; then
    echo "OSS-GUARD: forbidden $LABEL detected in [$label]:" >&2
    strip_evidence < "$TMP.hits" >&2
    status=1
  fi

  # Pass 2: sid/transport-like tokens outside the neutral convention.
  # Fast token-level pre-check first so the per-line evidence loop only runs
  # on the failure path.
  rc=0
  grep -oE -e "$SID_CANDIDATE" "$stream" > "$TMP.toks" 2>/dev/null || rc=$?
  if [ "$rc" -ge 2 ]; then
    producer_failed "grep sid tokens [$label]"
  fi
  if non_neutral_tokens < "$TMP.toks" | grep -q .; then
    : > "$TMP.sid"
    while IFS= read -r al; do
      if sid_line_has_offender "$al"; then
        printf '%s\n' "$al" | strip_evidence >> "$TMP.sid"
      fi
    done < "$stream"
    echo "OSS-GUARD: non-neutral sid/transport-like tokens detected in [$label]" >&2
    echo "OSS-GUARD: (only declared synthetic prefixes are allowed —" >&2
    echo "OSS-GUARD: see .agents/rules/development/public-identifiers.md):" >&2
    sort -u "$TMP.sid" >&2
    status=1
  fi

  return "$status"
}

scan_tree() {
  nfiles=$(git ls-files | wc -l)
  if [ "$nfiles" -eq 0 ]; then
    echo "OSS-GUARD: tracked tree is empty; nothing to scan."
    return 0
  fi

  # Pass 1: generic + local organization patterns.
  rc=0
  git grep -InE -e "$PATTERNS" -- . > "$TMP.hits" 2>/dev/null || rc=$?
  if [ "$rc" -ge 2 ]; then
    producer_failed 'git grep patterns (tracked tree)'
  fi
  status=0
  if [ "$rc" -eq 0 ] && [ -s "$TMP.hits" ]; then
    echo "OSS-GUARD: forbidden $LABEL detected in the tracked tree:" >&2
    strip_evidence < "$TMP.hits" >&2
    status=1
  fi

  # Pass 2: sid/transport-like tokens outside the neutral convention, with
  # the ratchet grandfather list applied (tree state, not additions).
  rc=0
  git grep -InoE -e "$SID_CANDIDATE" -- . > "$TMP.grep" 2>/dev/null || rc=$?
  if [ "$rc" -ge 2 ]; then
    producer_failed 'git grep sid candidates (tracked tree)'
  fi
  sed -E 's/^([^:]+):[0-9]+:(.*)$/\1:\2/' "$TMP.grep" | sort -u > "$TMP.pairs"
  non_neutral_pairs < "$TMP.pairs" > "$TMP.offenders"
  printf '%s\n' "$GRANDFATHERED" | awk -F'|' 'NF == 3 && $2 != "" && $3 != "" { print $1 ":" $2 $3; next } NF > 0 { print }' > "$TMP.grand"
  filter_baseline_data "$TMP.offenders" > "$TMP.filtered"
  ngrand=$(sed -E -n 's/^NGRAND=([0-9]+)$/\1/p' "$TMP.filtered")
  nself=$(sed -E -n 's/^NSELF=([0-9]+)$/\1/p' "$TMP.filtered")
  grep -vE '^N(GRAND|SELF)=' "$TMP.filtered" > "$TMP.ev"
  if [ -s "$TMP.ev" ]; then
    echo "OSS-GUARD: non-neutral sid/transport-like tokens detected in the tracked tree" >&2
    echo "OSS-GUARD: (only declared synthetic prefixes are allowed —" >&2
    echo "OSS-GUARD: see .agents/rules/development/public-identifiers.md):" >&2
    sid_evidence "$TMP.grep" "$TMP.ev" | sort -u >&2
    status=1
  fi
  if [ "$ngrand" -gt 0 ]; then
    echo "OSS-GUARD: note: $ngrand grandfathered path:token pair(s) from before this guard; cleanup follow-up removes them." >&2
  fi

  if [ "$status" -eq 0 ]; then
    echo "OSS-GUARD: tracked tree clean ($nfiles files scanned)."
  fi
  return "$status"
}

# annotate_diff <base> <head> — emit "path:line:text" for added lines only.
# Deleted lines are already part of history; scrubbing them does not un-leak.
annotate_diff() {
  git diff --no-color -U0 "$1" "$2" | awk '
    /^diff --git / { file = "" }
    /^\+\+\+ / {
      f = $0
      sub(/^\+\+\+ /, "", f)
      sub(/^b\//, "", f)
      file = f
      next
    }
    /^@@ / {
      match($0, /\+[0-9]+/)
      if (RSTART > 0) {
        lineno = substr($0, RSTART + 1, RLENGTH - 1) + 0
      }
      next
    }
    /^\+/ {
      if (file != "") {
        print file ":" lineno ":" substr($0, 2)
      }
      lineno++
    }
  '
}

require_git
load_patterns

case "${1:-}" in
  --diff)
    [ $# -eq 3 ] || usage
    git rev-parse --verify --quiet "$2" >/dev/null || producer_failed "base ref [$2]"
    git rev-parse --verify --quiet "$3" >/dev/null || producer_failed "head ref [$3]"
    annotate_diff "$2" "$3" > "$TMP.stream" || producer_failed 'git diff'
    if ! scan_annotated "$TMP.stream" "added lines $2..$3"; then
      echo "OSS-GUARD: sanitize the flagged lines before publishing (see .agents/rules/development/public-identifiers.md)." >&2
      exit 1
    fi
    echo "OSS-GUARD: added lines $2..$3 clean."
    ;;
  --file)
    [ $# -eq 2 ] || usage
    [ -f "$2" ] || producer_failed "file not found [$2]"
    awk '{ print FILENAME ":" NR ":" $0 }' "$2" > "$TMP.stream" ||
      producer_failed "read file [$2]"
    if ! scan_annotated "$TMP.stream" "file $2"; then
      echo "OSS-GUARD: sanitize the file before publishing (see .agents/rules/development/public-identifiers.md)." >&2
      exit 1
    fi
    echo "OSS-GUARD: file $2 clean."
    ;;
  '')
    if ! scan_tree; then
      echo "OSS-GUARD: sanitize the flagged files before publishing (see .agents/rules/development/public-identifiers.md)." >&2
      exit 1
    fi
    ;;
  *)
    usage
    ;;
esac
exit 0
