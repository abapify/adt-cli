#!/usr/bin/env bash
# check-port.sh — verify whether the CONTENT of commits on a branch survived
# a squash-merge into an upstream ref. Hash-level checks (rev-list --contains,
# cherry) cannot prove a port: a squash-merge rewrites hashes, so only the
# content itself can.
#
# Usage:
#   scripts/check-port.sh <branch-or-commit> [upstream-ref]
#   scripts/check-port.sh --self-test
#
# Exit 0 = every commit unique to <branch-or-commit> has its content present
#          in [upstream-ref] (default: origin/main).
# Exit 1 = at least one commit is MISSING or could not be verified.
# Exit 2 = bad usage or git failure — fail closed.
# In --self-test mode: exit 0 = all cases pass, 1 = at least one case failed.
#
# How it works, per unique commit (git rev-list --no-merges
# <upstream-ref>..<branch-or-commit>):
#   1. Touched files: git diff-tree --no-commit-id --name-only -r.
#   2. Content proof by CONTAINMENT, not whole-file equality: for every
#      touched file, the commit's changed lines (added AND removed, from
#      git diff <commit>^ <commit> -- <file>, normalized: +/- prefix
#      stripped, trailing whitespace trimmed, empty lines dropped) must be
#      contained — with multiplicity — in the corresponding line multiset of
#      the cumulative upstream diff
#      git diff <merge-base(upstream,branch)> <upstream> -- <file>.
#      Whole-file equality only proves anything when the commit is the last
#      change to its files; containment survives both a squash that folds
#      several branch commits into one file and unrelated upstream edits
#      made to the same files before the squash.
#   3. Counterpart naming: the subject is only a label. Pickaxe candidates
#      (git log <upstream-ref> -S '<token>' -- <key-file>, tokens pulled
#      from the diff, key file = the most-changed text file) are matched by
#      normalized PREFIX subject — any trailing "(#NNN)" PR-number suffix is
#      stripped from both sides first, because squash subjects carry it
#      ("Add feature (#123)") and grep -qxF-style exact matching fails on
#      it. If no candidate's subject matches, the first pickaxe hit (newest
#      first) anchors the report instead: a contained commit whose upstream
#      squash subject differs is still MERGED.
#
# Diff-body lines that start with "-- " or "++ " are CONTENT, not headers:
# the per-file "+++ "/"--- " header pair is only honored before the first
# "@@" hunk header of each file, so a removed line like "-- marker" (diff
# line "--- marker") is counted as a removal.
#
# Proxy limits, documented honestly: this is a line-level proxy, not a
# semantic proof — a changed line that was later reworded or reverted
# upstream counts as missing, and files whose diffs carry no text lines
# (binary content) are not content-verified by this check.
#
# Output:
#   One line per commit: "<sha> <subject> -> MERGED as <sha>" or
#   "<sha> <subject> -> MISSING", then a summary line
#   "N/M commits merged into <upstream-ref>".
#
# Notes:
#   - Requires bash >= 4.2 (associative arrays, mapfile); no dependencies
#     beyond git and POSIX text tools; no jq, no shellcheck.
#   - Runs under Bash explicitly: it relies on set -o pipefail, process
#     substitution, [[ ]], mapfile, and associative arrays, which minimal
#     sh shells do not provide.
#   - Every git invocation in the proof path checks its exit code explicitly
#     and maps real failures to exit 2: the proof functions run inside `if`
#     conditions, where the ERR trap never fires.
#   - --self-test builds throwaway repos under ${TMPDIR:-/tmp}, runs the
#     regression matrix (containment, header-line handling, subject
#     fallback, git-failure mapping, round-1 behaviors), prints PASS/FAIL
#     per case, cleans up after itself, and never touches the repo.

set -Eeuo pipefail

# Deterministic, byte-oriented text tools: awk/grep/sort run in the C locale
# so binary or non-UTF-8 diff content cannot trip "Invalid multibyte data"
# warnings or locale-dependent collation.
export LC_ALL=C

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
       $PROG --self-test

Verify whether the content of the commits unique to <branch-or-commit>
survived a squash-merge into [upstream-ref] (default: origin/main).

