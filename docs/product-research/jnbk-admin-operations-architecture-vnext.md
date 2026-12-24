---
title: "JNBK Admin and Operations Architecture vNext Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Operations / Trust and Safety / Finance / Security / Architecture"
last_reviewed: "2026-08-02"
---

# JNBK admin and operations architecture vNext

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This is an inert operating-model proposal. It creates no staff permissions,
queue, provider action, database state, runtime route, or mobile surface.

## Current state

Current v2 has no admin application, admin API, moderation operation,
financial operation, shipping recovery, upload review, support case, appeal,
risk console, taxonomy publisher, reconciliation worker, or SLA queue. Names in
collection/index manifests are data-contract intent, not implementations or
executed migrations. `scripts/ops/reconcile-dev-auth-account-state.ts` is a
bounded development-auth operation, not a general admin foundation.

Legacy JNBKsa contains extensive admin, payment, refund, payout, shipping,
upload, support, user, report, and moderation routes. They are quarantined
evidence. Presentation tables and queue anatomy may be studied, but legacy
authorization, provider assumptions, ledgers, side effects, and support truth
must not be reused.

## Operations domains

| Domain | Core records | Required authority | Current recommendation |
|---|---|---|---|
| Listing/Gig moderation | report, content snapshot, policy/version, decision, appeal | Scoped moderator, assignment, reason, protected-target rule | `REBUILD` |
| User/provider controls | restriction case, evidence status, capability grant/revocation | Identity/trust staff; step-up for high impact | `REBUILD` |
| Disputes | case, participants, claims, evidence, timeline, decision | Assigned caseworker; conflict-of-interest control | `REBUILD` |
| Refunds | return/reference facts, calculation, approval, execution, reconciliation | Finance refund capabilities and dual control | `REBUILD` for managed Shop only |
| Seller settlements | eligible orders, beneficiary version, calculation, approval, transfer, reconciliation | Finance settlement capabilities and dual control | `REBUILD`; never call escrow |
| Payments | provider event, attempt, inquiry, exception, reconciliation | Payment operations; provider secrets server-only | `REBUILD` |
| Shipping | quote/order/shipment/webhook exception and recovery | Fulfillment operations through OTO only | `REBUILD`; SmartShip historical read-only |
| Uploads/scanning | quarantine, scan, derivative, moderation, retention, access | Upload safety/reviewer capabilities | `REBUILD` |
| Appeals | originating decision, eligible appellant, grounds, reviewer, outcome | Reviewer independent from original decision | `REBUILD` |
| Audit | immutable actor/action/resource/case/version/outcome | Read access purpose-scoped and itself audited | `REBUILD` |
| Risk flags | source signal, safe reason, confidence, case link, disposition | Risk analyst; no raw signal leakage | `REBUILD` |
| Feature flags | flag definition, target scope, approval, change history, rollback | Release operations; never bypass product gates | `REBUILD` |
| Fee configuration | immutable version, effective window, calculation tests | Commercial/finance approval | `DEFER` pending product specification |
| Taxonomy/release | proposal, validation evidence, review, immutable release, rollback | Separate author/reviewer/releaser | `REBUILD` |
| Reconciliation | expected versus provider truth, discrepancy, action, evidence | Finance/fulfillment specialist | `REBUILD` |
| SLA queues | assignment, priority, due time, pause reason, escalation | Queue-scoped staff and supervisor | `REBUILD` |

## Case and queue model

```text
signal/report/provider-exception
  -> intake
  -> triaged
  -> assigned
  -> investigating
  -> decision-proposed
  -> approved/decided
  -> execution-pending
  -> executed
  -> reconciled/closed

any reviewable decision -> appeal-open -> independently-reviewed -> upheld/changed
```

Not every case uses every state. Domain-specific submachines remain separate;
the shared case links them without pretending one status is payment, shipment,
refund, settlement, content, or account truth.

Every queue item includes stable case/resource IDs, domain, safe reason code,
severity/priority, assignment and conflict status, SLA timestamps, lifecycle
version, evidence-access class, related audit IDs, and actor-safe participant
projection. Manual notes are bounded, sanitized, retained, and never used as
the sole source of a financial or restriction decision.

## Staff authorization

Staff identity uses exact internal principals plus separately provisioned,
scoped, time-bounded grants. Consumer seller/provider capabilities cannot grant
staff access. Proposed families include:

