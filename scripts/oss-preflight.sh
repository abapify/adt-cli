#!/usr/bin/env bash
# oss-preflight.sh — scan the EXACT text about to be posted publicly (issue
# bodies, issue comments, PR descriptions, review replies) for internal /
# non-public context before it leaves the machine. Thin wrapper around
# scripts/oss-github-guard.sh --file; the guard does the scanning, this
# wrapper only adapts its file mode to "scan this text".
#
# Usage:
#   scripts/oss-preflight.sh "text to post"
#
# Exit 0 = clean — safe to post.
# Exit 1 = forbidden content — do NOT post. The guard prints path:line
#          evidence only; it never echoes the matched text (that text is
#          the leak).
# Exit 2 = the scan itself failed — fail closed: do NOT post until the
#          scan can actually run.
#
# Agents: run this on the final, as-will-be-posted text before EVERY
# `gh issue create`, `gh issue comment`, `gh pr create`, `gh pr comment`,
# and review reply — see the Enforcement section of
# .agents/rules/development/public-identifiers.md.
#
# REQUIREMENT: the untracked local pattern file .oss-guard-local.patterns
# must exist — create it first (see the guard header for its format; real
# hostnames, ticket keys, and system ids live only there). Unlike the
# repository tree scan there is NO missing-patterns downgrade: without
# local patterns the guard refuses a generic-only scan and this wrapper
# fails closed (exit 2) — a public-post approval must never rest on
# generic patterns alone.
#
# The wrapper and the guard both run under Bash explicitly: the guard's
# scan pipelines depend on `set -o pipefail`, which minimal `sh` shells
# (older dash, busybox ash) do not provide.

set -u

usage() {
  echo "usage: $0 \"text-to-post\"" >&2
  exit 2
}

[ $# -eq 1 ] || usage

SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd) || exit 2
GUARD="$SCRIPT_DIR/oss-github-guard.sh"
if [ ! -f "$GUARD" ]; then
  echo "OSS-PREFLIGHT: guard script not found [$GUARD]; refusing to scan." >&2
  exit 2
fi

TMP=$(mktemp "${TMPDIR:-/tmp}/oss-preflight.XXXXXX") || exit 2
trap 'rm -f "$TMP"' EXIT

printf '%s' "$1" > "$TMP" || {
  echo "OSS-PREFLIGHT: could not stage text for scanning." >&2
  exit 2
}

# Force the strict scan for public posts: the caller's environment must
# never downgrade the guard to generic-only patterns — without the local
# patterns file the preflight fails closed (a public-post approval must
# never rest on generic patterns alone).
export OSS_GUARD_ALLOW_MISSING_PATTERNS=0

bash "$GUARD" --file "$TMP"
status=$?

case "$status" in
  0)
    echo "OSS-PREFLIGHT: clean — safe to post."
    ;;
  1)
    echo "OSS-PREFLIGHT: forbidden content — do NOT post. Sanitize the text and re-run." >&2
    ;;
  *)
    echo "OSS-PREFLIGHT: scan failed (exit $status) — fail closed: do NOT post." >&2
    ;;
esac
exit "$status"
