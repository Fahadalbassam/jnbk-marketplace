---
title: "Services Commercial and Fee Policy"
status: "MANAGED COMMERCE — 2026-08-04"
owner: "Product / Finance"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-04"
---

# Services commercial and fee policy

Managed Service engagements use JNBK checkout and NeoLeap/Al Rajhi payment. Clients pay JNBK; provider proceeds are pending liability until eligibility and manual settlement.

Prior external peer-payment fee boundary is **superseded** for managed engagements.

## Platform fee

See [unit economics and fee policy](../shared/unit-economics-fee-policy.md):

- 3–6% category bands;
- provisional 5% modeling default (not publicly finalized);
- shipping N/A for Services;
- every engagement snapshots `feePolicyVersion`.

Provider proceeds shown before publish/acceptance where UI presents pricing.

## JNBK Verified Provider

SAR 20 verification fee — separate from transaction platform fee. Payment never guarantees approval.

## Refunds and chargebacks

Refund and chargeback adjustments use snapshotted fee policy. Manual refund cases only until runtime proof.

## Phased pricing modes

Milestones, hourly, retainers, subscriptions, recurring charges, and paid consultations require separate phased commercial policies before activation.

## Public claims

Do not claim external payment, off-platform checkout, escrow, or automatic provider payout for managed Gigs.

## Historical

External payment schedule and participant-authored payment references remain superseded for managed funding. See [external payment schedule](../shared/external-payment-schedule.md) supersession header.

## P5D provider-neutral implementation boundary

Custom offers freeze only an authored SAR subtotal using the existing exact
minor-unit money parser and a separately applicable pricing policy. Unpaid
checkout projects platform fees, tax and payable total as unavailable, with no
payment action. Production policy registration remains empty; synthetic TEST
bounds are not an active commercial policy. No fee/VAT/floor/shipping allocation
or revision deadline is chosen in this implementation. See
[managed offers](../../04-contracts/managed-service-offers.md).
