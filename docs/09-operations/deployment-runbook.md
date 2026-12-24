---
title: "JNBK v2 Deployment Runbook"
status: "REL-A ARTIFACTS PRESENT — RUNTIME DEPLOY STILL GATED"
owner: "Operations / Engineering / Security"
applies_to: "web"
canonical: true
last_reviewed: "2026-09-12"
---

# JNBK v2 deployment runbook

## Safety boundary

This is an implementation plan. G3 does not initialize the application, build
an image, access the VM, change Cloudflare/nginx/Docker/DNS, connect to MongoDB,
activate a provider, deploy, stage, commit, or push.

## Preconditions

- release record and all [release gates](release-policy.md) approved;
- immutable image digest built from the approved commit/lockfile;
- target is explicitly production and database assertion resolves only to
  `JNBKmarketplace` / `jnbk_v2_prod` through a secret `mongodb+srv://` URI;
- backups/recovery and migration/index plan evidence are current;
- prior image/config and rollback procedure are available;
- configuration validates offline without printing secrets;
- all unapproved providers are disabled;
- maintenance/communications/on-call window is approved.

## Deployment topology

```text
Cloudflare edge
  -> VPS public ingress
    -> Docker-managed nginx
      -> Next.js custom server (`server.ts`)
        -> Next.js request handlers
        -> Socket.IO on the approved same-origin path
        -> MongoDB Atlas
        -> R2 / approved external adapters
```

Cloudflare and nginx preserve only trusted forwarding metadata. The application
derives client IP/origin from an explicit trusted-proxy policy, never arbitrary
forwarded headers. WebSocket upgrade is allowed only on the approved socket
path/origins.

## Prepared artifacts

Repository production contract (REL-A):

| Artifact | Path | Notes |
|---|---|---|
| Node contract | `package.json` `engines`, `.nvmrc` | Node 22 baseline |
| application image | `Dockerfile` | multi-stage, non-root, `npm run start` → `server.ts` |
| docker ignore | `.dockerignore` | excludes local env, tmp, agent evidence |
| compose deploy | `compose.yaml` | immutable `jnbk/app:${JNBK_RELEASE_SHA}`; `--no-build`; shared external network |
| compose build | `compose.build.yaml` | produces `jnbk/app:${JNBK_RELEASE_SHA}`; separate from promote |
| liveness | `GET /health/live` | process only |
| readiness | `GET /health/ready` | config, MongoDB, index manifest, Socket.IO attachment |

Host-side reconciliation remains required: fetch the approved SHA,
materialize a clean release worktree, populate
`/srv/jnbk/config/jnbk.production.env` (or `JNBK_APP_ENV_FILE` for controlled
tooling only) without Compose `$` mangling, create/attach shared Docker network
`JNBK_DOCKER_NETWORK` for both `jnbk-nginx` and `jnbk-app`, update G0 probes
to `/health/live` and `/health/ready`, build with `compose.build.yaml` or
`docker build`, then promote with `docker compose up -d --no-build`. The host must
not author these repository files.

| Artifact | Required property |
|---|---|
| application image | immutable digest, scanned, minimal/non-root runtime |
| nginx config | reviewed HTTP/security/proxy/WebSocket/timeouts/body limits |
| application config | schema-valid target values from secret store |
| schema/index/migration manifest | versioned, reviewed, idempotent, target-asserting |
| release record | gates, approvals, compatibility, provider states |
| rollback package | previous digest/config and compatible data contract |

## Planned sequence

1. Open the approved change/incident-free deployment record and announce start.
2. Re-verify commit, image digest, target environment/database, provider states,
   approvals, backup/recovery evidence, and rollback digest.
3. Run configuration validation with values sourced from the production secret
   store; capture only pass/fail and schema version.
4. If a data/index manifest exists, run its read-only plan/dry-run first.
   Execute only through the dedicated migration identity after explicit
   approval; application runtime credentials are not used.
5. Start the candidate container without routing customer traffic.
6. Verify process liveness, generic readiness, MongoDB target/pool, expected
   index-manifest compatibility, custom server, and Socket.IO attachment.
7. Route a bounded traffic share or replace one instance according to approved
   VM capacity/topology; retain the prior container/image.
8. Run privacy-safe smoke checks for public discovery, web auth/session,
   authorized API, Socket.IO ticket/connect/ack, and any approved provider.
9. Observe errors, latency, readiness, authorization denials, MongoDB, socket,
   upload/jobs, resources, and security alerts for the approved window.
10. Complete rollout or invoke rollback. Record timestamps, observations,
    versions, and approvals.

## Health/readiness checks

- `/health/live` proves process responsiveness only.
- `/health/ready` proves validated configuration and required internal
  dependencies without exposing hosts, database names, indexes, or secrets.
- A disabled optional provider is healthy-as-disabled and makes no network call.
- A required dependency or contract-version mismatch removes the instance from
  readiness.
- Socket.IO proof uses a short-lived authorized synthetic ticket and confirms
  connect/ack/disconnect without joining another user's room.

## Rollback triggers

Rollback immediately for wrong target/config, readiness instability, sustained
error/latency regression, auth/session/authorization anomaly, IDOR/privacy
signal, MongoDB write/index/migration invariant failure, Socket.IO privacy or
delivery failure, unsafe upload delivery, secret/PII signal, unexpected
provider call, or resource exhaustion beyond the approved threshold.

## Rollback sequence

1. stop traffic advance and mark release failed;
2. disable newly activated provider/feature gates where that is the safest
   bounded containment;
3. route to/restart the prior image with its compatible configuration;
4. verify liveness/readiness and critical auth/API/socket flows;
5. do not reverse an additive migration destructively; use the designed
   backward-compatible window;
6. preserve evidence and open an incident when security/data integrity may be
   involved;
7. record rollback outcome and block re-release until root cause/gates close.

## Data and provider prohibitions

- No manual production Mongo shell edit, database/collection drop, ad hoc index,
  user-management change, or application-startup migration.
- No DNS, Auth0, Resend, R2, Cloudflare, Cloudmersive, Authentica, Zoom, or
  NeoLeap change outside its owner-approved control-plane procedure.
- No full test identifier in commands, logs, screenshots, or release records.
- Historical peer payment/shipping/refund/payout providers remain unavailable.

## Completion

Deployment completes only after the observation window, final health/security
checks, release record update, evidence redaction, rollback artifact retention,
and on-call handoff. Runtime proof from an actual future deployment must be
clearly distinguished from this G3 plan.