Exit codes:
  0  all commits merged (self-test: all cases pass)
  1  at least one commit missing or unverifiable (self-test: a case failed)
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
# degenerate prefix. The containment proof stays the real arbiter, so a
# loose prefix here only influences which commit gets NAMED, never the
# verdict itself.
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
# occurrence count, then token length (both descending), then alphabetical
# order as the final tiebreak. Empty output when there are no matches; the
# grep is neutralized so an empty side (e.g. a pure-deletion commit) cannot
# abort the surrounding pipeline.
rank_tokens() {
  { grep -oE '[A-Za-z_][A-Za-z0-9_]{5,}' || true; } \
    | awk '{ c[$0]++ } END { for (t in c) printf "%06d %06d %s\n", c[t], length(t), t }' \
    | sort -k1,1r -k2,2r -k3,3 \
    | awk '{ print $3 }'
}

# Patch on stdin, one diff side ('+' or '-') -> normalized changed lines on
# stdout. Normalization (the containment proxy): strip the +/- prefix, trim
# trailing whitespace, drop empty lines.
#
# The per-file "+++ "/"--- " lines are file headers ONLY before the first
# "@@" hunk header of each file. Inside a hunk body, a diff line starting
# with "--- " is a removed content line whose text begins with "-- " (and
# "+++ " likewise for added "++ " content) — it must be counted, not
# skipped. Each "diff --git" line resets the hunk state for the next file.
side_lines() {
  local sign=$1
  awk -v s="$sign" '
    BEGIN { hdr = s s s " " }
    /^diff --git / { inhunk = 0; next }
    !inhunk && substr($0, 1, 1) == "@" { inhunk = 1; next }
    !inhunk && index($0, hdr) == 1 { next }
    substr($0, 1, 1) == s {
      line = substr($0, 2)
      sub(/[ \t\r]*$/, "", line)
      if (line != "") print line
    }
  '
}

