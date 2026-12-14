#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ "${ADT_DEMO_SKIP_BUILD:-0}" != "1" ]]; then
  NX_DAEMON=false bunx nx build adt-cli
fi

bunx tsx scripts/demo-cli-workflow.ts "$@"
