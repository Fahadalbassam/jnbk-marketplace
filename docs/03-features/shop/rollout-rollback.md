---
title: "Shop Rollout and Rollback"
status: "PROPOSED — MANAGED PHYSICAL SHOP"
owner: "Program / Shop / Operations / Trust and Safety / Finance"
last_reviewed: "2026-07-29"
---

# Shop rollout and rollback

Rollout follows documentation migration (D0) then implementation waves W1–W7 per [ADR-0003](../../06-engineering/architecture-decisions/ADR-0003-managed-physical-shop-product-contract.md). Shop model **`MANAGED_JNBK_COMMERCE`**.

## Rollout gates

1. product copy, public claims, and routes conform to `MANAGED_JNBK_COMMERCE` and public claims register;
2. persistent cart, seller-grouped checkout, payment attempts, orders, OTO fulfillment, refund cases, and settlement cases have approved contracts and state machines;
3. NeoLeap / Al Rajhi sandbox → staging → production evidence for payment capture and reconciliation before public payment claims;
4. OTO sandbox → staging → production evidence for quote, order, AWB, tracking, and delivery before public shipping claims;
5. browser return and mobile deep links implemented as `UX_ONLY` with negative tests proving they cannot mark paid;
6. SmartShip write paths absent or fail closed; historical SmartShip read banner present;
7. manual refund and settlement runbooks, dual-control approval, beneficiary verification, and finance reconciliation tested;
8. identity, session, cart/checkout ownership, seller group isolation, admin boundary, rate/risk, upload, and PII controls pass;
9. listing, cart, checkout, order, shipment, notification, DTO/API/version/idempotency, and retention contracts approved for the slice;
10. reused presentation dependencies, Arabic/English, RTL, accessibility, responsive, mobile, and empty/error/blocked states pass;
11. support/moderation/finance runbooks, monitoring, backup/restore, evidence access, incident, and rollback exercises pass;
12. internal synthetic testing → small allowlisted cohort → measured category/region expansion.

Feature flags are server-side and action-specific. Legacy `JNBK_MARKETPLACE_CHECKOUT_ENABLED` and `JNBK_INTEGRATED_SHIPPING_ENABLED` are not rollout phases for SmartShip revival; new Shop shipping is OTO-only. A flag never bypasses authorization or makes incompatible data safe.

JNBK-owned boosts, placements, advertising credits, or subscriptions require separate product, legal, finance, provider, webhook, entitlement, support, and rollback gates.

## Wave sequencing (summary)

| Wave | Focus |
|---|---|
| W1 | Cart, checkout session, snapshots, read APIs |
| W2 | Payment attempts, provider handoff, backend capture, reconciliation |
| W3 | Orders, Order Hub projections, notifications |
| W4 | OTO quotes, provider orders, shipments, tracking |
| W5 | Refund cases (manual operations) |
| W6 | Beneficiaries, settlement cases (manual operations) |
| W7 | Admin recovery, support tooling, production hardening |

Waves may overlap in engineering but public enablement follows gate order.

## Rollback

Disable new checkout, payment attempt creation, OTO order placement, refund/settlement execution, or sensitive admin actions independently while preserving safe reads, historical evidence, in-flight reconciliation, and support access. Drain accepted in-flight writes, preserve audit/outbox records, stop unsafe notifications, communicate status, and compensate forward. Schema changes remain additive/backward-compatible through the rollback window.

Rollback triggers include: unauthorized payment state transition; client-marked paid vulnerability; cart/checkout IDOR; OTO callback forgery or duplicate shipment; refund/settlement without approval; beneficiary PII breach; authorization/PII breach; phishing or abuse above threshold; misleading escrow/protection copy; prohibited-item moderation failure; unacceptable error/latency; retention/legal incident; or irrecoverable support/finance queue.

### Rollback must not

- reactivate SmartShip for new Shop orders;
- re-enable trust-only external peer checkout as active Shop truth without a new owner decision;
- delete payment, order, shipment, refund, or settlement audit history.

Rollback of the managed Shop decision itself requires a new explicit owner decision and reconciliation across product, legal, security, data, web, mobile, finance, and operations documentation.

See [managed cart/checkout/payment](cart-checkout-payment.md) and Product Contract.
