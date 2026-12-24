---
title: "Shop OTO Shipping and Historical SmartShip"
status: "ACTIVE MANAGED-SHIPPING BOUNDARY"
owner: "Shop / Logistics / Operations"
last_reviewed: "2026-07-29"
---

# OTO shipping and historical SmartShip

Physical Shop shipping classification: **`OTO_ONLY`** for all new managed orders. SmartShip classification: **`HISTORICAL_READ_ONLY`**.

## OTO as the active boundary

OTO is the only active API integration for new physical Shop shipments. JNBK does not call Fastlo, RedBox, or carrier APIs directly for new Shop fulfillment; those capabilities normalize through OTO when available.

### OTO responsibilities (new orders)

| Capability | Product truth |
|---|---|
| Rate quote | Checkout and amendment flows; options bound as immutable quote snapshots |
| Provider order | Created per fulfillment group after paid |
| Shipment / AWB | Authoritative label and tracking reference |
| Tracking | Callback/poll ingestion into shipment state machine |
| Delivery | Backend-confirmed delivery event |
| Cancellation / exception | Policy-gated; audited; actor-safe buyer/seller projection |

OTO Rates and JNBK private carrier contracts normalize through the OTO adapter. Public claims for Fastlo, RedBox, locker/PUDO/branch, or guaranteed delivery remain gated until runtime proof through OTO.

### Checkout quote binding

During checkout, each seller-origin group:

1. collects package weight/dimensions and ship-from origin;
2. requests OTO rates for the buyer destination snapshot;
3. presents actor-safe quote options (carrier/service, price, ETA display per policy);
4. stores the buyer selection as an immutable quote snapshot before payment.

Post-payment quote changes require an approved amendment or support workflow; clients cannot silently swap carriers after `paid`.

### Fulfillment after paid

```text
paid order
-> fulfillment group pending
-> OTO provider order created
-> label_ready / AWB issued
-> handed_over -> in_transit -> delivered
```

Shipment and OTO provider-order states are distinct machines. See [state machines](../../04-contracts/state-machines.md).

## Operational controls

- Authenticated OTO callbacks/webhooks with signature verification, deduplication, and ordered transitions.
- Timeouts, bounded retry, and circuit breakers on outbound OTO calls.
- Stable external references stored for support reconciliation.
- PII minimization in logs; secret redaction and rotation.
- No client or browser path may create shipments or labels.

## SmartShip — historical read only

SmartShip is **`HISTORICAL_READ_ONLY`**. For new managed Shop orders:

- no SmartShip address, quote, order, shipment, label, or tracking mutation;
- no feature flag may revive SmartShip for new checkout or fulfillment;
- legacy SmartShip routes must be absent, hidden, or fail closed for new writes.

Legacy SmartShip records may remain readable for:

- historical orders fulfilled before the managed Shop cutover;
- authorized participant and support views under retention policy;
- migration and reconciliation evidence.

Historical reads show a persistent banner that SmartShip is not active for new Shop commerce. Support operators use read-only tooling; provider-security patterns (TLS, callback auth, deduplication) inform OTO hardening but do not authorize new SmartShip mutations.

## User-facing copy discipline

Active managed orders display JNBK-facilitated shipping through OTO with tracking from authoritative backend state. Do not label OTO-backed shipment as “user-arranged” or “not verified by JNBK” once the order is a managed Shop order.

Pre-contract external-deal delivery artifacts, if retained for historical evidence, remain participant-reported and not verified.

## Safety and abuse

Shipping widgets and tracking views require exact order participation or scoped admin access. Rate limits apply to quote refresh and tracking poll endpoints. Report/block flows remain available from Order Hub where policy permits.

See [order fulfillment](order-fulfillment.md), [security specification](security-abuse-privacy.md), and [Shop test cases](test-cases.md).
