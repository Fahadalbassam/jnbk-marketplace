---
title: "Release and Rollback Policy"
status: "SUPERSEDED - SEE docs/09-operations/release-policy.md"
owner: "Architecture / Operations"
applies_to: "shared"
canonical: false
last_reviewed: "2026-07-24"
---

# Release and rollback policy

> This earlier planning note is retained for history. The canonical G3
> contracts are the [release policy](../09-operations/release-policy.md) and
> [deployment runbook](../09-operations/deployment-runbook.md).

## Scope

Applies to v2 web/backend releases on the finalized VM/Docker/nginx/server.ts architecture.

## Release prerequisites

- Definition of Done satisfied for the release scope.
- Security adversarial tests passed for affected boundaries (JNBK-owned payments, legacy peer payment/shipping fail-closed gates, external-information widgets, uploads, admin, chat, and external workspaces as applicable).
- Migration dry-run/reconciliation completed when schema/data changes are included.
- Rollback steps documented and reviewed.

## Environments

- Local/dev — no production provider mutation unless explicitly authorized.
- Staging/VM test — sandbox providers and isolated data only.
- Production — requires approved G3/G4 preparation inputs plus separate implementation, security, recovery, and release evidence and explicit owner approval; this documentation program performs no deployment.

## Rollback triggers

- JNBK-owned payment truth divergence;
- a legacy peer checkout, payment, shipment, refund, or payout route becomes reachable;
- external peer information is presented as verified payment or delivery truth;
- auth/session wide failure;
- upload governance bypass;
- admin boundary breach;
- data corruption or reconciliation failure;
- provider webhook processing failure beyond retry/recovery thresholds.

## Rollback actions (planned)

1. Stop new traffic to affected release (nginx/runtime switch).
2. Revert application image/commit to last known good.
3. Disable feature flags or write paths introduced by the release.
4. Preserve audit logs and provider event ledger for investigation.
5. Communicate incident scope and user impact.
6. Post-incident review with security constitution updates if needed.

## Branch and documentation-gate note

`v2/main` is already the canonical protected/default branch. A release never changes that governance fact implicitly. Legacy refs remain preserved until an independently approved retirement plan.

The current G1–G2.5 documentation pass performs no deployment, VM access, provider calls, package installation, or application-source initialization. G3/G4 preparation documents are inputs only, not release authorization.
