#!/usr/bin/env bash
set -euo pipefail
umask 077

MODE=CONTROL
if [[ "$#" -gt 0 && "$1" == "--worker" ]]; then
  MODE=WORKER
  shift
fi
if [[ "$#" -ne 5 ]]; then
  echo P4_4_INVALID_BOOTSTRAP_ARGUMENTS >&2
  exit 2
fi
RUN_ID="$1"
REPOSITORY_SHA="$2"
REPOSITORY_BRANCH="$3"
TEST_FILES="$4"
INPUT_AGGREGATE="$5"
EXACT_FILES="service-publication-transaction.integration.test.ts,service-publication-transaction-participant.integration.test.ts"
REVERSED_FILES="service-publication-transaction-participant.integration.test.ts,service-publication-transaction.integration.test.ts"
if [[ ! "$RUN_ID" =~ ^[0-9a-f]{32}$ || ! "$REPOSITORY_SHA" =~ ^[0-9a-f]{40}$ ||
      "$REPOSITORY_BRANCH" != "v2/main" ||
      ( "$TEST_FILES" != "$EXACT_FILES" && "$TEST_FILES" != "$REVERSED_FILES" ) ||
      ! "$INPUT_AGGREGATE" =~ ^[0-9a-f]{64}$ ]]; then
  echo P4_4_INVALID_BOOTSTRAP_AUTHORITY >&2
  exit 2
fi
SAFE_PATH=/usr/local/bin:/usr/bin:/bin
export PATH="$SAFE_PATH"
if [[ "$(hostname)" != "proof-host" ]]; then
  echo P4_4_HOMELAB_HOST_TARGET_NOT_ISOLATED >&2
  exit 2
fi
WORKSPACE="/tmp/jnbk-p44-bundle-$RUN_ID"
PROOF_ROOT="$WORKSPACE/proof"
RECEIPT_DIR="/tmp/jnbk-p44-receipt-$RUN_ID"
OWNER_LINE="$RUN_ID $REPOSITORY_SHA $INPUT_AGGREGATE"
CURRENT_UID="$(id -u)"

owned_directory() {
  local directory="$1"
  [[ -d "$directory" && ! -L "$directory" &&
     "$(realpath -e -- "$directory")" == "$directory" &&
     "$(stat -c '%u:%a' -- "$directory")" == "$CURRENT_UID:700" &&
     -f "$directory/owner" && ! -L "$directory/owner" &&
     "$(stat -c '%u:%a' -- "$directory/owner")" == "$CURRENT_UID:600" &&
     "$(cat -- "$directory/owner")" == "$OWNER_LINE" ]]
}
owned_file() {
  [[ -f "$1" && ! -L "$1" && "$(stat -c %u -- "$1")" == "$CURRENT_UID" ]]
}
if ! owned_directory "$WORKSPACE" || ! owned_directory "$RECEIPT_DIR"; then
  echo P4_4_REMOTE_OWNERSHIP_MISMATCH >&2
  exit 2
fi

if [[ "$MODE" == CONTROL ]]; then
  # A lost control connection cannot interrupt the claim-to-detach transition.
  trap '' HUP
  if [[ -e "$RECEIPT_DIR/launch-claimed" || -L "$RECEIPT_DIR/launch-claimed" ]]; then
    if ! owned_file "$RECEIPT_DIR/launch-claimed" ||
       [[ "$(stat -c %a -- "$RECEIPT_DIR/launch-claimed")" != 600 ||
          "$(cat -- "$RECEIPT_DIR/launch-claimed")" != "$OWNER_LINE" ]]; then
      echo P4_4_INVALID_DURABLE_LAUNCH_CLAIM >&2
      exit 2
    fi
    echo "PROOF_ALREADY_CLAIMED=$RUN_ID"
    exit 0
  fi
  if [[ -e "$WORKSPACE/launch-claimed" ]]; then
    if [[ ! -d "$WORKSPACE/launch-claimed" || -L "$WORKSPACE/launch-claimed" ||
          "$(stat -c '%u:%a' -- "$WORKSPACE/launch-claimed")" != "$CURRENT_UID:700" ]]; then
      echo P4_4_INVALID_LAUNCH_CLAIM >&2
      exit 2
    fi
    echo "PROOF_ALREADY_CLAIMED=$RUN_ID"
    exit 0
  fi
  for input in proof.tar p4-4-input-manifest.json bootstrap-p4-4-homelab-host.sh; do
    if ! owned_file "$WORKSPACE/$input"; then
      echo P4_4_BOOTSTRAP_INPUT_MISSING_OR_UNOWNED >&2
      exit 2
    fi
  done
  for binary in node npm pwsh python3 timeout setsid nohup ps; do
    command -v "$binary" >/dev/null || { echo P4_4_HOST_DEPENDENCY_MISSING >&2; exit 2; }
  done
  if ! mkdir -m 700 -- "$WORKSPACE/launch-claimed"; then
    if [[ -d "$WORKSPACE/launch-claimed" && ! -L "$WORKSPACE/launch-claimed" &&
          "$(stat -c '%u:%a' -- "$WORKSPACE/launch-claimed")" == "$CURRENT_UID:700" ]]; then
      echo P4_4_LAUNCH_ALREADY_CLAIMED
      exit 0
    fi
    echo P4_4_LAUNCH_CLAIM_FAILED >&2
    exit 2
  fi
  # This marker survives bundle cleanup, closing the cleanup-to-final-receipt
  # observation window for a reconnecting parent.
  (set -o noclobber; printf '%s\n' "$OWNER_LINE" >"$RECEIPT_DIR/launch-claimed")
  nohup setsid env -i PATH="$SAFE_PATH" LANG=C.UTF-8 LC_ALL=C.UTF-8 \
    bash --noprofile --norc "$WORKSPACE/bootstrap-p4-4-homelab-host.sh" --worker \
    "$RUN_ID" "$REPOSITORY_SHA" "$REPOSITORY_BRANCH" "$TEST_FILES" "$INPUT_AGGREGATE" \
    </dev/null >"$RECEIPT_DIR/run.log" 2>&1 &
  echo "PROOF_DETACHED_PID=$!"
  echo "PROOF_RECEIPT_DIR=$RECEIPT_DIR"
  exit 0
