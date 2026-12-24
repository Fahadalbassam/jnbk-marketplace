---
title: "Services Pages and Actions Matrix — Managed Commerce"
status: "OWNER-APPROVED — MANAGED INITIAL RELEASE"
owner: "Product / Services / Security / UX / API / Mobile"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-21"
---

# Services page and action matrix — managed commerce

Canonical action contract for the **managed initial Services release**: fixed
pricing, 1–3 packages with extras, and custom offers with JNBK checkout,
NeoLeap/Al Rajhi capture at checkout, delivery/revision/acceptance/dispute,
manual refund cases, and manual provider settlement.

Fixed-unit is schema-carried but not initial-enabled. It remains fail-closed
until a governed `unitKey` catalogue and explicit commercial enablement exist.

Historical external-engagement action families live in
[pages-actions-matrix-external-artifacts.md](pages-actions-matrix-external-artifacts.md)
(`canonical: false`).

Normative dependencies: [managed service engagement lifecycle](managed-service-engagement-lifecycle.md), product contract, [state machines](../../04-contracts/state-machines.md), [payments security](../../07-security/payments-webhooks-ledger.md), [fees policy](fees-commercial-policy.md), [settlement policy](../shared/managed-commerce-settlement-policy.md), [refund policy](../shared/managed-commerce-refund-policy.md), [beneficiary policy](../shared/beneficiary-iban-policy.md).

## Locked rules

1. Primary funding path is **managed checkout** — not external payment schedules or external payment links.
2. Package or custom-offer acceptance creates a **checkout session**; acceptance alone never marks `paid` or `captured`.
3. Only backend callback, webhook, inquiry, or reconciliation may finalize payment (`captured`).
4. Browser return and mobile deep link are **UX only**.
5. No user wallet, stored value, or escrow claim.
6. Provider proceeds are **pending liability** until eligibility and manual settlement.
7. Milestones, hourly, retainers, subscriptions, recurring charges, and paid consultations remain **separately phased** — routes fail closed until specified.
8. Milestone-like scope/checkpoint metadata is non-financial unless a separately
   approved managed milestone-payment phase defines it; it never implies escrow.

## Authorization profiles

Same conjunctive model as Shop managed commerce:

- `SV-AUTH-PUBLIC` — allowlisted public reads only.
- `SV-AUTH-OWNER` — provider or client owner binding.
- `SV-AUTH-PARTICIPANT` — current engagement participant.
- `SV-AUTH-MUT` — mutation with state/version, idempotency, audit.
- `SV-AUTH-ADMIN` — scoped admin with step-up where required.

## A. Public and discovery surfaces

| ID | Surface | Route (candidate) | Purpose |
|---|---|---|---|
| `SV-MGT-PUB-001` | Services browse | `/{locale}/services` | Discover published Gigs and providers |
| `SV-MGT-PUB-002` | Search/results | `/{locale}/services/search` | Validated filters, sort, pagination |
| `SV-MGT-PUB-003` | Gig detail | `/{locale}/services/posts/[id]` | Package/extras snapshot, provider, checkout CTA |
| `SV-MGT-PUB-004` | Provider profile | `/{locale}/providers/[providerId]` | Public profile, published Gigs, portfolio |
| `SV-MGT-PUB-005` | Trust and safety | `/{locale}/services/trust-safety` | Managed checkout, dispute, refund guidance |

## B. Provider surfaces

| ID | Surface | Route (candidate) | Purpose |
|---|---|---|---|
| `SV-MGT-PRO-001` | Provider onboarding | `/dashboard/services/provider/onboarding` | Mandatory phone verification, agreements, readiness |
| `SV-MGT-PRO-002` | Profile editor | `/dashboard/services/provider/profile` | Public/private fields, limits, preview |
| `SV-MGT-PRO-003` | Gig drafts | `/dashboard/services/provider/gigs?state=draft` | Create/edit private Gig drafts |
| `SV-MGT-PRO-004` | Manage Gigs | `/dashboard/services/provider/gigs` | Publish/pause/edit after server validation |
| `SV-MGT-PRO-005` | Custom offers | `/dashboard/services/provider/offers` | Create/send custom offers to clients |
| `SV-MGT-PRO-006` | Engagements | `/dashboard/services/provider/engagements` | Active managed engagements |
| `SV-MGT-PRO-007` | Settlement beneficiary | `/dashboard/settings/settlement-beneficiary` | IBAN registration (shared account surface) |
| `SV-MGT-PRO-008` | Settlement status | `/dashboard/services/provider/settlements` | Pending/eligible/settled liability projection |

