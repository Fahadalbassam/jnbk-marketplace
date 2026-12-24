---
title: "ADR-0005 — Managed Commerce Owner Policy (Shop + Services)"
status: "OWNER-APPROVED — 2026-08-04"
owner: "Founder / Product / Legal / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-21"
---

# ADR-0005 — Managed commerce owner policy

## Status

**Accepted** — 2026-08-04. Supersedes trust/discovery-only Services payment truth and extends the 2026-07-29 managed physical Shop contract to a unified managed-commerce owner policy.

## Context

Owner decisions recorded 2026-08-04 finalize JNBK-managed checkout and payment
for both physical Shop and initial Services engagements (fixed pricing, 1–3
packages with extras, and custom offers). Milestones, hourly, retainers,
subscriptions, recurring charges, and paid consultations remain separately
phased but use JNBK payment truth when enabled.

Fixed-unit policy/schema support is not initial-release enablement. Fixed-unit
remains fail-closed until a governed `unitKey` catalogue and explicit commercial
enablement exist. Milestone-like scope metadata does not imply escrow or a
milestone-payment mode.

Prior `TRUST_DISCOVERY_EXTERNAL_ENGAGEMENTS` Services payment statements are superseded for the managed initial release. T2B1 and T2B2 Service Gig persistence architecture remains closed implementation truth.

## Decision

### Unified managed-commerce boundary

| Domain | Classification | Payment | Fulfillment / delivery | Settlement |
|---|---|---|---|---|
| Physical Shop | `MANAGED_JNBK_COMMERCE` | NeoLeap/Al Rajhi capture at checkout | OTO only for new shipments | Manual seller settlement; Wednesday Asia/Riyadh batch; SAR 100 minimum |
| Services (initial) | `MANAGED_JNBK_COMMERCE` | NeoLeap/Al Rajhi capture at checkout | Provider delivery event; 72h client accept/revision/dispute window | Manual provider settlement after eligibility |
| SmartShip | `HISTORICAL_READ_ONLY` | — | — | — |
| User wallet / stored value | `PROHIBITED` | — | — | — |
| Gateway authorization held until delivery | `PROHIBITED` | Capture at checkout | Internal pending liability until eligibility | — |

### Held-proceeds model

Purchase is **captured at checkout**. Seller/provider proceeds are an internal **pending liability** until eligibility rules and manual transfer. Do not describe this as escrow without separate approval.

### Provider onboarding and publication

- Authentica phone verification is **mandatory** during provider onboarding.
- Onboarding completes automatically after required profile fields, phone verification, agreement acceptance, valid category/skills, and server readiness. No ordinary manual onboarding approval.
- Gig creation, publication, and edits are **automatic after server validation**. JNBK retains reactive enforcement only.
- Standard limits: 2 active Gigs, 1 private draft, 1 portfolio item, bounded profile sections (see provider onboarding spec).
- JNBK Verified Provider (SAR 20): application → admin evidence review → approval → payment → badge activation. Payment never guarantees approval.

### Taxonomy

Professionally curate current + vNext taxonomy. Release and launch availability are separate. States: `ENABLED`, `ENABLED_SELF_DECLARED`, `COMING_SOON`, `DISABLED`, `PROHIBITED`.

### Unit economics

- Currency: SAR only; authoritative money: integer halalas.
- Platform fee engine: 3–6% category bands; provisional modeling default 5% (not publicly finalized until unit economics approved).
- Conservative PG cost inputs for modeling; record lower commercial quotes as unresolved drift.
- Every order/engagement snapshots `feePolicyVersion`.

### Refunds and beneficiaries

- Preferred buyer/client refund: original NeoLeap/Al Rajhi transaction.
- Refund IBAN collected only after `REFUND_DESTINATION_REQUIRED`.
- Seller/provider settlement: Saudi IBAN normalization, encrypted versioned storage, step-up, cooling period, no in-place overwrite of verified beneficiary.

### Legal owner posture (not D0 blockers)

- Private business details, removed from this public copy.
- Tax details removed from this public copy.
- Track broad marketplace alignment, accounting treatment, statutory retention, and final public legal wording as production confirmations.

## Consequences

- All canonical product, feature, state-machine, payment, settlement, refund, retention, and public-claims documents must reconcile to this ADR.
- Stale Services external-payment and no-checkout documentation must be marked superseded.
- Implementation order: documentation migration (D0) → PR-REQUEST-GUARDS → provider foundation → taxonomy/pricing/retention artifacts → managed-commerce order/payment/ledger foundation.
- Final consumer legal prose is deferred to PR-TERMS-CONSUMER backlog.

## References

- Product contract
- Owner decision register
- [ADR-0003](ADR-0003-managed-physical-shop-product-contract.md)
- Owner handoff: `JNBK_Final_Managed_Commerce_Owner_Decisions_and_ENG_Handoff_2026-08-04.md`
