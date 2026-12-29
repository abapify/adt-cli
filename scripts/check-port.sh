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
# Exit 1 = at least one commit is MISSING, UNVERIFIED, or SUPERSEDED without
#          a provable net replacement.
# Exit 2 = bad usage or git failure — fail closed.
# In --self-test mode: exit 0 = all cases pass, 1 = at least one case failed.
#
# The lookup runs from the repository toplevel (git rev-parse --show-toplevel)
# with GIT_LITERAL_PATHSPECS=1, and all filenames are read NUL-separated
# (diff-tree -z), so stored names like "[id]", quoted names, and invocations
# from a subdirectory behave exactly as stored.
#
# How it works, per unique non-merge commit (git rev-list --no-merges
# <upstream-ref>..<branch-or-commit>):
#   1. Touched files: git diff-tree --no-commit-id --name-only -r -z.
#   2. Content proof by CONTAINMENT with required lines: for every touched
#      file, the commit's changed lines (added AND removed, from
#      git diff <commit>^ <commit> -- <file>, normalized: +/- prefix
#      stripped, trailing whitespace trimmed, empty lines dropped) are
#      intersected with the branch net diff (git diff <merge-base> <target>
#      -- <file>) — lines the branch itself rewrote or reverted later are
#      not required from this commit — and the required sets must be
#      contained, with multiplicity, in the corresponding multisets of the
#      cumulative upstream diff (git diff <merge-base(upstream,branch)>
#      <upstream> -- <file>). Whole-file equality only proves anything when
#      the commit is the last change to its files; containment survives both
#      a squash that folds several branch commits into one file and
#      unrelated upstream edits made to the same files before the squash.
#   3. SUPERSEDED: a commit whose line sets are non-empty but whose required
#      sets came out empty was fully rewritten later on the branch. It
#      reports SUPERSEDED and counts as merged only when the branch net
#      diff is non-empty and itself contained upstream; a no-op branch net
#      (add then revert) is unverifiable and fails the run.
#   4. Files with nothing at line level to compare (binary blobs, empty
#      files, mode-only changes): the commit's tree entry (git ls-tree,
#      mode and blob) must equal the upstream entry, a deletion requires
#      the file to be absent upstream, and a mode change additionally
#      requires the upstream mode to equal the commit's new mode.
#   5. Counterpart naming: the subject is only a label. Pickaxe candidates
#      (git log <merge-base>..<upstream-ref> -S '<token>' -- <key-file>,
#      tokens pulled from the diff, key file = the most-changed text file)
#      are matched by normalized PREFIX subject — any trailing "(#NNN)"
#      PR-number suffix is stripped from both sides first, because squash
#      subjects carry it ("Add feature (#123)") and grep -qxF-style exact
#      matching fails on it. If no candidate's subject matches, the first
#      pickaxe hit (newest first) anchors the report; when naming finds
#      nothing at all (no key file, no token, no hit), a proven port still
#      reports "MERGED (content contained; counterpart unnamed)".
#   6. Merge commits: listed separately (git rev-list --merges). A merge
#      whose git diff-tree --cc output is empty carries nothing of its own
#      and is skipped; a merge with changes of its own is printed as
#      "UNVERIFIED (merge with own changes)" and counted as not merged.
#
# Diff-body lines that start with "-- " or "++ " are CONTENT, not headers:
# the per-file "+++ "/"--- " header pair is only honored before the first
# "@@" hunk header of each file, so a removed line like "-- marker" (diff
# line "--- marker") is counted as a removal.
#
# Proxy limits, documented honestly: this is a line-level proxy, not a
# semantic proof — a changed line that was later reworded or reverted
# upstream counts as missing. A commit whose lines the branch itself
# replaced is judged by the branch net replacement instead (see 3).
#
# Output:
#   One line per commit: "<sha> <subject> -> MERGED as <sha>",
#   "MERGED (content contained; counterpart unnamed)", "SUPERSEDED (...)",
#   "UNVERIFIED (merge with own changes)" or "MISSING", then a summary line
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
#   - --self-test builds throwaway repos under ${TMPDIR:-/tmp} with all
#     local git environment (GIT_DIR and friends) unset, runs the
#     regression matrix (containment, header-line handling, superseded
#     rewrites, subject fallback, merges, path handling, git-failure
#     mapping, round-1 behaviors), prints PASS/FAIL per case, cleans up
#     after itself, and never touches the surrounding repository.