## C. Client surfaces

| ID | Surface | Route (candidate) | Purpose |
|---|---|---|---|
| `SV-MGT-CLI-001` | Saved Gigs/providers | `/dashboard/services/saved` | Private saves — not cart until checkout |
| `SV-MGT-CLI-002` | Checkout | `/dashboard/services/checkout/[sessionId]` | Package/custom-offer immutable snapshots |
| `SV-MGT-CLI-003` | Payment return UX | `/dashboard/services/checkout/[sessionId]/return` | Pending UI only — no finalization |
| `SV-MGT-CLI-004` | Engagements | `/dashboard/services/engagements` | Managed engagement list |
| `SV-MGT-CLI-005` | Engagement detail | `/dashboard/services/engagements/[id]` | Delivery, revision, accept, dispute actions |
| `SV-MGT-CLI-006` | Refund cases | `/dashboard/services/refunds` | Client refund case status (read + initiate where policy allows) |
| `SV-MGT-CLI-007` | Privacy | `/settings/privacy/services` | Export/delete requests |

## D. Managed action contracts

### Discovery and Gig publication

| ID | Action | Actor | State / effect |
|---|---|---|---|
| `SV-MGT-ACT-001` | Browse/search Gigs | guest/user | Public published projection only |
| `SV-MGT-ACT-002` | View Gig detail | guest/user | Active publication snapshot; checkout CTA when eligible |
| `SV-MGT-ACT-003` | Save/unsave Gig or provider | authenticated user | Owner-bound; not checkout |
| `SV-MGT-ACT-004` | Complete provider onboarding | provider candidate | Phone verified + agreements + server readiness → automatic completion |
| `SV-MGT-ACT-005` | Create/edit Gig draft | provider owner | Within provider limits; governed media |
| `SV-MGT-ACT-006` | Publish/replace Gig | provider owner | Automatic after server validation; immutable publication revision |
| `SV-MGT-ACT-007` | Pause/unpause/archive Gig | provider owner | Stops new checkout; preserves engagement snapshots |

### Custom offers and checkout

| ID | Action | Actor | State / effect |
|---|---|---|---|
| `SV-MGT-ACT-010` | Create custom offer draft | provider owner | Private draft bound to client/context |
| `SV-MGT-ACT-011` | Send custom offer | provider owner | Immutable offer snapshot + expiry |
| `SV-MGT-ACT-012` | Accept custom offer | client owner | Creates checkout session — **not paid** |
| `SV-MGT-ACT-013` | Select package / extras | client | Builds checkout session from publication snapshot |
| `SV-MGT-ACT-014` | Create checkout session | client | Immutable snapshots; `draft` → `payment_pending` |
| `SV-MGT-ACT-015` | Initiate payment attempt | client | NeoLeap/Al Rajhi redirect; attempt record only |
| `SV-MGT-ACT-016` | Reconcile payment (server) | service principal | Backend confirmation → `captured`; activates engagement |
| `SV-MGT-ACT-017` | Cancel checkout session | client/system | Before capture only; idempotent |

### Engagement delivery and client response

