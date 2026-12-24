#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: bootstrap-p3-4e-homelab-host.sh <proofRunId> <repositorySha> <repositoryBranch>" >&2
  exit 2
fi

PROOF_RUN_ID="$1"
REPOSITORY_SHA="$2"
REPOSITORY_BRANCH="$3"
WORKSPACE="/tmp/jnbk-p34e-bundle-${PROOF_RUN_ID}"
PROOF_ROOT="${WORKSPACE}/proof"
R2_SECRETS_INCOMING="${WORKSPACE}/r2-secrets.env.incoming"
R2_SECRETS_FILE="${WORKSPACE}/r2-secrets.env"

if [[ ! "${PROOF_RUN_ID}" =~ ^[0-9a-f]{32}$ ]]; then
  echo "P34_E_INVALID_PROOF_RUN_ID" >&2
  exit 2
fi

if [[ "$(hostname)" != "proof-host" ]]; then
  echo "P34_E_HOMELAB_HOST_TARGET_NOT_ISOLATED" >&2
  exit 2
fi

echo "PREFLIGHT_WHOAMI=$(whoami)"
echo "PREFLIGHT_HOSTNAME=$(hostname)"
uname -a
pwd
if [[ -d /srv/jnbk/app/JNBKsa ]]; then
  (
    cd /srv/jnbk/app/JNBKsa
    echo "PREFLIGHT_VM_BRANCH=$(git branch --show-current)"
    echo "PREFLIGHT_VM_HEAD=$(git rev-parse HEAD)"
    echo "PREFLIGHT_VM_TRACKED_DIRTY=$(git status --short | wc -l | tr -d ' ')"
  )
fi
for container in jnbk-app jnbk-nginx; do
  sudo -n docker inspect "${container}" \
    --format "PREFLIGHT_CONTAINER_${container}={{.Id}}|{{.State.Status}}|{{.RestartCount}}|{{.State.StartedAt}}"
done
echo PREFLIGHT_STABLE_1
echo PREFLIGHT_STABLE_2
echo PREFLIGHT_STABLE_3

if [[ ! -f "${WORKSPACE}/proof.tar" ]]; then
  echo "P34_E_PROOF_CLI_MISSING" >&2
  exit 2
fi

if [[ ! -f "${R2_SECRETS_INCOMING}" ]]; then
  echo "P34_E_R2_CONFIG_INVALID_OR_MISSING" >&2
  exit 2
fi

mkdir -m 700 -- "${PROOF_ROOT}"
tar -xf "${WORKSPACE}/proof.tar" -C "${PROOF_ROOT}"

install -m 600 -- "${R2_SECRETS_INCOMING}" "${R2_SECRETS_FILE}"
rm -f -- "${R2_SECRETS_INCOMING}"
sed -i 's/\r$//' "${R2_SECRETS_FILE}"

cat > "${WORKSPACE}/run-proof.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
set -a
source "${R2_SECRETS_FILE}"
set +a
rm -f -- "${R2_SECRETS_FILE}"
export JNBK_REPOSITORY_SHA="${REPOSITORY_SHA}"
export JNBK_REPOSITORY_BRANCH="${REPOSITORY_BRANCH}"
cd "${PROOF_ROOT}"
PWSH_BIN="\$(command -v pwsh)"
if [[ -z "\${PWSH_BIN}" ]]; then
  echo "P34_E_HOMELAB_HOST_TARGET_NOT_ISOLATED" >&2
  exit 2
fi
exec "\${PWSH_BIN}" -NoProfile -ExecutionPolicy Bypass -File \
  tests/integration/run-service-media-p3-4-mongo.ps1 \
  -Target HomelabHost \
  -ProofRunId "${PROOF_RUN_ID}" \
  -SshOwnerConfirm owner-confirm-homelab-ssh \
  -DockerOwnerConfirm owner-confirm-docker-lifecycle \
  -MongoOwnerConfirm owner-confirm-disposable-mongo \
  -IndexOwnerConfirm owner-confirm-index-apply \
  -R2OwnerConfirm owner-confirm-live-r2-isolated-proof \
  -CleanupOwnerConfirm owner-confirm-proof-data-cleanup
EOF
chmod 700 "${WORKSPACE}/run-proof.sh"

cd "${PROOF_ROOT}"
if [[ -d node_modules ]]; then
  echo NPM_DEPENDENCIES_READY=YES
else
  npm ci --no-audit --no-fund
fi

nohup bash "${WORKSPACE}/run-proof.sh" > "${WORKSPACE}/run.log" 2>&1 &
echo "PROOF_DETACHED_PID=$!"
echo "PROOF_RUN_LOG=${WORKSPACE}/run.log"