fi

if [[ ! -d "$WORKSPACE/launch-claimed" || -L "$WORKSPACE/launch-claimed" ||
      "$(stat -c '%u:%a' -- "$WORKSPACE/launch-claimed")" != "$CURRENT_UID:700" ]]; then
  echo P4_4_WORKER_LAUNCH_CLAIM_MISSING >&2
  exit 2
fi
# Only the first worker may enter. Retries always observe this run, never replace it.
mkdir -m 700 -- "$WORKSPACE/launch-claimed/worker" || exit 2
WORKER_PID="$$"
WORKER_SESSION="$(ps -o sid= -p "$WORKER_PID" | tr -d ' ')"
printf '%s\n' "$WORKER_PID" >"$RECEIPT_DIR/worker-pid"
STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
STAGE=DETACHING
RUNNER_STARTED=false
RUNNER_FINISHED=false
AUTHORITY=UNKNOWN

finish_workflow() {
  local original_exit="$?"
  trap - EXIT HUP INT TERM
  set +e
  local final_exit="$original_exit"
  local runner_receipt_accepted=false
  local workspace_residual=1
  local child_residual=-1
  if [[ "$RUNNER_FINISHED" == true ]]; then
    if python3 - "$RECEIPT_DIR/99-final-receipt.json" "$RUN_ID" "$REPOSITORY_SHA" "$INPUT_AGGREGATE" "$original_exit" <<'PY'
import json, os, stat, sys
filename, run_id, sha, aggregate, expected_exit = sys.argv[1:]
try:
    info = os.lstat(filename)
    assert stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
    with open(filename, encoding="utf-8-sig") as stream:
        receipt = json.load(stream)
    assert receipt["proofRunId"] == run_id
    assert receipt["repositorySha"] == sha
    assert receipt["inputManifestAggregate"] == aggregate
    assert type(receipt["exitCode"]) is int and receipt["exitCode"] == int(expected_exit)
    assert receipt["status"] == ("COMPLETE" if int(expected_exit) == 0 else "FAILED")
except (OSError, ValueError, KeyError, AssertionError):
    sys.exit(1)
PY
    then
      runner_receipt_accepted=true
    elif [[ "$final_exit" == 0 ]]; then
      final_exit=71
    fi
  elif [[ "$final_exit" == 0 ]]; then
    final_exit=72
  fi

  # A dedicated session lets cleanup identify only this worker's remaining children.
  python3 - "$WORKER_PID" "$WORKER_SESSION" >"$RECEIPT_DIR/child-residual.txt" <<'PY'
import os, signal, sys, time
worker, session = map(int, sys.argv[1:])
excluded = {worker, os.getpid()}
def children():
    result = {}
    for entry in os.listdir("/proc"):
        if not entry.isdigit() or int(entry) in excluded:
            continue
        try:
            with open("/proc/" + entry + "/stat") as stream:
                fields = stream.read().rsplit(")", 1)[1].split()
            if int(fields[3]) == session and fields[0] != "Z":
                assert os.stat("/proc/" + entry).st_uid == os.getuid()
                result[int(entry)] = fields[19]
        except (FileNotFoundError, ProcessLookupError):
            pass
    return result
assert worker == session and os.getsid(0) == session
for sig, delay in ((signal.SIGTERM, 3), (signal.SIGKILL, 1)):
    candidates = children()
    if not candidates:
        break
    for pid, started in candidates.items():
        if children().get(pid) == started:
            try:
                os.kill(pid, sig)
            except ProcessLookupError:
                pass
    time.sleep(delay)
print(len(children()))
PY
  read -r child_residual <"$RECEIPT_DIR/child-residual.txt"
  if [[ ! "$child_residual" =~ ^[0-9]+$ || "$child_residual" != 0 ]]; then
    child_residual=-1
    final_exit=73
  fi
  cd -- "$RECEIPT_DIR" || final_exit=74
  if owned_directory "$WORKSPACE" && owned_directory "$RECEIPT_DIR"; then
    rm -rf -- "$WORKSPACE"
    if [[ ! -e "$WORKSPACE" && ! -L "$WORKSPACE" ]]; then workspace_residual=0; fi
  fi
  if [[ "$workspace_residual" != 0 ]]; then final_exit=75; fi

  # Receipts/logs deliberately survive workspace cleanup. No terminal success is
  # published until the runner's post-cleanup receipt and this cleanup agree.
  if owned_directory "$RECEIPT_DIR"; then
    python3 - "$RECEIPT_DIR" "$RUN_ID" "$REPOSITORY_SHA" "$INPUT_AGGREGATE" "$AUTHORITY" \
      "$final_exit" "$STAGE" "$RUNNER_STARTED" "$RUNNER_FINISHED" "$runner_receipt_accepted" \
      "$workspace_residual" "$child_residual" "$STARTED_AT" <<'PY'
import datetime, json, os, sys
(directory, run_id, sha, aggregate, authority, exit_code, stage, started,
 finished, accepted, workspace, children, started_at) = sys.argv[1:]
receipt = {
    "schemaVersion": 1, "receiptType": "P4_4_WORKFLOW_FINAL", "proofRunId": run_id,
    "repositorySha": sha, "repositoryBranch": "v2/main", "inputManifestAggregate": aggregate,
    "authority": authority, "status": "COMPLETE" if int(exit_code) == 0 else "FAILED",
    "exitCode": int(exit_code), "stage": stage, "runnerStarted": started == "true",
    "runnerFinished": finished == "true", "runnerReceiptAccepted": accepted == "true",
    "workspaceResidual": int(workspace), "childProcessResidual": int(children),
    "startedAtUtc": started_at,
    "finishedAtUtc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
}
def write_new(name, value):
    destination = os.path.join(directory, name)
    if os.path.lexists(destination):
        raise RuntimeError("P4_4_TERMINAL_RECEIPT_ALREADY_EXISTS")
    temporary = destination + ".incoming"
    fd = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, destination)
