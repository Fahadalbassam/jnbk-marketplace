---
title: "Shop Managed Cart, Checkout, and Payment"
status: "ACTIVE PRODUCT CONTRACT"
owner: "Shop / Payments / Operations"
last_reviewed: "2026-07-29"
---

# Managed cart, checkout, and payment

Shop model **`MANAGED_JNBK_COMMERCE`** provides a persistent server-backed cart, seller-grouped checkout, NeoLeap / Al Rajhi buyer payment to JNBK, and backend-authoritative payment truth. Payment provider **`NEOLEAP_ALRAJHI`**. Browser return and mobile deep link classification **`UX_ONLY`**.

## Active flow

```text
browse listing
-> add to persistent cart (server-backed)
-> open checkout session
-> group line items by seller origin / fulfillment group
-> confirm buyer destination address (immutable revision snapshot)
-> capture package dimensions/weight per seller group
-> request and select OTO shipping quote per group (immutable quote snapshot)
-> compute checkout totals (items + selected shipping + policy fees/tax display)
-> create payment attempt
-> redirect/open provider UX (NeoLeap / Al Rajhi)
-> backend callback/webhook/inquiry/reconciliation confirms paid
-> commit checkout to authoritative order(s)
```

No client field, query parameter, browser return URL, or mobile deep link may transition a payment attempt to `captured` or an order to `paid`.

## Persistent cart

| Property | Rule |
|---|---|
| Ownership | One active cart per authenticated buyer (`userId`) |
| Persistence | Server-backed; survives session/device when authenticated |
| Line items | Listing snapshot reference, quantity, unit price at add time, seller origin |
| Mutations | Add, update quantity, remove; optimistic UI must reconcile to server truth |
| Seller grouping | Checkout derives fulfillment groups from seller origin; cart UI may preview groups |
| Inventory | Availability validated at checkout snapshot, not merely at cart add |
| Guest | Guest browse may use a local shortlist for discovery only; managed checkout requires authentication |
| TTL | Abandoned carts move to read-only `abandoned` per policy; no silent checkout |

Cart state machine: `active` → `checked_out` | `merged` | `abandoned`. See [state machines](../../04-contracts/state-machines.md).

## Seller-grouped checkout session

Checkout sessions are short-lived, versioned, and idempotent.

1. **Draft** — load cart, validate listing eligibility, compute seller groups.
2. **Address pending** — buyer selects or creates a destination; server stores an immutable address revision snapshot bound to the session.
3. **Quote pending** — per fulfillment group, seller package data and OTO rate request produce quote options; buyer selection is bound as an immutable quote snapshot.
4. **Payment pending** — totals frozen; payment attempt created against the frozen snapshot set.
5. **Completed** — backend-confirmed paid; order(s) created; cart marked `checked_out`.
6. **Expired / cancelled** — no order; snapshots discarded or archived per retention policy.

Concurrent checkout from multiple devices must fail closed on version conflict. Retries use idempotency keys on payment attempt creation and checkout commit.

## Payment attempt (NeoLeap / Al Rajhi)

| Rule | Detail |
|---|---|
| Payer | Buyer pays **JNBK**, not the seller directly |
| Truth source | Provider callback, webhook, inquiry, or reconciliation job only |
| Browser/deep link return | `UX_ONLY` — may poll or show “confirming payment” UI; cannot finalize |
| Mobile | Same backend contracts; mobile must not call payment provider APIs directly |
| Amount | Derived from immutable checkout snapshot; client-submitted totals are compared and rejected on mismatch |
| States | `created` → `redirected` → `pending` → `captured` \| `failed` \| `cancelled` \| `expired` |
| Reconciliation | Scheduled inquiry/reconciliation repairs drift; audit records every transition |

Every payment UI displays that completion is confirmed only after JNBK receives provider confirmation. Do not claim instant payment, escrow, or buyer protection beyond approved policy copy.

## Checkout snapshots (immutable)

At payment initiation, the server freezes:

- listing line snapshots (title, SKU/listing ID, quantity, unit price, seller);
- buyer destination address revision;
- per-group package dimensions/weight;
- selected OTO quote option per fulfillment group;
- fee/tax display lines per approved commercial policy;
- checkout session version and idempotency key.

Any material change after freeze requires a new checkout session or explicit rollback to an earlier pending state. Partial client updates cannot alter paid-bound snapshots.

## UX_ONLY return handling

Return URLs and mobile deep links (`jnbk://…` or approved universal links) may:

- route the user to an order-status or payment-progress screen;
- poll an authenticated backend status endpoint;
- show failure/retry guidance when the attempt is `failed` or `expired`.

They must not:

- accept provider status from query strings as authoritative;
- write `paid`, `captured`, or order fulfillment state locally;
- skip server reauthorization.

## Historical and out-of-scope

- Trust-only external peer checkout, participant payment links as Shop payment, and client-finalized paid state are superseded for physical Shop commerce.
- SmartShip is not a checkout shipping option for new orders.
- JNBK-owned boosts, placements, advertising credits, or subscriptions use a separate monetization namespace if later approved; they do not substitute for Shop order payment.

See [order fulfillment](order-fulfillment.md), [shipping (OTO)](shipping-smartship.md), [data/API contract](data-api-contract.md), [payment security contract](../../07-security/payments-webhooks-ledger.md), and [state machines](../../04-contracts/state-machines.md).
