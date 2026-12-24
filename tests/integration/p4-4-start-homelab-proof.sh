#!/usr/bin/env bash
set -euo pipefail
if [[ "$#" -ne 1 || ! "$1" =~ ^[0-9a-f]{32}$ ]]; then
  echo P4_4_INVALID_START_ARGUMENTS >&2
  exit 2
fi
RUN_ID="$1"
WORKSPACE="/tmp/jnbk-p44-bundle-$RUN_ID"
PROOF_ROOT="$WORKSPACE/proof"
if [[ ! -d "$PROOF_ROOT" || -L "$WORKSPACE" || -L "$PROOF_ROOT" ||
      "$(realpath -e -- "$PROOF_ROOT")" != "$PROOF_ROOT" ||
      "$(stat -c %u -- "$PROOF_ROOT")" != "$(id -u)" ]]; then
  echo P4_4_UNOWNED_PROOF_ROOT >&2
  exit 2
fi
cd -- "$PROOF_ROOT"
# HomelabHost itself requires exactly the two P4.4 files when no filenames are supplied.
# Every value crosses an argv boundary; no input is interpolated as PowerShell code.
exec pwsh -NoProfile -NonInteractive -ExecutionPolicy Bypass \
  -File ./tests/integration/run-service-gig-mongo.ps1 \
  -ExecutionMode HomelabHost -ProofRunId "$RUN_ID"