set -Eeuo pipefail

# Deterministic, byte-oriented text tools: awk/grep/sort run in the C locale
# so binary or non-UTF-8 diff content cannot trip "Invalid multibyte data"
# warnings or locale-dependent collation.
export LC_ALL=C

readonly PROG=${0##*/}
readonly MAX_TOKENS=12

TMP_FILES=()
SELF_TEST_DIR=''

# Fail closed: any unexpected failure with a status outside the documented
# 0/1/2 space (a crashed git, a killed tool) is reported and turned into 2.
trap 'rc=$?; if (( rc > 2 )); then
        printf "%s: git failure (exit %d)\n" "$PROG" "$rc" >&2
        exit 2
      fi' ERR

# Single exit hook: scratch files and the self-test scratch tree never
# outlive the run, whatever the exit path.
cleanup() {
  local f
  for f in ${TMP_FILES[@]+"${TMP_FILES[@]}"}; do
    rm -f -- "$f"
  done
  if [[ -n $SELF_TEST_DIR ]]; then
    rm -rf -- "$SELF_TEST_DIR"
  fi
}
trap cleanup EXIT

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
  1  at least one commit missing, unverifiable or superseded-stuck
     (self-test: a case failed)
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

# multiset_intersect <a-lines> <b-lines> -> intersection on stdout
# Emits the lines present in BOTH lists, with multiplicity. Same subscript
# discipline as multiset_subset.
multiset_intersect() {
  local -A have=()
  local line count
  while IFS= read -r line; do
    if [[ -n $line ]]; then
      count=${have[$line]:-0}
      have[$line]=$(( count + 1 ))
    fi
  done <<<"$2"
  while IFS= read -r line; do
    if [[ -n $line ]] && [[ -n ${have[$line]:-} ]] && (( have[$line] > 0 )); then
      printf '%s\n' "$line"
      have[$line]=$(( have[$line] - 1 ))
    fi
  done <<<"$1"
}

# Classification of the content proof. Set by content_contained:
#   contained         - every required line set / tree entry is contained
#   missing           - content not carried upstream
#   superseded_counts - fully rewritten later on the branch, and the branch
#                       net replacement is itself contained upstream
#   superseded_stuck  - fully rewritten later on the branch, but the branch
#                       net diff is empty or not contained (unverifiable)
CC_STATUS=''

# Content proof (header steps 2-4). Runs inside an `if` condition where the
# ERR trap never fires, so every git call maps real failures to exit 2
# explicitly. Returns 0 for contained/superseded_counts, 1 otherwise.
content_contained() { # <commit> <merge-base> <target> <upstream> <file>...
  local sha=$1 base=$2 target=$3 upstream=$4
  CC_STATUS=missing
  if [[ -z $base ]]; then
    return 1                    # unrelated histories: nothing can be proven
  fi
  shift 4
  local file patch raw meta om nm ob nb st
  local commit_entry upstream_entry u_mode
  local c_add c_rem n_add n_rem u_add u_rem req_add req_rem
  local files_with_lines=0 files_superseded=0 any_required=0
  local sup_net_nonempty=0 sup_contained_ok=1
  for file in "$@"; do
    # Raw entry: old/new mode for the mode rule and the deletion case.
    raw=$(gitc diff-tree -r --raw --no-commit-id --no-renames --root "$sha" -- "$file") \
      || die 2 "raw diff failed for $sha -- $file"
    om=''; nm=''
    if [[ -n $raw ]]; then
      meta=${raw%%$'\n'*}
      meta=${meta%%$'\t'*}      # ":100644 100755 <oldblob> <newblob> M"
      read -r om nm ob nb st <<<"$meta"
      om=${om#:}
    fi

    # A mode change must survive upstream: the upstream entry's mode has to
    # equal the commit's new mode.
    if [[ -n $nm && $nm != 000000 && $om != "$nm" ]]; then
      upstream_entry=$(gitc ls-tree "$upstream" -- "$file") \
        || die 2 "ls-tree failed for $upstream -- $file"
      u_mode=${upstream_entry%%[[:space:]]*}
      if [[ $u_mode != "$nm" ]]; then
        return 1                # CC_STATUS stays missing
      fi
    fi

    # The commit's own changed lines for this file.
    patch=$(gitc diff-tree -p --no-commit-id --unified=0 --no-renames --root "$sha" -- "$file") \
      || die 2 "commit diff failed for $sha -- $file"
    c_add=$(side_lines '+' <<<"$patch")
    c_rem=$(side_lines '-' <<<"$patch")

    if [[ -z $c_add && -z $c_rem ]]; then
      # Nothing at line level to compare (binary blob, empty file, mode
      # change only): the tree entry at the commit must equal the upstream
      # entry, and a deletion needs the file absent upstream.
      commit_entry=$(gitc ls-tree "$sha" -- "$file") \
        || die 2 "ls-tree failed for $sha -- $file"
      upstream_entry=$(gitc ls-tree "$upstream" -- "$file") \
        || die 2 "ls-tree failed for $upstream -- $file"
      if [[ -z $commit_entry ]]; then
        if [[ -n $upstream_entry ]]; then
          return 1              # deletion not carried upstream
        fi
      elif [[ $commit_entry != "$upstream_entry" ]]; then
        return 1                # blob/mode not carried upstream
      fi
      continue
    fi

    files_with_lines=$(( files_with_lines + 1 ))

    # Branch net diff: what the WHOLE branch did to this file. Lines the
    # branch itself rewrote or reverted later are not required from this
    # commit.
    patch=$(gitc diff --no-color --unified=0 "$base" "$target" -- "$file") \
      || die 2 "branch net diff failed for $base..$target -- $file"
    n_add=$(side_lines '+' <<<"$patch")
    n_rem=$(side_lines '-' <<<"$patch")

    # Cumulative upstream diff for this file.
    patch=$(gitc diff --no-color --unified=0 "$base" "$upstream" -- "$file") \
      || die 2 "upstream diff failed for $base..$upstream -- $file"
    u_add=$(side_lines '+' <<<"$patch")
    u_rem=$(side_lines '-' <<<"$patch")

    # Required lines = the commit's lines intersected with the branch net.
    req_add=$(multiset_intersect "$c_add" "$n_add")
    req_rem=$(multiset_intersect "$c_rem" "$n_rem")

    if [[ -z $req_add && -z $req_rem ]]; then
      # Every line this commit changed was replaced later on the branch.
      files_superseded=$(( files_superseded + 1 ))
      if [[ -n $n_add || -n $n_rem ]]; then
        sup_net_nonempty=1
        if ! multiset_subset "$n_add" "$u_add" || ! multiset_subset "$n_rem" "$u_rem"; then
          sup_contained_ok=0
        fi
      fi
      continue
    fi

    any_required=1
    if ! multiset_subset "$req_add" "$u_add" || ! multiset_subset "$req_rem" "$u_rem"; then
      return 1                  # CC_STATUS stays missing
    fi
  done

  if (( any_required == 1 )); then
    CC_STATUS=contained
    return 0
  fi
  if (( files_superseded > 0 )); then
    if (( sup_net_nonempty == 1 )) && (( sup_contained_ok == 1 )); then
      CC_STATUS=superseded_counts
      return 0
    fi
    CC_STATUS=superseded_stuck
    return 1
  fi
  CC_STATUS=contained           # no line-level files: the entry checks decided
  return 0
}

FOUND_SHA=''
FOUND_SHORT=''

# On success (content ported) set FOUND_SHA/FOUND_SHORT and return 0 — a
# proven port with no nameable counterpart reports FOUND_SHORT='(unnamed)'.
# Return 1 when the content is missing or unverifiable. Runs inside an `if`
# condition, so every git call maps real failures to exit 2 explicitly.
find_counterpart() {
  local sha=$1 base=$2 target=$3 upstream=$4
  local subject branch_norm
  subject=$(gitc log -1 --format=%s "$sha") || die 2 "cannot read subject of $sha"
  branch_norm=$(normalize_subject "$subject")

  # Touched files, NUL-separated so stored filenames survive verbatim.
  local tmp entry
  tmp=$(mktemp "${TMPDIR:-/tmp}/check-port.XXXXXX") || die 2 "mktemp failed"
  TMP_FILES+=( "$tmp" )
  local -a files=()
  if ! gitc diff-tree --no-commit-id --name-only -r --no-renames --root -z "$sha" >"$tmp"; then
    die 2 "diff-tree failed for $sha"
  fi
  while IFS= read -r -d '' entry; do
    files+=( "$entry" )
  done <"$tmp"
  if (( ${#files[@]} == 0 )); then
    return 1                    # empty commit: nothing to verify
  fi

  # Containment proof FIRST — it is candidate-independent, so if it fails no
  # subject or counterpart can make this commit MERGED.
  if ! content_contained "$sha" "$base" "$target" "$upstream" "${files[@]}"; then
    return 1                    # CC_STATUS: missing | superseded_stuck
  fi
  if [[ $CC_STATUS == 'superseded_counts' ]]; then
    return 0                    # verdict recorded; the net rewrite is the port
  fi

  # Naming phase: the content is contained upstream, now pick the commit to
  # NAME as the counterpart. Prefer the first pickaxe candidate whose
  # subject matches; fall back to the first pickaxe hit overall (newest
  # first), restricted to the post-merge-base history so pre-base commits
  # can never be named. Naming is best-effort: no key file, no token, or no
  # pickaxe hit leaves the port proven but unnamed.
  if ! gitc diff-tree --no-commit-id --numstat -r --no-renames --root -z "$sha" >"$tmp"; then
    die 2 "diff-tree --numstat failed for $sha"
  fi
  local keyfile='' best=0 a d p
  while IFS= read -r -d '' entry; do
    IFS=$'\t' read -r a d p <<<"$entry"
    if [[ -z ${p:-} || $a == '-' || $d == '-' ]]; then continue; fi
    if (( a + d > best )); then best=$(( a + d )); keyfile=$p; fi
  done <"$tmp"

  if [[ -z $keyfile ]]; then
    FOUND_SHA=''
    FOUND_SHORT='(unnamed)'
    return 0
  fi

  local patch
  patch=$(gitc diff-tree -p --no-commit-id --unified=0 --no-renames --root "$sha" -- "$keyfile") \
    || die 2 "patch failed for $sha"

  local -a tokens=()
  mapfile -t tokens < <(extract_tokens "$patch")
  if (( ${#tokens[@]} == 0 )); then
    FOUND_SHA=''
    FOUND_SHORT='(unnamed)'
    return 0
  fi

  local tok csha csubj cand_norm candidates
  local first_subj='' first_any=''
  for tok in ${tokens[@]+"${tokens[@]}"}; do
    candidates=$(gitc log "${base}..${upstream}" --format='%H%x09%s' -S "$tok" -- "$keyfile") \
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
    FOUND_SHA=''
    FOUND_SHORT='(unnamed)'
    return 0
  fi
  FOUND_SHORT=$(gitc rev-parse --short "$FOUND_SHA") \
    || die 2 "rev-parse failed for $FOUND_SHA"
  return 0
}

# --- self-test -------------------------------------------------------------

SELF_TEST_DIR=''
ST_SELF=''
ST_FAILS=0
ST_SENTINEL=''

st_repo() { # st_repo <dir> — fresh throwaway repo with a fixed identity
  mkdir -p "$1"
  git -C "$1" init -q -b main
  git -C "$1" config user.email selftest@example.com
  git -C "$1" config user.name SelfTest
  git -C "$1" config commit.gpgsign false
}

# st_sed <file> <sed-args...> — portable in-place edit for fixtures (no
# sed -i, whose backup-extension handling differs between GNU and BSD).
st_sed() {
  local f=$1
  shift
  sed "$@" "$f" >"$f.tmp" && mv "$f.tmp" "$f"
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
  unset $(git rev-parse --local-env-vars) GIT_CEILING_DIRECTORIES
  ST_SELF=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)/${0##*/}
  ST_FAILS=0
  ST_SENTINEL=''
  SELF_TEST_DIR=$(mktemp -d "${TMPDIR:-/tmp}/check-port-selftest.XXXXXX") || exit 2

  # Deterministic text tools; scratch git must not run the user's global
  # hooks (they make fixture commits take seconds each).
  export LC_ALL=C
  export GIT_CONFIG_COUNT=2
  export GIT_CONFIG_KEY_0=core.quotePath GIT_CONFIG_VALUE_0=false
  export GIT_CONFIG_KEY_1=core.hooksPath GIT_CONFIG_VALUE_1=/dev/null

  local R="$SELF_TEST_DIR" blob obj sentinel_before sentinel_after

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
  st_sed "$R/b/lib.txt" '/^-- marker dashline$/d'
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
  st_sed "$R/d/lib.txt" 's/^tail$/tail port_marker_gamma/'
  git -C "$R/d" commit -qam "Add gamma thing"
  git -C "$R/d" checkout -q main
  st_sed "$R/d/lib.txt" 's/^head$/head mainline/'
  git -C "$R/d" commit -qam "Mainline edit"
  git -C "$R/d" merge --squash -q feat
  git -C "$R/d" commit -qm "Add gamma thing (#204)"
  st_check "$R/d" "d: main edited file before squash" 0 "MERGED as" feat main

  # (e) a removal main did NOT make -> MISSING
  st_repo "$R/e"
  printf 'head\nmiddle line\ntail\n' > "$R/e/lib.txt"
  git -C "$R/e" add -A; git -C "$R/e" commit -qm init
  git -C "$R/e" checkout -qb feat
  st_sed "$R/e/lib.txt" '/^middle line$/d'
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

  # (A1) unported binary blob -> MISSING (tree entry must match upstream)
  st_repo "$R/na"
  printf 'base\n' > "$R/na/lib.txt"
  git -C "$R/na" add -A; git -C "$R/na" commit -qm init
  git -C "$R/na" checkout -qb feat
  printf 'BIN\001\002\003' > "$R/na/blob.bin"
  git -C "$R/na" add -A; git -C "$R/na" commit -qm "Add blob"
  st_check "$R/na" "A1: unported binary blob" 1 "MISSING" feat main

  # (A2) unported empty file -> MISSING
  st_repo "$R/ne"
  printf 'base\n' > "$R/ne/lib.txt"
  git -C "$R/ne" add -A; git -C "$R/ne" commit -qm init
  git -C "$R/ne" checkout -qb feat
  : > "$R/ne/empty.txt"
  git -C "$R/ne" add -A; git -C "$R/ne" commit -qm "Add empty file"
  st_check "$R/ne" "A2: unported empty file" 1 "MISSING" feat main

  # (A3) lost mode (chmod upstream never took) -> MISSING
  st_repo "$R/nm"
  printf 'base\n' > "$R/nm/lib.txt"
  git -C "$R/nm" add -A; git -C "$R/nm" commit -qm init
  git -C "$R/nm" checkout -qb feat
  chmod +x "$R/nm/lib.txt"
  git -C "$R/nm" add -A; git -C "$R/nm" commit -qm "Make lib executable"
  st_check "$R/nm" "A3: lost mode change" 1 "MISSING" feat main

  # (B1) a [id] file ported to the wrong file -> MISSING (literal pathspecs
  #      stop "[id]" from glob-matching "i")
  st_repo "$R/nb1"
  printf 'base\n' > "$R/nb1/lib.txt"
  git -C "$R/nb1" add -A; git -C "$R/nb1" commit -qm init
  git -C "$R/nb1" checkout -qb feat
  printf 'port_marker_bracket line\n' > "$R/nb1/[id]"
  git -C "$R/nb1" add -A; git -C "$R/nb1" commit -qm "Add bracket file"
  git -C "$R/nb1" checkout -q main
  printf 'port_marker_bracket line\n' > "$R/nb1/i"
  git -C "$R/nb1" add -A; git -C "$R/nb1" commit -qm "Add i file"
  st_check "$R/nb1" "B1: [id] ported to the wrong file" 1 "MISSING" feat main

  # (B2) a quoted name (git c-quotes it) ported to the wrong file -> MISSING
  #      (-z reads the name as stored, quoting never leaks into the lookup)
  st_repo "$R/nb2"
  printf 'base\n' > "$R/nb2/lib.txt"
  git -C "$R/nb2" add -A; git -C "$R/nb2" commit -qm init
  git -C "$R/nb2" checkout -qb feat
  printf 'port_marker_quoted line\n' > "$R/nb2/we\"ird.txt"
  git -C "$R/nb2" add -A; git -C "$R/nb2" commit -qm "Add quoted name"
  git -C "$R/nb2" checkout -q main
  printf 'port_marker_quoted line\n' > "$R/nb2/plain.txt"
  git -C "$R/nb2" add -A; git -C "$R/nb2" commit -qm "Add plain file"
  st_check "$R/nb2" "B2: quoted name ported to the wrong file" 1 "MISSING" feat main

  # (B3) run from a subdirectory -> MERGED (main cds to the toplevel)
  mkdir -p "$R/g/sub"
  st_check "$R/g/sub" "B3: run from a subdirectory" 0 "MERGED as" solo main

  # (C) merge-only branch with its own changes -> UNVERIFIED, exit 1
  st_repo "$R/nc"
  printf 'head\nmid\ntail\n' > "$R/nc/lib.txt"
  git -C "$R/nc" add -A; git -C "$R/nc" commit -qm init
  git -C "$R/nc" checkout -qb side
  st_sed "$R/nc/lib.txt" 's/^mid$/mid side/'
  git -C "$R/nc" commit -qam "Side edit"
  git -C "$R/nc" checkout -q main
  git -C "$R/nc" checkout -qb mg
  st_sed "$R/nc/lib.txt" 's/^mid$/mid mg/'
  git -C "$R/nc" commit -qam "Mg edit"
  git -C "$R/nc" merge side >/dev/null 2>&1 || true
  printf 'head\nmid merged-unique\ntail\n' > "$R/nc/lib.txt"
  git -C "$R/nc" add -A
  git -C "$R/nc" commit -qm "Merge side with unique resolution"
  st_check "$R/nc" "C: dirty merge reported UNVERIFIED" 1 \
    "UNVERIFIED (merge with own changes)" mg main

  # (E1) lines rewritten later on the branch (O->N1->N2), squash-merged
  #      -> both MERGED (2/2), the first via SUPERSEDED
  st_repo "$R/ne1"
  printf 'original O line\n' > "$R/ne1/lib.txt"
  git -C "$R/ne1" add -A; git -C "$R/ne1" commit -qm init
  git -C "$R/ne1" checkout -qb feat
  st_sed "$R/ne1/lib.txt" 's/^original O line$/next N1 line/'
  git -C "$R/ne1" commit -qam "Rewrite to N1"
  st_sed "$R/ne1/lib.txt" 's/^next N1 line$/final N2 line/'
  git -C "$R/ne1" commit -qam "Rewrite to N2"
  git -C "$R/ne1" checkout -q main
  git -C "$R/ne1" merge --squash -q feat
  git -C "$R/ne1" commit -qm "Rewrite chain (#205)"
  st_check "$R/ne1" "E1: rewritten lines, squash-merged" 0 \
    "2/2 commits merged" feat main

  # (E3) add a line, rewrite it later on the branch, squash-merged -> the
  #      adding commit is SUPERSEDED (net rewrite carried upstream) and
  #      still counts as merged
  st_repo "$R/ne3"
  printf 'base\n' > "$R/ne3/lib.txt"
  git -C "$R/ne3" add -A; git -C "$R/ne3" commit -qm init
  git -C "$R/ne3" checkout -qb feat
  printf 'seed_marker_alpha line\n' >> "$R/ne3/lib.txt"
  git -C "$R/ne3" commit -qam "Add seed"
  st_sed "$R/ne3/lib.txt" 's/^seed_marker_alpha line$/final_marker_line here/'
  git -C "$R/ne3" commit -qam "Rewrite seed"
  git -C "$R/ne3" checkout -q main
  git -C "$R/ne3" merge --squash -q feat
  git -C "$R/ne3" commit -qm "Rewrite chain (#205)"
  st_check "$R/ne3" "E3: superseded commit counts as merged" 0 \
    "2/2 commits merged" feat main
  st_check "$R/ne3" "E3b: SUPERSEDED verdict printed" 0 "SUPERSEDED" feat main

  # (E2) add+revert on the branch (no-op net) -> unverifiable, exit 1
  st_repo "$R/ne2"
  printf 'base\n' > "$R/ne2/lib.txt"
  git -C "$R/ne2" add -A; git -C "$R/ne2" commit -qm init
  git -C "$R/ne2" checkout -qb feat
  printf 'transient line\n' >> "$R/ne2/lib.txt"
  git -C "$R/ne2" commit -qam "Add transient"
  st_sed "$R/ne2/lib.txt" '/^transient line$/d'
  git -C "$R/ne2" commit -qam "Drop transient"
  git -C "$R/ne2" checkout -q main
  git -C "$R/ne2" merge --squash -q feat
  git -C "$R/ne2" commit -q --allow-empty -m "Add and drop (#206)"
  st_check "$R/ne2" "E2: add+revert is unverifiable" 1 "SUPERSEDED" feat main

  # (F) contained content with no extractable token -> MERGED (unnamed)
  st_repo "$R/nf"
  printf 'base\n' > "$R/nf/lib.txt"
  git -C "$R/nf" add -A; git -C "$R/nf" commit -qm init
  git -C "$R/nf" checkout -qb feat
  printf 'x=1\n' >> "$R/nf/lib.txt"
  git -C "$R/nf" commit -qam "Set x"
  git -C "$R/nf" checkout -q main
  git -C "$R/nf" merge --squash -q feat
  git -C "$R/nf" commit -qm "Set x (#207)"
  st_check "$R/nf" "F: no-token port is MERGED (unnamed)" 0 \
    "MERGED (content contained; counterpart unnamed)" feat main

  # (D) isolation: the full matrix also passes when invoked with GIT_DIR
  #     pointing at a sentinel repo, and the sentinel stays untouched. The
  #     nested run skips its own D-case via CHECK_PORT_SELFTEST_NESTED.
  if [[ ${CHECK_PORT_SELFTEST_NESTED-} != 1 ]]; then
    st_repo "$R/sentinel"
    git -C "$R/sentinel" commit -q --allow-empty -m "sentinel head"
    sentinel_before=$(git -C "$R/sentinel" rev-parse HEAD)
    if ( cd "$R" && GIT_DIR="$R/sentinel/.git" CHECK_PORT_SELFTEST_NESTED=1 \
         "$ST_SELF" --self-test >/dev/null 2>&1 ); then
      printf 'PASS D1: full matrix under sentinel GIT_DIR\n'
    else
      printf 'FAIL D1: matrix failed under sentinel GIT_DIR\n'
      ST_FAILS=$(( ST_FAILS + 1 ))
    fi
    sentinel_after=$(git -C "$R/sentinel" rev-parse HEAD)
    if [[ $sentinel_before == "$sentinel_after" ]]; then
      printf 'PASS D2: sentinel repo HEAD unchanged\n'
    else
      printf 'FAIL D2: sentinel repo HEAD changed (%s -> %s)\n' \
        "$sentinel_before" "$sentinel_after"
      ST_FAILS=$(( ST_FAILS + 1 ))
    fi
  fi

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

  # Run from anywhere inside the worktree; pathspecs literal so a stored
  # filename like "[id]" matches as itself.
  local top
  top=$(gitc rev-parse --show-toplevel) || die 2 "not inside a git repository"
  cd "$top" || die 2 "cannot enter repository root: $top"
  export GIT_LITERAL_PATHSPECS=1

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
    CC_STATUS=''
    FOUND_SHA=''
    FOUND_SHORT=''
    if find_counterpart "$sha" "$merge_base" "$target" "$upstream"; then
      merged=$(( merged + 1 ))
      if [[ $CC_STATUS == 'superseded_counts' ]]; then
        verdict="SUPERSEDED (net rewrite carried upstream)"
      elif [[ $FOUND_SHORT == '(unnamed)' ]]; then
        verdict="MERGED (content contained; counterpart unnamed)"
      else
        verdict="MERGED as ${FOUND_SHORT}"
      fi
    else
      if [[ $CC_STATUS == 'superseded_stuck' ]]; then
        verdict="SUPERSEDED (branch net change unverifiable)"
      else
        verdict=MISSING
      fi
    fi
    printf '%s %s -> %s\n' "$short" "$subject" "$verdict"
  done

  # Merge commits: a clean merge carries nothing of its own and is skipped;
  # a merge with changes of its own cannot be proven contained and is
  # reported UNVERIFIED, counting as not merged.
  local merge_list msha mshort msubject mraw
  merge_list=$(gitc rev-list --merges "${upstream}..${target}") \
    || die 2 "rev-list --merges failed for ${upstream}..${target}"
  if [[ -n $merge_list ]]; then
    while IFS= read -r msha; do
      if [[ -z $msha ]]; then continue; fi
      mraw=$(gitc diff-tree --cc --no-commit-id -r "$msha") \
        || die 2 "diff-tree --cc failed for $msha"
      if [[ -n $mraw ]]; then
        total=$(( total + 1 ))
        mshort=$(gitc rev-parse --short "$msha") || die 2 "rev-parse failed for $msha"
        msubject=$(gitc log -1 --format=%s "$msha") || die 2 "cannot read subject of $msha"
        printf '%s %s -> UNVERIFIED (merge with own changes)\n' "$mshort" "$msubject"
      fi
    done <<<"$merge_list"
  fi

  printf '%d/%d commits merged into %s\n' "$merged" "$total" "$upstream"
  if (( merged == total )); then
    exit 0
  fi
  exit 1
}

main "$@"
