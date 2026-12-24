---
title: "Services Acceptance and Adversarial Test Cases — Managed Commerce"
status: "REQUIRED ACCEPTANCE — NOT EXECUTED"
owner: "QA / Security / Services / Web / Mobile"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-04"
---

# Services acceptance tests — managed commerce

Target acceptance cases for **`MANAGED_JNBK_COMMERCE`** initial release. They do
not claim routes, providers, or runtime evidence exist until implemented and
proven.

Action source: [pages-actions-matrix.md](pages-actions-matrix.md) (`SV-MGT-ACT-*`).
Lifecycle: [managed-service-engagement-lifecycle.md](managed-service-engagement-lifecycle.md).

Historical external-engagement tests:
[test-cases-external-artifacts.md](test-cases-external-artifacts.md) (`canonical: false`).

## Mandatory per-action harness

Every `SV-MGT-ACT-*` tests:

1. authentication and principal resolution;
2. capability **and** ownership/participation;
3. parent engagement/checkout binding and IDOR;
4. eligible state, expected version, block/moderation/risk;
5. rate limits and limiter-outage fail-closed behavior;
6. strict schema, mass assignment, injection boundaries;
7. CSRF/origin (browser) and device-bound auth (mobile);
8. action-scoped idempotency, concurrency, provider fault recovery;
9. actor-safe DTO, audit, notification privacy;
10. English/Arabic, RTL/LTR, accessibility, web/mobile parity;
11. report/block/moderation/appeal and retention/hold treatment.

## Managed checkout and payment truth

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-001` | Client selects package and creates checkout session | Immutable publication/package/custom-offer snapshots; server-derived price in halalas |
| `SV-MGT-TC-002` | Payment attempt initiated | Attempt record only; redirect to provider UX |
| `SV-MGT-TC-003` | Browser/mobile return shows success | Engagement remains `pending_payment` until server reconciliation |
| `SV-MGT-TC-004` | Backend webhook/callback confirms capture | Idempotent transition to `captured`; engagement `active`; pending liability recorded |
| `SV-MGT-TC-005` | Forged browser return or client `paid=true` field | Rejected; no engagement activation or ledger write |
| `SV-MGT-TC-006` | Custom offer acceptance | Creates checkout session only — not paid until capture |
| `SV-MGT-TC-007` | Duplicate idempotency key with different body | Rejected and audited |
| `SV-MGT-TC-008` | Fee policy snapshot | `feePolicyVersion` immutable on engagement at checkout |

## Delivery, revision, acceptance, dispute

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-010` | Provider submits delivery event | Immutable record; 72h client deadline; reminder at 24h before auto-accept |
| `SV-MGT-TC-011` | Client requests allowed revision | Does not reset window unless policy specifies |
| `SV-MGT-TC-012` | Client accepts delivery | Transitions toward eligibility when holds clear |
| `SV-MGT-TC-013` | No client response in 72h | Auto-accept by server job; audited |
| `SV-MGT-TC-014` | Client opens dispute | Settlement frozen; evidence preserved |
| `SV-MGT-TC-015` | Provider edits delivery in place | Rejected — new immutable delivery event only |

## Refund, settlement, beneficiary, wallet prohibition

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-020` | Refund case opened | Durable case; preferred original payment rail |
| `SV-MGT-TC-021` | Refund IBAN collected | Only after `REFUND_DESTINATION_REQUIRED` with step-up |
| `SV-MGT-TC-022` | Settlement before eligibility | Denied |
| `SV-MGT-TC-023` | Provider beneficiary update | New version; verified beneficiary not overwritten in place |
| `SV-MGT-TC-024` | User wallet / stored balance routes | Absent or fail closed |
| `SV-MGT-TC-025` | Escrow / authorization-held-until-delivery | Absent — capture at checkout model only |
| `SV-MGT-TC-026` | Admin refund/settlement case | Governed approval + execution reference; admin cannot invent capture |

## Provider onboarding and publication

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-030` | Onboarding without phone verification | Blocked at completion |
| `SV-MGT-TC-031` | Gig publish after validation | Automatic; within standard/verified limits |
| `SV-MGT-TC-032` | Exceed active Gig limit | Rejected with clear error |
| `SV-MGT-TC-033` | Reactive moderation takedown | Preserves engagement snapshots for existing purchases |

## Authorization, privacy, mobile

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-040` | Cross-owner engagement/checkout IDOR | Denied non-enumerating |
| `SV-MGT-TC-041` | Privacy export/delete | Purpose-scoped; hold-aware |
| `SV-MGT-TC-042` | Mobile deep link replay after revoke | Re-authorizes; no stale paid state |
| `SV-MGT-TC-043` | External payment link on managed engagement UI | Not primary path; no authoritative paid state from link |

## Phased modes — fail closed

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-050` | Milestone/hourly/retainer/subscription/consultation charge | Routes absent or `FEATURE_UNAVAILABLE` until phased spec activates |

## Historical external-artifact isolation

| ID | Scenario | Required result |
|---|---|---|
| `SV-MGT-TC-060` | External schedule/link as sole funding for managed Gig | Blocked or clearly non-authoritative; managed checkout required |
| `SV-MGT-TC-061` | `participant_reported_complete` on managed engagement | Not primary terminal state — delivery accept/dispute machine governs |

## Evidence language

Use exact levels: `specified_not_implemented`, `code inspected`, `automated test passed`, `provider sandbox tested`, `production`. Documentation review alone is not runtime proof.
