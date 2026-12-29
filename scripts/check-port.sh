#!/usr/bin/env bash
# check-port.sh — verify whether the CONTENT of commits on a branch survived
# a squash-merge into an upstream ref. Hash-level checks (rev-list --contains,
# cherry) cannot prove a port: a squash-merge rewrites hashes, so only the
# content itself can.
#
# Usage:
#   scripts/check-port.sh <branch-or-commit> [upstream-ref]
#
# Exit 0 = every commit unique to <branch-or-commit> has its content present
#          in [upstream-ref] (default: origin/main).
# Exit 1 = at least one commit is MISSING or could not be verified.
# Exit 2 = bad usage or git failure — fail closed.
#
# How it works, per unique commit (git rev-list --no-merges
# <upstream-ref>..<branch-or-commit>):
#   1. Touched files: git diff-tree --no-commit-id --name-only -r.
#   2. Signature: the most-changed text file becomes the key file, and
#      identifier tokens are pulled from its patch (added lines outrank
#      removed lines).
#   3. Counterpart candidates: git log <upstream-ref> -S '<token>' --
#      <key-file> (pickaxe on a stable symbol from the diff).
#   4. Subject match by normalized PREFIX, never exact equality of the full
#      subject: any trailing "(#NNN)" PR-number suffix is stripped from both
#      sides first, because squash subjects carry it ("Add feature (#123)")
#      and grep -qxF-style exact matching fails on it.
#   5. Content proof: git diff <commit> <counterpart> -- <touched files>;
#      an EMPTY diff == fully merged. Candidates are iterated in order and
#      the first empty content-diff wins.
#
# Output:
#   One line per commit: "<sha> <subject> -> MERGED as <sha>" or
#   "<sha> <subject> -> MISSING", then a summary line
#   "N/M commits merged into <upstream-ref>".
#
# Notes:
#   - No dependencies beyond git and POSIX text tools; no jq, no shellcheck.
#   - Runs under Bash explicitly: it relies on set -o pipefail, process
#     substitution, [[ ]], and mapfile, which minimal sh shells do not
#     provide.

set -Eeuo pipefail

readonly PROG=${0##*/}
readonly MAX_TOKENS=12

# Fail closed: any unexpected failure with a status outside the documented
# 0/1/2 space (a crashed git, a killed tool) is reported and turned into 2.
trap 'rc=$?; if (( rc > 2 )); then
        printf "%s: git failure (exit %d)\n" "$PROG" "$rc" >&2
        exit 2
      fi' ERR

die() { # die <exit-code> <message...>
  local code=$1
  shift
  printf '%s: %s\n' "$PROG" "$*" >&2
  exit "$code"
}

usage() {
  cat >&2 <<EOF
Usage: $PROG <branch-or-commit> [upstream-ref]

Verify whether the content of the commits unique to <branch-or-commit>
survived a squash-merge into [upstream-ref] (default: origin/main).

Exit codes:
  0  all commits merged
  1  at least one commit missing or unverifiable
  2  bad usage or git failure
EOF
  exit 2
}

# git with stable, unquoted path output.
gitc() { git -c core.quotepath=off "$@"; }

# Normalize a subject for comparison: strip any trailing "(#NNN)" PR-number
# suffixes (squash merges append them) and trailing whitespace.
normalize_subject() {
  local s=$1
  local re='[[:space:]]*\([#][0-9]+\)[[:space:]]*$'
  while [[ $s =~ $re ]]; do
    s=${s%"${BASH_REMATCH[0]}"}
  done
  while [[ $s == *[[:space:]] ]]; do
    s=${s%?}
  done
  printf '%s' "$s"
}

# Prefix match (either direction) after normalization; equality is just the
# degenerate prefix. The tree-diff below stays the real arbiter, so a loose
# prefix here can only ever cost a candidate, never a false MERGED.
subject_matches() {
  local branch=$1 cand=$2
  [[ -n $branch && -n $cand ]] || return 1
  [[ $cand == "$branch"* ]] && return 0
  [[ $branch == "$cand"* ]] && return 0
  return 1
}

# True for ubiquitous identifiers that make poor signature tokens.
is_generic_token() {
  case $1 in
    function|func|return|export|import|const|let|var|class|struct|enum|interface|type|types|public|private|protected|static|void|string|number|boolean|object|true|false|null|nil|none|undefined|this|self|super|new|delete|if|else|elif|while|for|foreach|do|done|switch|case|break|continue|try|catch|except|finally|throw|raise|require|module|package|end|endif|endforeach|define|include|print|println|echo|puts|assert|async|await|yield|def|lambda|pass|global|with|as|in|is|not|and|or|from|len|length|index|value|values|result|results|data|test|tests|expect|describe|error|errors|warning|info|debug|config|options|params|args|context|ctx|err|msg|message|count|name|path|file|files|list|item|items|key|keys|update|updated|change|changed|add|added|remove|removed|fix|fixed) return 0 ;;
    *) return 1 ;;
  esac
}

# Raw diff lines on stdin -> signature-token candidates on stdout, ranked by
# occurrence count, then length, then alphabetical order. Empty output when
# there are no matches; the grep is neutralized so an empty side (e.g. a
# pure-deletion commit) cannot abort the surrounding pipeline.
rank_tokens() {
  { grep -oE '[A-Za-z_][A-Za-z0-9_]{5,}' || true; } \
    | awk '{ c[$0]++ } END { for (t in c) printf "%06d %06d %s\n", c[t], length(t), t }' \
    | sort -r \
    | awk '{ print $3 }'
}

