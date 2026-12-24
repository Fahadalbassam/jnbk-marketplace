---
title: "Authorization and Capabilities Contract"
status: "G3 CONTRACT - OWNER REVIEW"
owner: "Identity / Security / Product"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Authorization and capabilities

## Principle

Authorization is computed server-side from internal JNBK truth. Auth0 proves identity; it does not grant marketplace capabilities.

```text
principal
+ capability or role
+ ownership or participation
+ resource state
+ entitlement
+ risk and security gate
= allow or deny
```

Every applicable term is conjunctive. The exact helper interfaces, evaluation
order, role boundaries, first-slice route requirements, and rate classes are
canonical in the [authorization matrix](authorization-matrix.md).

## Capability sources

| Source | Examples |
|---|---|
| `capability_grants` | seller, provider, verified seller |
| `role_assignments` | admin, operator, support |
| `entitlement_grants` | subscription features, add-ons, trials |
| ownership/participation | listing/service owner, conversation participant, external deal/engagement participant, report subject/reporter |
| state machines | listing/service publication, proposal, external workspace, report/moderation, and future JNBK-owned billing states |
| security gates | step-up auth, suspension, fraud holds |

## Mandatory server checks

Every protected action requires explicit checks for:

- identity (valid session/device session → userId)
- capability or role where applicable
- resource ownership or participation
- resource state permissibility
- entitlement/feature rollout where applicable
- origin/CSRF for cookie-authenticated unsafe browser requests
- the named multi-dimensional rate-limit policy before side effects

UI visibility must not be treated as proof of authorization.

## Admin boundary

Admin actions require:

- server-side admin role verification independent of client route hiding;
- audit event recording for sensitive mutations;
- no direct unguarded database mutation as product behavior.

## Realtime/chat authorization

Socket.IO room join and message send require the same ownership/participation checks as HTTP APIs. Room membership is never inferred from client-provided IDs alone.

## Product-state security

Listings, services, proposals, external deals/engagements, reports, moderation cases, and participant-authored outcome records enforce server-side actor/state transitions and optimistic concurrency or atomic conditional updates. Participant-reported peer payment, delivery, or completion remains attributed and **not verified by JNBK**.

Legacy peer checkout, payment, shipment, refund, payout, and ledger actions are `HISTORICAL_NOT_ACTIVE`: routes must be absent or fail closed, and any retained records are read-only under explicit authorization. If a JNBK-owned monetization product is later approved, its billing transitions require idempotent provider reconciliation and never create peer transaction truth.

## Fail-closed defaults

- missing grant → deny
- ambiguous ownership → deny
- stale session → deny
- cross-tenant ID mismatch → deny and audit

## Approval gate

Owner/Security review of the G3 contract is required before implementing
protected APIs, admin tools, chat authorization, or reused dashboard/admin UI
wiring.
