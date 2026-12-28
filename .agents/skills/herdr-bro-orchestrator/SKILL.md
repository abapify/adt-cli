---
name: herdr-bro-orchestrator
description: 'Repo-shipped policy for orchestrating cheap worker agents in isolated Herdr worktrees under bro convoys. USE WHEN delegating multi-item work to worker agents, running a backlog through bro convoys, or coordinating parallel PRs in this repository. Defines the concurrency budget and the mandatory post-PR watch step.'
---

# Herdr + bro Orchestrator Policy (this repository)

Thin policy slice for orchestrating worker agents through isolated Herdr
worktrees and bro convoys in this repo. The full orchestration loop (spawn
mechanics, Judge gates, teardown) lives with the orchestrator's skill
installation; this file pins the two rules that must hold in every convoy
run here: the concurrency budget and the post-PR watch.

## Concurrency budget

- Default to **1 active editing worker per repository**. Launch the next
  non-overlapping worker only after the previous worker's PR is already
  handed off to CI / merge train (zero overlapping `allowed_paths`).

### Mandatory post-PR watch step

A PR is a handoff, not completion. After opening a PR:

1. **Attach a watch before reporting anything** — either
   `gh pr checks <PR> --watch` (blocks until checks finish; pass the PR
   number or URL explicitly — a bare `gh pr checks` selects the current
   branch's PR and can watch the wrong PR or fail when the orchestrator
   runs from a different worktree than the worker) or an event watcher
   (`gh event listen --resource <pr-url> --event <review/state events>`),
   or the wake-capable `bro review act wait <PR>` path.
2. **Re-verify the exit gate after CI completes** — mergeability, review
   threads, and every required check re-read from the live source, not from
   the snapshot taken at open time.
3. **Never declare merge-ready from a polling snapshot.** A check status
   captured when the PR was opened is stale the moment a new commit, review
   thread, or CI re-run lands. Unwatched PRs rot.

The watch stays attached until the PR reaches a terminal state (merged or
closed). See `.agents/rules/git/act-watch-ownership.md` for the ownership
rules when a watcher is the only observer.