| ID | Action | Actor | State / effect |
|---|---|---|---|
| `SV-MGT-ACT-020` | Submit delivery event | provider owner | Immutable delivery record; starts 72h client window |
| `SV-MGT-ACT-021` | Request revision | client participant | Allowed revision per package/offer snapshot |
| `SV-MGT-ACT-022` | Respond to revision | provider owner | New delivery event version when applicable |
| `SV-MGT-ACT-023` | Accept delivery | client participant | Explicit acceptance → eligibility path |
| `SV-MGT-ACT-024` | Auto-accept delivery | service principal | No client response after 72h; reminder at 24h before |
| `SV-MGT-ACT-025` | Open dispute | client participant | Freezes settlement; preserves evidence |
| `SV-MGT-ACT-026` | Respond to dispute | provider/admin | Communication/evidence only — no payment truth invention |

### Refund, settlement, beneficiary

| ID | Action | Actor | State / effect |
|---|---|---|---|
| `SV-MGT-ACT-030` | Register/update settlement beneficiary | provider owner | Versioned IBAN; step-up; no in-place overwrite |
| `SV-MGT-ACT-031` | View settlement status | provider owner | Pending/eligible/settlement_pending/settled projection |
| `SV-MGT-ACT-032` | Open refund case | client/admin | Durable case; preferred original payment rail |
| `SV-MGT-ACT-033` | Provide refund destination | client | Only after `REFUND_DESTINATION_REQUIRED` |
| `SV-MGT-ACT-034` | Execute refund case (admin) | finance admin | Manual execution reference; no invented provider state |
| `SV-MGT-ACT-035` | Execute settlement case (admin) | finance admin | After eligibility + approval; manual transfer reference |

### Safety, admin, privacy

| ID | Action | Actor | State / effect |
|---|---|---|---|
| `SV-MGT-ACT-040` | Report/block | participant | Reactive enforcement; no financial remedy promise in copy |
| `SV-MGT-ACT-041` | Moderate Gig/provider | moderator | Takedown/restrict/restore with audit |
| `SV-MGT-ACT-042` | Admin engagement recovery | scoped admin | Read masked state; governed refund/settlement case ops |
| `SV-MGT-ACT-043` | JNBK Verified Provider review | admin | Evidence review → approval → payment → badge |
| `SV-MGT-ACT-044` | Privacy export/delete | subject / privacy admin | Purpose-scoped; retention/hold aware |
| `SV-MGT-ACT-045` | Submit review | eligible participant | Interaction basis — not payment-verified |

## E. Phased — fail closed until specified

| ID | Action | Status |
|---|---|---|
| `SV-MGT-ACT-050` | Milestone funding/release | `PHASED` |
| `SV-MGT-ACT-051` | Hourly billing capture | `PHASED` |
| `SV-MGT-ACT-052` | Retainer/recurring charge | `PHASED` |
| `SV-MGT-ACT-053` | Paid consultation booking charge | `PHASED` |

## F. Prohibited as managed truth

External payment schedules, external payment links, `participant_reported_complete`
as primary completion, user-arranged payment copy, and browser-return payment
finalization are **not** authoritative for managed engagements.

## G. Cross-cutting requirements

Every `SV-MGT-ACT-*` mutation requires: authentication, capability, ownership/participation, eligible state, expected version, action-scoped idempotency, CSRF/origin (browser), rate limits, immutable audit, actor-safe DTO, and web/mobile parity.

Release gates: PR-REQUEST-GUARDS, provider foundation, retention/pricing/release artifacts, T2B3+, managed checkout implementation, provider sandbox evidence. See [rollout and rollback](rollout-rollback.md).

## H. P5D implemented custom-offer surface

SV-MGT-ACT-010/011/012 are implemented in the actual localized Inbox: private
provider draft/edit, final send confirmation, immutable offer cards/details,
withdrawal, decline, revised drafts and exact acceptance. The client handoff is
`/{locale}/dashboard/services/checkout/:sessionId`, an unpaid summary with
terminal cancellation (bounded SV-MGT-ACT-017). Accepted does not mean paid or
work started. SV-MGT-ACT-013/015/016 and general fixed/package checkout remain
separate. This custom-offer boundary does not enter payment_pending. See
[managed offers](../../04-contracts/managed-service-offers.md) for exact routes,
states, server capabilities and fail-closed production policy gates.
