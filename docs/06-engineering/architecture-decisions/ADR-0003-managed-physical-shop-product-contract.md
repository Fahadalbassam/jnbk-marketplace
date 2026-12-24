---
title: "ADR-0003 — Managed physical Shop product contract"
status: "Accepted"
owner: "Founder / Architecture / Product"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-29"
---

# ADR-0003 — Managed physical Shop product contract

## Status

Accepted — 2026-07-29. **Extended 2026-08-04** by [ADR-0005](ADR-0005-managed-commerce-owner-policy.md) for managed Services; Shop scope unchanged.

## Context

JNBK v2 previously documented Shop as `TRUST_DISCOVERY_EXTERNAL_DEALS` with managed peer cart, checkout, payment, shipping, refund, and payout classified as `HISTORICAL_NOT_ACTIVE`. The owner has now approved managed physical Shop commerce: buyer pays JNBK, JNBK manages the order, OTO fulfills shipments, and refunds and seller settlements are manual JNBK operations with durable cases and audit.

Services external-engagement-only scope from 2026-07-29 is **superseded 2026-08-04** for managed initial release per ADR-0005. Shop managed commerce consequences below remain valid.

## Owner decision

The owner approved the **2026-07-29 Managed Physical Shop Product Contract** on 2026-07-29. NeoLeap / Al Rajhi commercial alignment is recorded as `RESOLVED_OWNER_CONFIRMED_PROVIDER_AWARE_APPROVAL` in the owner decision register.

## Superseded decision

The trust-only Shop decision (`TRUST_DISCOVERY_EXTERNAL_DEALS` as the active Shop commercial model) is superseded for physical Shop commerce. Historical documents and run notes that recorded trust-only Shop truth remain as evidence with explicit supersession notices where needed.

## Managed-Shop consequences

1. Shop uses `MANAGED_JNBK_COMMERCE` with persistent cart, seller-grouped checkout, authoritative orders, payment attempts, OTO fulfillment, manual refund cases, and manual settlement cases.
2. Payment truth is backend-confirmed only; browser return and mobile deep link are `UX_ONLY`.
3. No client field may mark an order paid.
4. Order Hub, notifications, admin recovery, support, moderation, and immutable audit apply to managed Shop commerce.

## Services boundary

**Superseded 2026-08-04** for managed initial release by [ADR-0005](ADR-0005-managed-commerce-owner-policy.md). External engagement workspaces may remain for phased or external artifacts only.

## OTO-only logistics

OTO is the only active API boundary for new physical Shop shipments. OTO Rates and JNBK private carrier contracts normalize through OTO. Fastlo and possible RedBox services are consumed through OTO. SmartShip is `HISTORICAL_READ_ONLY`.

## SmartShip historical coexistence

Legacy SmartShip records may remain readable for historical orders. No feature flag may revive SmartShip for new orders. No new SmartShip address, quote, order, shipment, label, or tracking mutation.

## Payment, refund, and settlement truth

- NeoLeap / Al Rajhi: managed Shop buyer payment only in the approved model.
- Refunds: `MANUAL_JNBK_OPERATIONS` with durable cases, approval, execution reference, reconciliation, and audit.
- Seller settlement: `MANUAL_JNBK_OPERATIONS` with beneficiary-version snapshots, approval, execution reference, reconciliation, and audit.
- Do not call the model escrow.

## Mobile compatibility

Mobile consumes the same backend truth and calls no provider directly. Deep links for payment return are UX only.

## Security consequences

- Server-derived cart and seller grouping.
- Immutable address, package, and quote snapshots at checkout.
- OTO quote and selected-option binding.
- Refund and settlement step-up and dual control.
- Encrypted beneficiary storage with separate HMAC fingerprint key.
- Admin PII reveal is purpose-scoped and audited.
- Historical SmartShip containment.

## Alternatives rejected

| Alternative | Reason rejected |
|---|---|
| Continue trust-only Shop for physical commerce | Owner-approved managed model supersedes |
| Re-enable SmartShip for new orders | OTO-only boundary; SmartShip historical only |
| Client-finalized payment state | Violates authoritative backend truth |
| Automatic refund/settlement in W1 | Manual operations with cases required initially |
| Managed Services payment in W1 | Superseded 2026-08-04 — managed Services in ADR-0005 |

## Rollback and cutover implications

Documentation migration (D0) precedes implementation waves W1–W7. Rollback of this decision requires a new explicit owner decision and reconciliation across product, legal, security, data, web, mobile, and operations documentation. Implementation may proceed in waves without reviving trust-only Shop as active truth.

## Evidence limitations

This ADR records product and architecture direction only. It does not prove provider sandbox, staging, or production behavior. Public claims remain gated by public claims register.
