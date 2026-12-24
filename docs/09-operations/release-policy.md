---
title: "JNBK v2 Release Policy"
status: "G5.1 LOCAL VALIDATION ONLY"
owner: "Operations / Engineering / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# JNBK v2 release policy

## Release unit

The release unit is one immutable commit, npm lockfile, Docker image digest,
configuration-schema version, API/DTO/event versions, MongoDB schema/index/
migration manifests, and documentation set for the single non-monorepo Next.js
application. Mobile is released from the separate JNBKmobile repository against
declared compatible backend contract versions.

No release is authorized by this G3 documentation pass.

## Local-only validation (owner decision)

GitHub-hosted CI was removed by owner decision in G5.1. Release gates below
still apply, but evidence must be collected locally until the owner explicitly
authorizes restoration of GitHub Actions or another CI control plane. No
deployment workflow may be added without separate owner approval.

## Environments and promotion

Build once, promote the same image digest. Development/test/production differ
only through validated configuration and provider activation, not rebuilt code
or alternate schema contracts. Production uses:

```text
Cloudflare
-> VPS
-> Docker
-> nginx
-> Next.js custom server/server.ts
-> Socket.IO
-> MongoDB Atlas
-> R2/external providers when separately enabled
```

Production database is `jnbk_v2_prod` on `JNBKmarketplace`; URIs are
`mongodb+srv://`. Runtime, migration/index, and environment users are separate
and least-privilege.

## Required gates

| Gate | Required evidence |
|---|---|
| repository | approved branch/commit; clean intentional diff; no secret/test identifier |
| dependencies | pinned lockfile; license/policy review; audit disposition |
| static/build | lint, typecheck, unit, integration, production build |
| documentation | Markdown/front matter/local links; contract/version/change notes |
| security | secret scan; auth, IDOR, admin, chat, rate, origin, upload negative tests |
| compatibility | DTO/error/event fixtures; supported mobile version matrix |
| experience | Arabic RTL, English LTR, accessibility and critical browser flows |
| data | target assertion; schema/index/migration dry-run/plan; backup/recovery evidence |
| image | reproducible Docker build, scan, non-root/minimal runtime policy, digest |
| runtime | nginx/custom-server/Socket.IO health and readiness |
| providers | disabled by default; sandbox proof and explicit activation approval |
| rollback | prior image/config available; backward-compatible data/contract window; rehearsal |
| approvals | Engineering, Quality, Security, Operations; Product/Mobile/Privacy/Legal when affected |

Unresolved critical/high exploitable security findings, failing negative tests,
unknown data target, unreviewed migration/index, missing rollback, secret leak,
or active historical peer-commerce provider is a stop condition.

## Change classes

- **standard:** backward-compatible application/document change through all
  gates;
- **contract:** API/DTO/event/config/data behavior change requiring coordinated
  Web/Mobile and migration compatibility review;
- **provider activation:** configuration plus sandbox/operations/security/owner
  approval; never bundled silently with unrelated code;
- **emergency:** smallest reversible containment/remediation, incident record,
  explicit approver, minimum safe tests, immediate follow-up review.

An emergency label does not authorize destructive data repair, secret exposure,
or bypass of identity/authorization controls.

## Database/index/migration policy

The application never mutates schema/indexes at startup. An approved release job
uses a dedicated identity, exact target assertion, plan/dry-run, idempotent
manifest, bounded batches, resumable checkpoints, observable progress, and stop
conditions. Additive/backward-compatible changes precede code reliance;
destructive cleanup is a later separately approved release after the
compatibility window and backup/restore proof.

## Contract compatibility

- `/api/v1` remains backward compatible for supported clients.
- Additive optional fields/events require fixtures and tolerant-reader proof.
- Required/renamed/removed/semantic changes require a new version and mobile
  rollout plan.
- Socket event names include version; unknown events fail safely.
- Database documents carry schema version where migration requires it; services
  support the declared rolling window.

## Deployment and rollback

Deploy one bounded change, observe readiness/metrics/security signals, then
advance. Roll back when health, latency, error, authz, data, socket, upload, or
provider invariants fail. Rollback restores the prior image and compatible
configuration; it never replays destructive migrations or discards committed
audit/domain data.

If an additive migration cannot be rolled back, the prior application must
remain compatible. Otherwise the release is not deployable.

## Release record

Record:

```text
releaseId, commit, imageDigest, createdAt, approvers,
configSchemaVersion, schema/index/migration manifests,
API/DTO/error/event versions, mobile compatibility window,
test/security/dependency/secret results,
provider activation states, database target assertion,
deployment observations, rollback version and outcome,
known risks/owner decisions
```

No secret, full test identity, raw PII, provider payload, or connection string
enters the record.

## Historical boundary

Peer checkout, payment, shipping, refund, payout, SmartShip/OTO/SMSA/AfterShip,
and legacy gateway configuration remain `HISTORICAL_NOT_ACTIVE`. JNBK-owned
NeoLeap monetization is separate deferred scope. A release that exposes or
calls either without its own approved contract is rejected.

