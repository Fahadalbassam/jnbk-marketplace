---
title: "Shop Commercial and Fee Policy"
status: "MANAGED COMMERCE — 2026-08-04"
owner: "Product / Finance / Legal"
applies_to: "shop"
canonical: true
last_reviewed: "2026-08-04"
---

# Shop commercial and fee policy

Managed physical Shop orders use JNBK checkout and NeoLeap/Al Rajhi payment. Buyers pay JNBK; seller proceeds are pending liability until eligibility and manual settlement.

Prior peer external-deal commercial boundary is **superseded** for managed Shop orders.

## Platform fee

See [unit economics and fee policy](../shared/unit-economics-fee-policy.md):

- 3–6% category bands;
- provisional 5% modeling default (not publicly finalized);
- shipping **excluded** from platform-fee base by default;
- buyer shipping as separate line item;
- every order snapshots `feePolicyVersion`.

## Settlement

Wednesday Asia/Riyadh batch; SAR 100 minimum; manual transfer. See [managed commerce settlement policy](../shared/managed-commerce-settlement-policy.md).

## Refunds

Manual refund cases; preferred original payment rail. See [managed commerce refund policy](../shared/managed-commerce-refund-policy.md).

## External deals (non-primary)

Structured private offers and non-binding auction proposals may still create external deal workspaces per `OD-003`/`OD-004` — they do not create managed checkout unless separately converted through managed listing flow. External deal commercial terms remain participant-authored.

## JNBK-owned monetization

Boosts, featured placement, advertising credits, and subscriptions remain `DEFERRED_PENDING_SPECIFICATION` (`OD-011`, `OD-012`).

NeoLeap / Al Rajhi processes managed Shop buyer payments and future JNBK-owned products after approval. Backend capture/inquiry is authoritative.

See Product Contract and [payments security contract](../../07-security/payments-webhooks-ledger.md).
