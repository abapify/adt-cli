---
trigger: always_on
description: Keep ownership of act gates until they settle or hand off explicitly.
---

# Act Watch Ownership Rule

Do not end an `/act` ownership turn while a plain-shell detached watcher is
still the only thing observing the gate. Until the upstream mechanical
guardrail lands, use one of these ownership-preserving procedures:

1. Keep polling in-session until the gate settles; or
2. Launch watcher commands through the wake-capable `bro exec` path and verify
   that a completion/blocked notification path exists before ending the turn.

A plain detached `bro act wait --detach` is not ownership when newly arriving
threads can make the gate settle blocked without waking anyone.

If a circuit breaker makes waiting unsafe, ownership continues through
reproduction, legal thread triage/resolution, or an explicit factual blocker
handoff that names an owner and the next action. The ownership turn may end
once the gate settles or once that handoff is explicit.