if started != "true":
    write_new("bootstrap-failure.json", receipt)
write_new("workflow-final.json", receipt)
PY
    if [[ "$?" != 0 ]]; then final_exit=76; fi
  else
    final_exit=77
  fi
  exit "$final_exit"
}
trap finish_workflow EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ "$WORKER_SESSION" != "$WORKER_PID" ]]; then
  echo P4_4_WORKER_NOT_DETACHED_SESSION >&2
  exit 2
fi
STAGE=EXTRACTING
if [[ -e "$PROOF_ROOT" || -L "$PROOF_ROOT" ]]; then
  echo P4_4_PROOF_ROOT_ALREADY_EXISTS >&2
  exit 2
fi
mkdir -m 700 -- "$PROOF_ROOT"
# Reject traversal, duplicate names, all link types and special archive members;
# create files ourselves with O_EXCL/O_NOFOLLOW rather than following tar links.
python3 - "$WORKSPACE" "$PROOF_ROOT" "$REPOSITORY_SHA" "$INPUT_AGGREGATE" <<'PY'
import hashlib, json, os, re, shutil, stat, sys, tarfile
workspace, root, sha, aggregate = sys.argv[1:]
with open(os.path.join(workspace, "p4-4-input-manifest.json"), encoding="utf-8-sig") as stream:
    manifest = json.load(stream)
