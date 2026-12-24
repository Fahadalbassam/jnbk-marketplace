---
title: "Services Rollout and Rollback"
status: "MANAGED COMMERCE DELIVERY PLAN"
owner: "Program / Services / Operations"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-04"
---

# Services rollout and rollback — managed commerce

Rollout order for **managed initial Services** (fixed/package/custom offers).
T2B1/T2B2 remain closed. No user wallet or escrow.

## Phase 0 — Documentation (complete)

| Step | Status |
|---|---|
| D0 managed commerce owner policy | Complete (`15983931`) |
| D0.1 canonical conflict closure | In progress |

## Phase 1 — PR-REQUEST-GUARDS (next engineering lane)

- Origin/CSRF enforcement for browser API mutations.
- Payload bounds and content-type validation.
- Route-scoped rate limits.
- Shared patterns for account and future Service command routes.
- No provider calls; no Mongo production mutation.

## Phase 2 — Provider and release prerequisites

Parallel lanes per T2B3 prerequisite audit:

| Lane | Scope |
|---|---|
| PR-PROVIDER | Provider profile, capability evaluator, public projection |
| PR-RELEASES | Published taxonomy/Gig/brief releases |
| PR-PRICING | Versioned fee policy artifacts |
| PR-RETENTION | Provisional retention configuration operations |

## Phase 3 — T2B3 draft commands and private routes

- Gig draft create/edit/publish (automatic after validation).
- Provider-scoped private routes with request guards.
- Fail closed until retention/pricing/provider gates pass.

## Phase 4 — Managed checkout and payment

- Checkout session from package/custom-offer snapshots.
- NeoLeap/Al Rajhi payment attempt and backend reconciliation.
- Engagement activation on `captured` only.
- Pending liability and `feePolicyVersion` snapshot.
- Sandbox evidence before public claims.

## Phase 5 — Delivery, revision, acceptance, dispute

- Immutable provider delivery events.
- 72h client window, 24h reminder, auto-accept job.
- Dispute freeze on settlement.

## Phase 6 — Refunds and provider settlement

- Manual refund cases (preferred original rail).
- Manual settlement cases (Wednesday batch, SAR 100 minimum).
- Beneficiary IBAN controls.
- Admin recovery with audit — admins cannot invent capture.

## Phase 7 — Public DTOs, mobile parity, release gates

- Public Gig/provider projections from immutable publications.
- Mobile contract closure against shared backend truth.
- public claims register evidence promotion only with proof.

## Phase 8 — Separately phased (later)

Milestones, hourly, retainers, subscriptions, recurring charges, paid consultations — each requires phased spec, routes remain fail closed until enabled.

## Supplemental (non-primary)

External inquiry/brief flows may ship as **conversion inputs** only if they create managed checkout sessions and never mark paid without capture. See [inquiries, briefs, proposals](inquiries-briefs-proposals.md) (supplemental).

## Rollback

Rollback stops new checkout/publish/payment mutations independently, preserves engagement reads and financial cases, drains notifications safely, and keeps audit/history. Feature flags cannot bypass authorization or invent payment truth.

Triggers: BOLA/PII exposure, payment finalization bypass, misleading commerce copy, provider abuse, reconciliation failure, unauthorized settlement/refund execution, or phased routes activating without spec.

## Explicit non-goals in early phases

- Live NeoLeap/Al Rajhi production calls before sandbox proof.
- Automatic provider payout (manual settlement cases only).
- External payment schedule as primary funding path.