# Patch on stdin, one diff side -> ranked signature tokens. Same header
# rules as side_lines: body lines starting with --/++ must be seen too.
side_tokens() {
  side_lines "$1" | rank_tokens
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

# multiset_subset <candidate-lines> <container-lines>
# True iff every line of <candidate-lines> (counted with multiplicity) is
# present in <container-lines>. Both arguments are newline-separated lists
# of already-normalized lines; empty arguments are trivially contained.
# Uses a running count — no expansion of associative-array key lists, which
# is fragile under `set -u` and with many distinct lines. Subscripts appear
# only in parameter expansions and assignments, never inside (( )), so
# lines containing ] ( or other metacharacters stay literal keys.
multiset_subset() {
  local -A have=()
  local line unmatched=0 count
  while IFS= read -r line; do
    if [[ -n $line ]]; then
      count=${have[$line]:-0}
      have[$line]=$(( count + 1 ))
    fi
  done <<<"$2"
  while IFS= read -r line; do
    if [[ -n $line ]]; then
      count=${have[$line]:-0}
      if (( count > 0 )); then
        have[$line]=$(( count - 1 ))
      else
        unmatched=$(( unmatched + 1 ))
      fi
    fi
  done <<<"$1"
  (( unmatched == 0 ))
}

# Containment proof: every file the commit touched must have its changed
# lines (added AND removed, order-insensitive, multiset semantics) present
# in the cumulative upstream diff since the merge base. Containment — not
# whole-file equality — is what survives a squash that folds several branch
# commits onto one file and unrelated upstream edits to the same files.
# Without a merge base (unrelated histories) nothing can be proven.
# Every git call checks its exit code explicitly: this runs inside an `if`
# condition, where the ERR trap never fires — map real failures to exit 2.
content_contained() { # <commit> <merge-base> <upstream> <touched-file>...
  local sha=$1 base=$2 upstream=$3
  if [[ -z $base ]]; then
    return 1
  fi
  shift 3
  local file patch c_add c_rem u_add u_rem
  for file in "$@"; do
    patch=$(gitc diff-tree -p --no-commit-id --unified=0 --no-renames --root "$sha" -- "$file") \
      || die 2 "commit diff failed for $sha -- $file"
    c_add=$(side_lines '+' <<<"$patch")
    c_rem=$(side_lines '-' <<<"$patch")
    patch=$(gitc diff --no-color --unified=0 "$base" "$upstream" -- "$file") \
      || die 2 "upstream diff failed for $base..$upstream -- $file"
    u_add=$(side_lines '+' <<<"$patch")
    u_rem=$(side_lines '-' <<<"$patch")
    if ! multiset_subset "$c_add" "$u_add" || ! multiset_subset "$c_rem" "$u_rem"; then
      return 1
    fi
  done
  return 0
}

FOUND_SHA=''
FOUND_SHORT=''

# On success (content ported) set FOUND_SHA/FOUND_SHORT and return 0.
# Return 1 when the commit is unverifiable or its content is not contained
# in the upstream state. Runs inside an `if` condition, so every git call
# maps real failures to exit 2 explicitly — the ERR trap never fires here.
find_counterpart() {
  local sha=$1 base=$2 upstream=$3
  local subject branch_norm
  subject=$(gitc log -1 --format=%s "$sha") || die 2 "cannot read subject of $sha"
  branch_norm=$(normalize_subject "$subject")

  local numstat
  numstat=$(gitc diff-tree --no-commit-id --numstat -r --no-renames --root "$sha") \
    || die 2 "diff-tree --numstat failed for $sha"
  local names
  names=$(gitc diff-tree --no-commit-id --name-only -r --no-renames --root "$sha") \
    || die 2 "diff-tree failed for $sha"
  local -a files=()
  if [[ -n $names ]]; then
    mapfile -t files <<<"$names"
  fi
  if (( ${#files[@]} == 0 )); then
    return 1                    # empty commit: nothing to verify
  fi

  # Containment proof FIRST — it is candidate-independent, so if it fails no
  # subject or counterpart can make this commit MERGED.
  if ! content_contained "$sha" "$base" "$upstream" "${files[@]}"; then
    return 1
  fi

  # Naming phase: the content is contained upstream, now pick the commit to
  # NAME as the counterpart. Prefer the first pickaxe candidate whose
  # subject matches; fall back to the first pickaxe hit overall (newest
  # first) — a contained commit whose upstream squash subject differs is
  # still MERGED.
  local keyfile='' best=0 a d p
  while IFS=$'\t' read -r a d p; do
    if [[ -z ${p:-} || $a == '-' || $d == '-' ]]; then continue; fi
    if (( a + d > best )); then best=$(( a + d )); keyfile=$p; fi
  done <<<"$numstat"
  if [[ -z $keyfile ]]; then
    return 1                    # contained but binary-only: no textual key file
  fi

  local patch
  patch=$(gitc diff-tree -p --no-commit-id --unified=0 --no-renames --root "$sha" -- "$keyfile") \
    || die 2 "patch failed for $sha"

  local -a tokens=()
  mapfile -t tokens < <(extract_tokens "$patch")
  if (( ${#tokens[@]} == 0 )); then
    return 1                    # no signature token: cannot anchor a counterpart name
  fi

  local tok csha csubj cand_norm candidates
  local first_subj='' first_any=''
  for tok in ${tokens[@]+"${tokens[@]}"}; do
    candidates=$(gitc log "$upstream" --format='%H%x09%s' -S "$tok" -- "$keyfile") \
      || die 2 "pickaxe failed for token $tok in $keyfile"
    while IFS=$'\t' read -r csha csubj; do
      if [[ -z ${csha:-} ]]; then continue; fi
      if [[ -z $first_any ]]; then
        first_any=$csha
      fi
      if [[ -z $first_subj ]]; then
        cand_norm=$(normalize_subject "$csubj")
        if subject_matches "$branch_norm" "$cand_norm"; then
          first_subj=$csha
        fi
      fi
    done <<<"$candidates"
    if [[ -n $first_subj ]]; then break; fi
  done

  if [[ -n $first_subj ]]; then
    FOUND_SHA=$first_subj
  elif [[ -n $first_any ]]; then
    FOUND_SHA=$first_any
  else
    return 1                    # contained but no pickaxe hit to anchor a name
  fi
  FOUND_SHORT=$(gitc rev-parse --short "$FOUND_SHA") \
    || die 2 "rev-parse failed for $FOUND_SHA"
  return 0
}

# --- self-test -------------------------------------------------------------

SELF_TEST_DIR=''
ST_SELF=''
ST_FAILS=0

st_repo() { # st_repo <dir> — fresh throwaway repo with a fixed identity
  mkdir -p "$1"
  git -C "$1" init -q -b main
  git -C "$1" config user.email selftest@example.com
  git -C "$1" config user.name SelfTest
  git -C "$1" config commit.gpgsign false
}

st_check() { # st_check <dir> <name> <expected-rc> <verdict-or-"-"> <args...>
  local dir=$1 name=$2 expected_rc=$3 verdict=$4
  shift 4
  local out rc=0
  out=$( cd "$dir" && "$ST_SELF" "$@" 2>&1 ) || rc=$?
  if (( rc != expected_rc )); then
    printf 'FAIL %s (exit %s, expected %s)\n%s\n' "$name" "$rc" "$expected_rc" "$out"
    ST_FAILS=$(( ST_FAILS + 1 ))
    return 0
  fi
  if [[ $verdict != '-' ]] && ! grep -qF -- "$verdict" <<<"$out"; then
    printf 'FAIL %s (output lacks "%s")\n%s\n' "$name" "$verdict" "$out"
    ST_FAILS=$(( ST_FAILS + 1 ))
    return 0
  fi
  printf 'PASS %s\n' "$name"
  return 0
}

# --self-test: build throwaway repos in a mktemp dir, run the regression
# matrix, print PASS/FAIL per case, clean up, exit nonzero on any failure.
self_test() {
  ST_SELF=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/${0##*/}
  ST_FAILS=0
  SELF_TEST_DIR=$(mktemp -d "${TMPDIR:-/tmp}/check-port-selftest.XXXXXX") || exit 2
  trap 'rm -rf "$SELF_TEST_DIR"' EXIT

  # Deterministic text tools; scratch git must not run the user's global
  # hooks (they make fixture commits take seconds each).
  export LC_ALL=C
  export GIT_CONFIG_COUNT=2
  export GIT_CONFIG_KEY_0=core.quotePath GIT_CONFIG_VALUE_0=false
  export GIT_CONFIG_KEY_1=core.hooksPath GIT_CONFIG_VALUE_1=/dev/null

  local R="$SELF_TEST_DIR" blob obj

  # (a) two distinct changed lines in one file, squash-merged -> MERGED
  st_repo "$R/a"
  printf 'base\n' > "$R/a/lib.txt"
  git -C "$R/a" add -A; git -C "$R/a" commit -qm init
  git -C "$R/a" checkout -qb feat
  printf 'port_marker_alpha one\nport_marker_beta two\n' >> "$R/a/lib.txt"
  git -C "$R/a" commit -qam "Add two markers"
  git -C "$R/a" checkout -q main
  git -C "$R/a" merge --squash -q feat
  git -C "$R/a" commit -qm "Add two markers (#201)"
  st_check "$R/a" "a: two changed lines in one file, squash-merged" 0 \
    "1/1 commits merged" feat main

  # (f) forced git failure in the proof path -> exit 2 (reuses repo a)
  blob=$(git -C "$R/a" rev-parse feat:lib.txt)
  obj="$R/a/.git/objects/${blob:0:2}/${blob:2}"
  chmod u+w "$obj" && printf 'corrupted-object' > "$obj"
  st_check "$R/a" "f: git failure in proof path" 2 "-" feat main

  # (b) a removed '-- ' line that main kept -> the removal counts -> MISSING
  st_repo "$R/b"
  printf 'head\n-- marker dashline\ntail\n' > "$R/b/lib.txt"
  git -C "$R/b" add -A; git -C "$R/b" commit -qm init
  git -C "$R/b" checkout -qb feat
  sed -i '/^-- marker dashline$/d' "$R/b/lib.txt"
  printf 'port_marker_extra one\n' >> "$R/b/lib.txt"
  git -C "$R/b" commit -qam "Rework markers"
  git -C "$R/b" checkout -q main
  printf 'port_marker_extra one\n' >> "$R/b/lib.txt"
  git -C "$R/b" commit -qam "Add extra"
  st_check "$R/b" "b: removed '-- ' line main kept" 1 "MISSING" feat main

  # (c) multi-commit squash with DIFFERENT subjects -> all MERGED via the
  #     subject fallback
  st_repo "$R/c"
  printf 'base\n' > "$R/c/lib.txt"
  git -C "$R/c" add -A; git -C "$R/c" commit -qm init
  git -C "$R/c" checkout -qb feat
  printf 'port_marker_alpha one\n' >> "$R/c/lib.txt"
  git -C "$R/c" commit -qam "Add alpha part"
  printf 'port_marker_beta two\n' >> "$R/c/lib.txt"
  git -C "$R/c" commit -qam "Add beta part"
  git -C "$R/c" checkout -q main
  git -C "$R/c" merge --squash -q feat
  git -C "$R/c" commit -qm "Add combined feature (#203)"
  st_check "$R/c" "c: different subjects, subject fallback" 0 \
    "2/2 commits merged" feat main

  # (d) main edited the file before the squash -> MERGED
  st_repo "$R/d"
  printf 'head\nmid\ntail\n' > "$R/d/lib.txt"
  git -C "$R/d" add -A; git -C "$R/d" commit -qm init
  git -C "$R/d" checkout -qb feat
  sed -i 's/^tail$/tail port_marker_gamma/' "$R/d/lib.txt"
  git -C "$R/d" commit -qam "Add gamma thing"
  git -C "$R/d" checkout -q main
  sed -i 's/^head$/head mainline/' "$R/d/lib.txt"
  git -C "$R/d" commit -qam "Mainline edit"
  git -C "$R/d" merge --squash -q feat
  git -C "$R/d" commit -qm "Add gamma thing (#204)"
  st_check "$R/d" "d: main edited file before squash" 0 "MERGED as" feat main

  # (e) a removal main did NOT make -> MISSING
  st_repo "$R/e"
  printf 'head\nmiddle line\ntail\n' > "$R/e/lib.txt"
  git -C "$R/e" add -A; git -C "$R/e" commit -qm init
  git -C "$R/e" checkout -qb feat
  sed -i '/^middle line$/d' "$R/e/lib.txt"
  git -C "$R/e" commit -qam "Drop middle line"
  st_check "$R/e" "e: removal main did not make" 1 "MISSING" feat main

  # Round-1 regression matrix
  st_repo "$R/g"
  printf 'base\n' > "$R/g/lib.txt"
  git -C "$R/g" add -A; git -C "$R/g" commit -qm init
  git -C "$R/g" checkout -qb solo
  printf 'port_marker_solo line\n' >> "$R/g/lib.txt"
  git -C "$R/g" commit -qam "Add feature"
  git -C "$R/g" checkout -q main
  git -C "$R/g" merge --squash -q solo
  git -C "$R/g" commit -qm "Add feature (#123)"
  st_check "$R/g" "g: single squash with (#NNN) subject" 0 "MERGED as" solo main

  git -C "$R/g" checkout -qb stray main
  printf 'port_marker_orphan extra\n' >> "$R/g/lib.txt"
  git -C "$R/g" commit -qam "Add orphan thing"
  st_check "$R/g" "h: unmerged branch" 1 "MISSING" stray main

  st_check "$R/g" "i1: no arguments" 2 "-"
  st_check "$R/g" "i2: unknown ref" 2 "-" solo no-such-ref

  if (( ST_FAILS > 0 )); then
    printf '%s: self-test FAILED (%d case(s))\n' "$PROG" "$ST_FAILS" >&2
    exit 1
  fi
  printf '%s: self-test passed all cases\n' "$PROG"
  exit 0
}

# --- main ------------------------------------------------------------------

main() {
  if [[ ${1-} == '--self-test' && $# -eq 1 ]]; then
    self_test                 # exits 0 (all pass) or 1 (any failure)
  fi
  if (( $# < 1 || $# > 2 )); then usage; fi
  case $1 in
    -h|--help)
      cat <<EOF
Usage: $PROG <branch-or-commit> [upstream-ref]
       $PROG --self-test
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

  # Merge base for the cumulative upstream diff; explicit rc mapping: 1 =
  # no common ancestor (nothing can be proven contained -> all MISSING),
  # anything worse is a git failure -> exit 2.
  local merge_base='' mb_rc=0
  if (( ${#shas[@]} > 0 )); then
    merge_base=$(gitc merge-base "$upstream" "$target") || mb_rc=$?
    if (( mb_rc > 1 )); then
      die 2 "merge-base failed for $upstream and $target (exit $mb_rc)"
    fi
    if (( mb_rc == 1 )); then
      merge_base=''
    fi
  fi

  local total=0 merged=0 sha short subject verdict
  for sha in ${shas[@]+"${shas[@]}"}; do
    total=$(( total + 1 ))
    short=$(gitc rev-parse --short "$sha") || die 2 "rev-parse failed for $sha"
    subject=$(gitc log -1 --format=%s "$sha") || die 2 "cannot read subject of $sha"
    FOUND_SHA=''
    FOUND_SHORT=''
    verdict=MISSING
    if find_counterpart "$sha" "$merge_base" "$upstream"; then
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
