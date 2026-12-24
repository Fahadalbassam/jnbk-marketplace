---
title: "Shop Order Fulfillment and Order Hub"
status: "ACTIVE PRODUCT CONTRACT"
owner: "Shop / Operations / Logistics"
last_reviewed: "2026-07-29"
---

# Order fulfillment and Order Hub

Managed physical Shop orders are authoritative JNBK commerce records. Fulfillment is per **seller-origin fulfillment group**, with shipment truth from **OTO** only for new orders.

## Order lifecycle

```text
pending_payment
-> paid (backend-confirmed only)
-> fulfillment_pending
-> partially_shipped | shipped
-> delivered
-> closed
```

Refund activity overlays `refund_pending` / `refunded` without rewriting shipment history. Cancellation rules are policy-gated and audited.

Payment, order, shipment, refund, and settlement machines remain separate. See [state machines](../../04-contracts/state-machines.md).

## Fulfillment group

Each seller-origin group tracks its own package data, OTO quote, provider order, shipment, AWB, and tracking.

| State | Meaning |
|---|---|
| `pending` | Awaiting seller package/origin data |
| `quote_ready` | OTO rates available |
| `quote_selected` | Buyer-selected option bound at checkout |
| `order_placed` | OTO provider order created |
| `label_ready` | AWB/label available to authorized actors |
| `handed_over` | Carrier possession |
| `in_transit` | Tracking updates from OTO/backend |
| `delivered` | Delivery confirmed through authoritative pipeline |
| `failed` / `cancelled` | Terminal failure paths with support recovery |

Seller actions are limited to owned groups. Buyers see actor-safe projections per order. Admins may recover stuck groups under purpose, step-up, and audit controls.

## Order Hub

Order Hub is the buyer and seller surface for managed Shop orders. It composes:

- order header (ID, created time, paid time, current order state);
- line items with listing snapshots;
- per-group shipping selection, AWB, carrier label, and tracking timeline;
- payment attempt summary (status from backend truth only);
- refund case linkage when open;
- notifications entry points;
- report/support actions where policy allows.

Reuse of the legacy Order Hub shell is permitted for presentation. Sections that implied external-deal participant reporting, peer payment, SmartShip live mutation, automatic refund, or escrow must not appear as active managed Shop truth.

## Seller fulfillment responsibilities

Before OTO order placement the seller must supply, per group:

- verified ship-from origin aligned to listing/seller policy;
- package weight and dimensions within OTO adapter limits;
- readiness to hand over within SLA after label issue.

Seller cannot mark an order `paid`, override buyer payment state, select a different post-checkout quote without an approved amendment flow, or create SmartShip shipments for new orders.

## Buyer experience after paid

After backend-confirmed `paid`:

1. Buyer receives order confirmation from authoritative order state, not return URL alone.
2. Fulfillment groups progress independently; partial shipment is valid.
3. Tracking events ingest from OTO callbacks/polling into shipment state.
4. Delivery confirmation follows OTO/backend rules; client-reported delivery is not authoritative.

## Notifications

Order, payment, shipment, delivery, refund-case, and settlement-case notifications derive from server state transitions and outbox delivery. Notification text must not overstate protection, refund speed, or settlement timing.

## Historical records

Pre-pivot peer orders and SmartShip-backed shipments may remain **`HISTORICAL_READ_ONLY`** for authorized participants and support. Their states must not be rewritten to match the managed Shop model. Historical mutations remain disabled.

Every fulfillment transition records actor/service, source, prior/new version, reason, request/idempotency ID, and safe snapshot.

See [managed cart/checkout/payment](cart-checkout-payment.md), [shipping (OTO)](shipping-smartship.md), [refunds and disputes](refunds-returns-disputes.md), and [roles and capabilities](roles-and-capabilities.md).