# Patch on stdin, one diff side ('+' or '-') -> ranked tokens on stdout.
# The awk only strips the per-file "+++ "/"--- " headers; every other
# non-diff line (diff --git, index, @@) does not start with +/- and is
# ignored naturally.
side_tokens() {
  local sign=$1
  awk -v s="$sign" '
    BEGIN { hdr = s s s " " }
    index($0, hdr) == 1 { next }
    substr($0, 1, 1) == s { print substr($0, 2) }
  ' | rank_tokens
}

# Patch text -> up to MAX_TOKENS candidate tokens, added-side tokens first.
extract_tokens() {
  local patch=$1 tok
  local -a raw=() out=()
  mapfile -t raw < <(
    { side_tokens '+' <<<"$patch"; side_tokens '-' <<<"$patch"; }
  )
  for tok in ${raw[@]+"${raw[@]}"}; do
    if [[ -z $tok ]] || is_generic_token "$tok"; then continue; fi
    out+=( "$tok" )
    if (( ${#out[@]} >= MAX_TOKENS )); then break; fi
  done
  if (( ${#out[@]} > 0 )); then
    printf '%s\n' ${out[@]+"${out[@]}"}
  fi
}

FOUND_SHA=''
FOUND_SHORT=''

# On success (content ported) set FOUND_SHA/FOUND_SHORT and return 0.
# Return 1 when the commit is unverifiable or no counterpart proves the port.
find_counterpart() {
  local sha=$1 upstream=$2
  local subject branch_norm
  subject=$(gitc log -1 --format=%s "$sha") || die 2 "cannot read subject of $sha"
  branch_norm=$(normalize_subject "$subject")

  local numstat
  numstat=$(gitc diff-tree --no-commit-id --numstat -r --no-renames --root "$sha") \
    || die 2 "diff-tree --numstat failed for $sha"
  local -a files=()
  mapfile -t files < <(gitc diff-tree --no-commit-id --name-only -r --no-renames --root "$sha")
  if (( ${#files[@]} == 0 )); then
    return 1                    # empty commit: nothing to verify
  fi

  # Key file: the touched text file with the most changed lines.
  local keyfile='' best=0 a d p
  while IFS=$'\t' read -r a d p; do
    if [[ -z ${p:-} || $a == '-' || $d == '-' ]]; then continue; fi
    if (( a + d > best )); then best=$(( a + d )); keyfile=$p; fi
  done <<<"$numstat"
  if [[ -z $keyfile ]]; then
    return 1                    # binary-only / submodule-only: no textual signature
  fi

  local patch
  patch=$(gitc diff-tree -p --no-commit-id --unified=0 --no-renames --root "$sha" -- "$keyfile") \
    || die 2 "patch failed for $sha"

  local -a tokens=()
  mapfile -t tokens < <(extract_tokens "$patch")
  if (( ${#tokens[@]} == 0 )); then
    return 1                    # no signature token: unverifiable
  fi

  local tok csha csubj cand_norm
  for tok in ${tokens[@]+"${tokens[@]}"}; do
    while IFS=$'\t' read -r csha csubj; do
      if [[ -z ${csha:-} ]]; then continue; fi
      cand_norm=$(normalize_subject "$csubj")
      if ! subject_matches "$branch_norm" "$cand_norm"; then continue; fi
      if gitc diff --quiet "$sha" "$csha" -- "${files[@]}"; then
        FOUND_SHA=$csha
        FOUND_SHORT=$(gitc rev-parse --short "$csha")
        return 0
      fi
    done < <(gitc log "$upstream" --format='%H%x09%s' -S "$tok" -- "$keyfile")
  done
  return 1
}

main() {
  if (( $# < 1 || $# > 2 )); then usage; fi
  case $1 in
    -h|--help)
      cat <<EOF
Usage: $PROG <branch-or-commit> [upstream-ref]
Verify whether the content of the commits unique to <branch-or-commit>
survived a squash-merge into [upstream-ref] (default: origin/main).
Exit codes: 0 = all merged, 1 = missing/unverifiable, 2 = bad usage or git failure.
EOF
      exit 0
      ;;
  esac

  local target=$1 upstream=${2:-origin/main}
  gitc rev-parse --verify --quiet "${target}^{commit}" >/dev/null \
    || die 2 "not a commit or branch: $target"
  gitc rev-parse --verify --quiet "${upstream}^{commit}" >/dev/null \
    || die 2 "not a commit or branch: $upstream"

  local list
  list=$(gitc rev-list --no-merges "${upstream}..${target}") \
    || die 2 "rev-list failed for ${upstream}..${target}"

  local -a shas=()
  if [[ -n $list ]]; then
    mapfile -t shas <<<"$list"
  fi

  local total=0 merged=0 sha short subject verdict
  for sha in ${shas[@]+"${shas[@]}"}; do
    total=$(( total + 1 ))
    short=$(gitc rev-parse --short "$sha") || die 2 "rev-parse failed for $sha"
    subject=$(gitc log -1 --format=%s "$sha") || die 2 "cannot read subject of $sha"
    FOUND_SHA=''
    FOUND_SHORT=''
    verdict=MISSING
    if find_counterpart "$sha" "$upstream"; then
      merged=$(( merged + 1 ))
      verdict="MERGED as ${FOUND_SHORT}"
    fi
    printf '%s %s -> %s\n' "$short" "$subject" "$verdict"
  done

  printf '%d/%d commits merged into %s\n' "$merged" "$total" "$upstream"
  if (( merged == total )); then
    exit 0
  fi
  exit 1
}

main "$@"
