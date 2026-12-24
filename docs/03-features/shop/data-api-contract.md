---
title: "Shop Data and API Contract"
status: "G3 INPUT — MANAGED SHOP PROPOSED FAMILIES"
owner: "Shop / Data / API Architecture"
last_reviewed: "2026-07-29"
---

# Shop data and API contract

Shop model **`MANAGED_JNBK_COMMERCE`**. Final collection names, indexes, and transaction boundaries remain G3 decisions. All user references use internal `userId`. Implementation is not verified by this document alone.

## Candidate active data

| Collection / aggregate | Purpose and invariants |
|---|---|
| `shop_listings` | owner, version, lifecycle, taxonomy, price/currency, availability, moderation |
| `listing_media` | governed upload references; raw object storage is never public authority |
| `shop_saves` | unique user + listing watchlist relation |
| `shop_carts` | one active cart per buyer; line items with listing snapshot refs, quantity, seller origin |
| `cart_line_items` | belongs to cart; versioned updates; no checkout totals stored as authority |
| `checkout_sessions` | seller groups, state, TTL, idempotency key, link to committed order |
| `checkout_snapshots` | immutable address, package, quote, and line snapshots bound to session version |
| `payment_attempts` | provider refs, amount from snapshot, state machine; no client-finalized capture |
| `shop_orders` | authoritative post-paid commerce record; separate from payment and shipment |
| `order_line_items` | frozen listing/price/qty from checkout snapshot |
| `fulfillment_groups` | per seller origin; package data; OTO quote binding; group state machine |
| `oto_provider_orders` | external OTO reference, adapter state, link to fulfillment group |
| `shipments` | AWB, carrier display, tracking events, delivery state |
| `address_revisions` | immutable buyer/seller address versions referenced by checkout |
| `refund_cases` | calculation, approval, execution ref, reconciliation, audit trail |
| `settlement_cases` | eligible-order calculation, beneficiary version snapshot, approval, execution ref |
| `settlement_beneficiaries` | encrypted beneficiary data, HMAC fingerprint, verification state |
| `conversations` / `messages` | participant-bound messaging for inquiries; not payment truth |
| `reports` / `blocks` | reporter/target/reason/state and moderation evidence |
| `reviews` | policy-gated eligibility; never inferred from payment alone |
| `audit_events` / `outbox_events` | commands, provider callbacks, finance actions, notifications |

Payment, order, shipment, refund, and settlement aggregates must not share a single conflated status field.

## Proposed API families

Version under `/api/v2/shop/*` unless a shared namespace applies. Strict request schemas, actor-specific DTOs, stable error codes, cursor pagination, expected versions/ETags, and idempotency keys on all mutating commands.

### Cart

| Endpoint family | Methods | Notes |
|---|---|---|
| `/api/v2/shop/cart` | GET, PATCH | Buyer-scoped active cart |
| `/api/v2/shop/cart/items` | POST, PATCH, DELETE | Add/update/remove line items |
| `/api/v2/shop/cart/merge` | POST | Post-login merge from guest shortlist if supported |

### Checkout

| Endpoint family | Methods | Notes |
|---|---|---|
| `/api/v2/shop/checkout/sessions` | POST | Start from cart |
| `/api/v2/shop/checkout/sessions/{id}` | GET, PATCH | Address, package, quote steps |
| `/api/v2/shop/checkout/sessions/{id}/groups/{groupId}/quotes` | GET, POST | OTO rate request and selection |
| `/api/v2/shop/checkout/sessions/{id}/commit` | POST | Idempotent; creates payment attempt |

### Payment

| Endpoint family | Methods | Notes |
|---|---|---|
| `/api/v2/shop/payment-attempts` | POST | Server-only initiation |
| `/api/v2/shop/payment-attempts/{id}` | GET | Buyer status poll (UX support) |
| `/api/v2/shop/payment-attempts/callback` | POST | Provider webhook/callback (server) |
| `/api/v2/shop/payment-attempts/reconcile` | POST | Internal/job reconciliation |

Browser return and deep-link routes are not listed as mutation authorities.

### Orders and fulfillment

| Endpoint family | Methods | Notes |
|---|---|---|
| `/api/v2/shop/orders` | GET | Buyer/seller list |
| `/api/v2/shop/orders/{id}` | GET | Actor-safe Order Hub DTO |
| `/api/v2/shop/orders/{id}/groups/{groupId}` | GET, PATCH | Seller fulfillment updates |
| `/api/v2/shop/shipments/{id}/tracking` | GET | Tracking timeline |

### Shipping (OTO adapter — server only)

| Endpoint family | Methods | Notes |
|---|---|---|
| `/api/v2/shop/shipping/oto/quotes` | POST | Internal/checkout use |
| `/api/v2/shop/shipping/oto/orders` | POST | Post-paid placement |
| `/api/v2/shop/shipping/oto/webhooks` | POST | Ingest tracking/delivery |

### Finance operations

| Endpoint family | Methods | Notes |
|---|---|---|
| `/api/v2/shop/refund-cases` | POST, GET | Buyer request; finance list |
| `/api/v2/shop/refund-cases/{id}` | GET, PATCH | Workflow transitions |
| `/api/v2/shop/settlement/beneficiaries` | POST, GET, PATCH | Seller beneficiary versions |
| `/api/v2/shop/settlement-cases` | POST, GET, PATCH | Finance workflow |

### Discovery and listings (unchanged families)

`/api/v2/shop/listings`, `/api/v2/shop/search`, `/api/v2/shop/saves`, `/api/v2/conversations`, seller listing management, reports, and scoped admin routes remain under existing discovery patterns with managed-commerce DTO extensions where needed.

## Key DTOs

`ShopCartDTO`, `ShopCartLineDTO`, `CheckoutSessionDTO`, `CheckoutGroupDTO`, `CheckoutSnapshotDTO`, `PaymentAttemptDTO`, `ShopOrderDTO`, `OrderLineDTO`, `FulfillmentGroupDTO`, `ShipmentTrackingDTO`, `RefundCaseDTO`, `SettlementCaseDTO`, `SettlementBeneficiaryDTO` (masked), plus existing `ShopListingPublicDTO`, `ShopListingSellerDTO`, `ShopSearchResultDTO`, and scoped admin DTOs.

Order and payment DTOs expose provider-confirmed status only. There is no client-writable `paid` flag. Shipment DTOs expose OTO-sourced tracking, not participant claims.

## Error families

`AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `STATE_CONFLICT`, `VERSION_CONFLICT`, `RATE_LIMITED`, `VALIDATION_FAILED`, `CHECKOUT_EXPIRED`, `QUOTE_STALE`, `PAYMENT_PENDING`, `PAYMENT_FAILED`, `INVENTORY_UNAVAILABLE`, `SHIPPING_UNAVAILABLE`, `POLICY_NOT_APPROVED`, `FEATURE_DISABLED`, `IDEMPOTENCY_CONFLICT`, `BENEFICIARY_VERIFICATION_REQUIRED`.

## Historical and inactive

- SmartShip mutation APIs are not active for new orders.
- Trust-only external-deal payment routes must not share authorization shortcuts with managed checkout.
- Legacy peer `shop_checkouts`, pre-pivot `payment_attempts`, and SmartShip writes may remain immutable read-only for support.

JNBK-owned monetization, if later approved, uses a separate namespace and must not reference a Shop order as a peer external deal.

See [state machines](../../04-contracts/state-machines.md), [authorization matrix](../../07-security/authorization-ownership-matrix.md), and [managed cart/checkout/payment](cart-checkout-payment.md).