assert manifest["schemaVersion"] == 2
assert set(manifest) == {"schemaVersion", "manifestType", "repositoryRoot", "repositorySha", "repositoryBranch", "authority", "files", "aggregateSha256"}
assert manifest["manifestType"] == "P4_4_PHYSICAL_INPUT" and manifest["repositoryRoot"] == "."
assert manifest["repositorySha"] == sha and manifest["repositoryBranch"] == "v2/main"
assert manifest["aggregateSha256"] == aggregate
assert manifest["authority"] in ("DEVELOPMENT_CANDIDATE", "COMMITTED")
assert type(manifest["files"]) is list and manifest["files"]
payload = {key: manifest[key] for key in ("schemaVersion", "manifestType", "repositoryRoot", "repositorySha", "repositoryBranch", "authority", "files")}
assert hashlib.sha256(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest() == aggregate
expected = {}
for entry in manifest["files"]:
    assert set(entry) == {"path", "sha256", "tracked"} and type(entry["tracked"]) is bool
    name = entry["path"]
    assert type(name) is str and name and not name.startswith("/") and "\\" not in name and ":" not in name
    assert not any(part in ("", ".", "..") for part in name.split("/"))
    assert not any(ord(character) < 32 or ord(character) == 127 for character in name)
    assert type(entry["sha256"]) is str and re.fullmatch(r"[0-9a-f]{64}", entry["sha256"])
    assert name not in expected
    expected[name] = entry["sha256"]
allowed = set(expected)
allowed.add("p4-4-input-manifest.json")
bootstrap_entry = next(entry for entry in manifest["files"] if entry["path"] == "tests/integration/bootstrap-p4-4-homelab-host.sh")
with open(os.path.join(workspace, "bootstrap-p4-4-homelab-host.sh"), "rb") as stream:
    assert hashlib.sha256(stream.read()).hexdigest() == bootstrap_entry["sha256"]
seen = set()
written = set()
with tarfile.open(os.path.join(workspace, "proof.tar"), "r:") as archive:
    for member in archive:
        name = member.name
        if name in (".", "./") and member.isdir():
            continue
        if name.startswith("./"):
            name = name[2:]
        if member.isdir() and name.endswith("/"):
            name = name[:-1]
        parts = name.split("/")
        assert name and not name.startswith("/") and "\\" not in name and ":" not in name
        assert not any(part in ("", ".", "..") for part in parts)
        assert not any(ord(character) < 32 or ord(character) == 127 for character in name)
        assert name.lower() not in seen
        seen.add(name.lower())
        assert member.isdir() or member.isreg()
        destination = os.path.join(root, *parts)
        if member.isdir():
            os.makedirs(destination, mode=0o700, exist_ok=True)
            continue
        assert name in allowed
        os.makedirs(os.path.dirname(destination), mode=0o700, exist_ok=True)
        fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as output, archive.extractfile(member) as source:
            shutil.copyfileobj(source, output)
        if name != "p4-4-input-manifest.json":
            written.add(name)
assert written == set(expected)
# Verify all bytes independently before executing even the transported verifier.
for name, expected_hash in expected.items():
    filename = os.path.join(root, *name.split("/"))
    info = os.lstat(filename)
    assert stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
    digest = hashlib.sha256()
    with open(filename, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    assert digest.hexdigest() == expected_hash
PY
install -m 600 -- "$WORKSPACE/p4-4-input-manifest.json" "$PROOF_ROOT/p4-4-input-manifest.json"
cd -- "$PROOF_ROOT"
node tests/integration/p4-4-input-manifest.mjs --verify p4-4-input-manifest.json \
  --expected-sha "$REPOSITORY_SHA" --expected-aggregate "$INPUT_AGGREGATE"
AUTHORITY="$(node --input-type=module -e 'import fs from "node:fs"; console.log(JSON.parse(fs.readFileSync("p4-4-input-manifest.json","utf8")).authority)')"
STAGE=INSTALLING_DEPENDENCIES
mkdir -m 700 -- "$WORKSPACE/home" "$WORKSPACE/tmp" "$WORKSPACE/npm-cache"
: >"$WORKSPACE/npm-user.conf"
: >"$WORKSPACE/npm-global.conf"
node --version
env -i PATH="$SAFE_PATH" HOME="$WORKSPACE/home" TMPDIR="$WORKSPACE/tmp" \
  LANG=C.UTF-8 LC_ALL=C.UTF-8 NODE_ENV=test APP_ENV=test \
  NPM_CONFIG_USERCONFIG="$WORKSPACE/npm-user.conf" NPM_CONFIG_GLOBALCONFIG="$WORKSPACE/npm-global.conf" \
  NPM_CONFIG_CACHE="$WORKSPACE/npm-cache" \
  timeout --signal=TERM --kill-after=15s 20m \
  npm ci --ignore-scripts --include=dev --no-audit --no-fund

STAGE=RUNNING_PROOF
RUNNER_STARTED=true
set +e
env -i PATH="$SAFE_PATH" HOME="$WORKSPACE/home" TMPDIR="$WORKSPACE/tmp" \
  LANG=C.UTF-8 LC_ALL=C.UTF-8 NODE_ENV=test APP_ENV=test \
  timeout --signal=TERM --kill-after=30s 30m \
  bash --noprofile --norc "$PROOF_ROOT/tests/integration/p4-4-start-homelab-proof.sh" "$RUN_ID"
RUNNER_EXIT="$?"
set -e
RUNNER_FINISHED=true
STAGE=RUNNER_FINISHED
exit "$RUNNER_EXIT"