- `admin.moderation.review` and `admin.moderation.decide`;
- `admin.user.restrict` and `admin.provider.evidence-review`;
- `admin.dispute.assign`, `admin.dispute.decide`, and `admin.appeal.review`;
- `admin.payment.investigate` and `admin.reconciliation.resolve`;
- `admin.refund.calculate`, `approve`, `execute`, and `reconcile`;
- `admin.settlement.calculate`, `approve`, `execute`, and `reconcile`;
- `admin.shipping.recover`;
- `admin.upload.review`;
- `admin.taxonomy.review`, `approve`, and `release`; and
- `admin.audit.read-purpose-scoped`.

High-impact actions require current step-up, case assignment or explicit
supervisor override, expected version, idempotency, structured reason, evidence
references, protected-target checks, and immutable audit/outbox. Initiator and
approver/executor are different people where dual control applies. Staff cannot
act on themselves, close their own appeal, reveal PII without purpose, or edit
provider-origin financial/shipment evidence.

## Money and shipping truth

Payment attempts, orders, shipments, return cases, refund cases, and settlement
cases are independent state machines. Only authenticated provider callback,
webhook, inquiry, or reconciliation creates managed Shop payment/shipment truth.
Browser/mobile returns are UX-only.

Refund and settlement operations initially require:

1. immutable eligible-order and calculation inputs;
2. beneficiary/version or payment-attempt snapshot where relevant;
3. policy/version and reason;
4. maker/checker approval;
5. execution reference entered or received through an approved operation;
6. provider/bank reconciliation;
7. exception queue and escalation; and
8. participant-minimal notification and immutable audit.

Admin UI cannot directly set `paid`, `delivered`, `refunded`, or `settled` as a
shortcut. Corrections are explicit compensating/reconciliation actions.

## Moderation, evidence, and appeals

Reports preserve the reported content/resource snapshot and participant-safe
context. Blocks, content removal, capability suspension, account restriction,
financial hold, and law-enforcement/legal hold are separate actions with
separate authorities and effects. A content decision must not silently alter an
order, external engagement, payment, shipment, review eligibility, or evidence
retention state.

Evidence access is purpose-scoped, time-limited, redacted by default, and
audited. Download and reveal are separate actions. Health, identity, banking,
precise location, private messages, and license documents receive stronger
classes. Appeals show actor-safe reasons, deadline/policy, submission evidence,
independent reviewer, and outcome without exposing detection systems or other
users' data.

## Taxonomy and release operations

Proposal files remain inert until a future controlled process:

```text
draft proposal -> schema validation -> taxonomy review -> compliance review
-> native-language review -> mobile feasibility -> owner approval
-> immutable candidate release -> test/staging evidence -> publish decision
```

Author, reviewer, and releaser are separated. Validation proves unique keys,
parents, acyclicity, labels, mappings, facets, source citations, and deterministic
serialization. Publication creates a new immutable release; it never edits an
in-use release. Rollback selects a prior approved release and preserves aliases
and historical listing/Gig references.

No admin flag may import or activate files under `data/taxonomy/proposals/`.

## Notifications, audit, analytics, and SLAs

- Outbox-backed notifications are deduplicated, preference-aware, localized,
  and recipient-minimal. Lock-screen/email/SMS copy omits money details, report
  content, PII, hidden reserves, credentials, and internal risk reasons.
- Audit events record actor/service, source, action, resource/case, previous and
  current version/status, request/idempotency/correlation IDs, reason code,
  policy/release version, approval/execution links, and outcome.
- Operations analytics use minimized dimensions, documented metrics, bounded
  retention, and thresholds that prevent singling out users or staff.
- SLA clocks distinguish customer wait, staff work, provider wait, legal hold,
  and scheduled retry. Pausing a clock requires a reason and audit. Escalation
  never grants broader action authority.

## Operational rollout gates

1. Dedicated staff identity/provisioning, capability evaluator, step-up, and
   protected-target policy.
2. Durable cases/queues, assignment, conflict controls, audit, and outbox.
3. Governed upload/evidence pipeline and retention/legal-hold policy.
4. Domain moderation, support, restriction, and appeal playbooks with EN/AR
   actor-safe reason copy.
5. Provider-specific payment/OTO evidence before finance or shipping actions.
6. Maker/checker refund and settlement rehearsals plus reconciliation and
   rollback drills.
7. Taxonomy author/reviewer/releaser separation and immutable release tooling.
8. Web/admin accessibility, RTL/LTR, incident response, and least-privilege
   verification.

The admin surface is not a substitute for missing backend authority. Nothing
in this document grants access or authorizes a launch.
