---
title: "JNBK Shop Feature Architecture vNext Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Product / Shop / Architecture / Trust and Safety / Operations"
last_reviewed: "2026-08-02"
---

# JNBK Shop feature architecture vNext

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This document is a research proposal. It changes no runtime behavior, canonical
taxonomy, provider integration, database, API, UI, or mobile contract.

## Decision boundary

The owner-approved Product Contract is
the authority:

- fixed-price physical Shop is `MANAGED_JNBK_COMMERCE`;
- buyer payment truth is backend-confirmed NeoLeap / Al Rajhi truth only;
- OTO is the only active boundary proposed for new physical shipments;
- refunds and seller settlements begin as governed manual operations;
- browser returns and mobile deep links are `UX_ONLY`;
- private offers and auctions remain separately approved external,
  non-binding proposal lanes under `OD-003` and `OD-004`;
- SmartShip remains `HISTORICAL_READ_ONLY`.

Marketplace research does not authorize accepted-offer checkout, winning-bid
checkout, bidder payment obligations, inventory reservation, buyer protection,
automatic refunds, automatic settlement, local pickup, or promoted listings.
Each requires its own owner, legal, security, operational, and runtime gate.

These are future release blockers, not blockers to closing this inert research
milestone. Managed Shop cannot launch until its API, persistence, inventory,
payment, OTO, case and Admin/Ops authorities are implemented and proven.
External offers and auctions cannot launch until their open owner, legal,
retention, communication, moderation and operations gates are closed. No flag,
fixture, proposal file or mobile client may bypass either boundary.

| Lane | Commercial truth | Acceptance/winner effect | Current disposition |
|---|---|---|---|
| Managed fixed price | JNBK backend-confirmed payment, inventory, order and OTO truth | Not applicable | Approved product target; runtime missing |
| External private offer | Participant-authored, non-binding terms; no JNBK money truth | Creates one external workspace reference only | Detailed proposal; public release blocked |
| External auction | Server-ordered proposal/bid signals; no binding bid or JNBK money truth | Seller choice creates one external workspace reference only | Detailed proposal; public release blocked |

## Current and historical evidence

| Capability | Current state and repository evidence | Legacy evidence | Security state | Reuse and recommendation |
|---|---|---|---|---|
| Browse and fixed-price listing presentation | `FIXTURE/DOCUMENTED`: `features/discovery-browse/shop-adapter.ts`, `app/[locale]/(public)/shop/page.tsx`, and `components/jnbk/marketplace/listing-card.tsx` | `JNBKsa:app/dashboard/shop/listings/new/page.tsx` and related listing UI | No current listing owner, inventory, price, or lifecycle authority | Keep bounded browse evidence; `REBUILD` listing aggregate and public projection |
| Cart and checkout | `FIXTURE`: `features/discovery-cart/cart-store.ts` is an in-memory discovery basket | `JNBKsa:app/api/checkout/prepare/route.ts`, `app/api/shop/cart/validate/route.ts`, and grouped quote routes | No server persistence, stock hold, price snapshot, order, or payment effect | Reuse presentation only; `REBUILD` seller-grouped cart and checkout |
| Offers | `DOCUMENTED/MISSING`: collection/index declarations and `docs/03-features/shop/private-offers-and-auctions.md`; no route or repository | `JNBKsa:app/api/me/shop/listings/[id]/offers/route.ts` and accepted-offer checkout | No current participant, expiry, CAS, or settlement authority | Keep external-lane contract; `REJECT` legacy checkout coupling |
| Auctions | `DOCUMENTED/MISSING`: bid collection/index declarations; no evaluator, route, or repository | `JNBKsa:app/api/auctions/[postId]/bid/route.ts` | No server clock, ordering, bidder masking, reserve, or risk authority | `DEFER`; if reaffirmed, `REBUILD` the non-binding lane |
| Inventory and variants | `MISSING`; candidate wizard has quantity/aspects but no sellable-unit repository | Legacy listing/wizard and cart assumptions | No SKU, reservation lease, oversell prevention, or immutable variant snapshot | `REBUILD` SKU/variant and inventory aggregates |
| Managed payment/order | `DOCUMENTED/MISSING`; approved target contract, no Shop runtime route | Legacy capture/order routes | No provider-authenticated callback, reconciliation, or order commit | `REBUILD`; never transfer legacy financial authority |
| Shipping | `DOCUMENTED/MISSING`; OTO-only target contract | SmartShip and provider routes in legacy refs | No current quote binding, shipment mutation, webhook, or reconciliation | `REBUILD` through OTO; `REJECT` SmartShip writes |
| Returns/refunds/settlement | `DOCUMENTED/MISSING`; account beneficiary setup is not payout execution | Legacy refund and payout admin routes | No durable finance cases, dual control, execution, or reconciliation | `REBUILD` manual cases; do not claim automation |
| Stores, saved items, reviews, messages, analytics | Browse/profile presentation or manifest names only | Legacy storefront, wishlist, chat, review, and analytics surfaces | No current participant authorization, eligibility, delivery, moderation, or privacy truth | Refine presentation; `REBUILD` each backend capability |

The current Shop taxonomy is candidate-only: 134 nodes, five roots, 28 groups,
and 101 leaves. The existing expansion file is owner-review-only. Neither is a
published runtime release. The current catalog has candidate brand/model data,
but brand, model, condition, compatibility, and fulfillment are not category
branches.

## Required reconciliation before implementation

Several pre-pivot Shop documents still speak about Shop as generally
external-only. They are historical for managed fixed-price commerce but remain
relevant to the external offer/auction lane. A future documentation migration
must label each statement as one of:

1. managed fixed-price Shop authority;
2. external non-binding offer/auction authority;
3. historical evidence;
4. presentation fixture; or
5. rejected legacy behavior.

The candidate wizard's `autoHighest` offer mode and SmartShip defaults cannot
become runtime authority. No feature flag may bridge those legacy assumptions
into v2.

## Managed fixed-price architecture

### Aggregate separation

| Aggregate | Owns | Must not own |
|---|---|---|
| Listing | owner, publication lifecycle, category release reference, content, sellable-unit references | payment, order, shipment, refund, settlement |
| Sellable unit | SKU, variant dimensions, condition, price reference, quantity policy, package facts | buyer identity or payment status |
| Inventory | available quantity, checkout holds, commits, releases, version | cart presentation or provider payment |
| Cart | buyer, seller-grouped lines, selected SKU/quantity, current validation results | stock reservation or paid truth |
| Checkout session | immutable listing/SKU/price/address/package/quote snapshots and expiry | provider-confirmed payment |
| Payment attempt | provider request identity, backend callback/inquiry/reconciliation state | shipment or seller payout |
| Order | committed purchased snapshot and participant projections | provider secrets or browser-return truth |
| Fulfillment group | seller origin, selected OTO option, package snapshot, shipment reference | payment finalization |
| Return case | reason, authorization, receipt/inspection evidence and outcome | direct provider refund execution |
| Refund case | calculation, approval, execution reference and reconciliation | return inspection truth |
| Settlement case | eligible-order calculation, beneficiary snapshot, approval, transfer reference and reconciliation | escrow claim |

### Fixed-price lifecycle

```text
listing draft -> published -> paused | sold-out | archived
cart line -> validated -> checkout snapshot
inventory available -> checkout-hold(lease) -> committed-on-capture | released
checkout open -> payment-pending -> paid-order-commit | expired | failed
payment initiated -> provider-pending -> confirmed | failed | reconciliation-required
order paid -> fulfillment-pending -> shipped -> delivered | exception
return requested -> authorized -> in-transit -> received -> inspected -> resolved
refund case opened -> approved -> executed -> reconciled | rejected
settlement case eligible -> approved -> transferred -> reconciled | held
```

Cart add never reserves stock. Checkout holds are bounded leases created by the
server after price, quantity, seller, category, address, and fulfillment
validation. Payment confirmation and inventory/order commit require one
idempotent transaction or recovery protocol. A browser or mobile return cannot
perform that commit.

This proposal chooses a post-payment `Order`: before provider confirmation,
truth lives in `CheckoutSession`, `PaymentAttempt`, and the bounded inventory
hold. `pending_payment` is therefore a checkout/payment state, not an Order
state. Existing canonical documents that place `pending_payment` on an Order
must be reconciled before implementation; this proposal does not mutate them.
No managed checkout may ship without the sellable-unit aggregate, inventory
ledger, lease create/release/commit operations, and recovery-safe
payment/inventory/order commit described here.

### Variants and inventory

The sellable unit, not the category, owns:

- immutable SKU identity and listing-relative variant key;
- option values such as size, color, storage, material, or pack count;
- price in integer minor units and currency;
- available, held, committed, and adjustment quantities with versions;
- variant media and condition;
- package weight/dimensions and fulfillment restrictions;
- compatibility references where relevant; and
- status, reason, actor, idempotency key, audit, and outbox events.

Brand/model are catalog references. Compatibility is a typed relation to a
product family/model/version, with a governed free-text exception queue. A
brand or model must never become a taxonomy child merely to power a filter.

## External private-offer lane

```text
draft -> submitted -> countered -> accepted
                   -> declined | withdrawn | expired | superseded
accepted -> reserved? NO -> one External Deal Workspace reference
```

Each revision is immutable and includes the listing snapshot, participants,
amount reference, quantity, expiry, terms, author, recipient, disclaimer
version, aggregate version, and moderation metadata. Only the current recipient
may accept or counter. Expected version plus an idempotency key serializes
accept/counter/decline/withdraw/expiry.

Acceptance does not reserve inventory, create a cart, checkout, order, payment,
shipment, refund, settlement, invoice, guarantee, or protection. A future
managed accepted-offer checkout would require a new owner decision and a new
atomic conversion contract; it must not reuse this acceptance transition.

## External auction lane

```text
scheduled -> active -> ended -> provisional-highest-eligible
provisional-highest-eligible -> seller-accepted | seller-declined
active | ended -> reserve-not-met
any nonterminal state -> cancelled | voided
seller-accepted -> one External Deal Workspace reference
```

Server time, monotonic sequence, integer-minor-unit comparison, deterministic
increments, reserve privacy, bidder eligibility, bidder masking, withdrawal,
moderator voiding, and any anti-sniping extension are server-authoritative.
Realtime is projection delivery only. Buy-now coexistence, proxy bidding,
binding bids, winning-bid checkout, deposits, unpaid-winner penalties, and
inventory/payment reservation remain unauthorized.

## Returns, pickup, reviews, and seller growth

- A return authorization/receipt/inspection machine must remain separate from
  the manual refund case and its provider execution.
- Local pickup requires a separately approved fulfillment mode, identity and
  location minimization, handoff proof, exception handling, and return rules.
  A buyer tap cannot prove handoff.
- Review eligibility must reference an owner-approved managed-order milestone
  and versioned policy. External offer or auction acceptance is not verified
  purchase evidence.
- Seller stores are public projections over eligible listings, seller policy
  status, and safe profile facts. They do not confer verification.
- Watchlists/favorites are private saved references with listing-change and
  deletion behavior; they do not reserve inventory.
- Seller analytics must publish metric definitions, windows, attribution, and
  privacy thresholds. Promoted placement requires a separate JNBK-owned
  monetization contract and must never affect trust labels.

## Authorization, reliability, and abuse controls

Every mutation requires exact internal principal, enabled account, action
capability, resource ownership or participation, current lifecycle state,
expected version, idempotency key, rate/risk result, and immutable audit/outbox
write. Actor/action/listing/counterparty/device/network limits must detect offer
spam, bid manipulation, inventory probing, refund abuse, review retaliation,
and cross-endpoint evasion.

Admin finance actions require dedicated capability, step-up, reason, case,
dual control where policy demands it, purpose-scoped PII access, and a protected
target rule. Support cannot rewrite payment, shipping, refund, settlement,
offer, bid, or order truth.

## Mobile and API compatibility

The current mobile contract remains fixture-only and continues to consume the
unchanged 134-node candidate fixture. vNext proposal data is not mobile-active.
Future APIs must return stable `{domain, categoryKey}`, actor-safe actions,
server timestamps, versions, expiry, authoritative status, and retry metadata.
Mobile must refetch on resume and payment deep link, must not queue stale bids
or acceptances, and must never infer payment, stock, shipment, pickup, rating,
or verification truth from cached UI.

## Official marketplace source register

Every row records the required external-claim fields. Access date is
2026-08-02. These patterns inform contracts only.

| Source | Source type | Observed pattern | JNBK relevance | Do-not-copy note |
|---|---|---|---|---|
| [eBay Best Offer](https://www.ebay.com/help/making-best-offer/buying/making-best-offer?id=4019) | Official first-party help | Offer, counteroffer, expiry, retraction, acceptance, and payment/item security are distinct | Make expiry, acceptance, reservation, and payment semantics explicit | Do not copy timers, limits, wording, or UI |
| [Etsy Make an Offer](https://help.etsy.com/hc/en-us/articles/16792774373143-How-to-Use-the-Make-an-Offer-Tool) | Official first-party help | Offers may be optional and acceptance may remain non-reserving and non-obligating | Supports JNBK's separate external offer lane | Do not copy availability, discount rules, or wording |
| [eBay automatic bidding](https://www.ebay.com/help/buying/bidding/automatic-bidding?id=4014), [reserve price](https://www.ebay.com/help/selling/listings/selling-auctions/reserve-prices?id=4143&ra=true), and [Buy It Now](https://www.ebay.com/help/selling/listings/selling-buy-now?id=4109) | Official first-party help | Proxy bidding, increment tables, reserve state, and fixed-price coexistence are separate policy choices | Demonstrates the contracts a future managed auction would need | Do not copy algorithms, thresholds, or coexistence rules |
| [eBay unpaid item policy](https://www.ebay.com/help/default/default/unpaid-item-policy?id=4271) | Official first-party policy | A binding marketplace may add payment-completion and default resolution | Shows why JNBK cannot infer unpaid-winner behavior | Do not copy deadlines, penalties, or legal treatment |
| [Etsy listing variations](https://help.etsy.com/hc/en-us/articles/115015664047-How-to-Add-Variations-for-Your-Listings) | Official first-party help | Variations can carry price, quantity, SKU, visibility, and media | Supports sellable-unit variants rather than category multiplication | Do not copy limits or variation UX |
| [eBay local pickup](https://www.ebay.com/help/Buying/Shipping_Tracking_Items/Buying_with_local_pickup?id=4056) | Official first-party help | Payment, pickup, proof of handoff, and returns are distinct | Supports a separate pickup policy and state machine | Do not copy proof mechanisms or protection claims |
| [eBay returns/refunds](https://www.ebay.com/help/returns-refunds) and [Etsy cases](https://help.etsy.com/hc/en-us/articles/360016126873-How-to-Resolve-a-Case-from-a-Buyer?segment=selling) | Official first-party help/policy | Issue intake, return, seller response, escalation, and monetary remedy are separate | Supports JNBK return and manual refund case separation | Do not copy windows, remedies, or protection language |
| [eBay Seller Hub](https://www.ebay.com/help/selling/selling-tools/seller-hub?id=4095), [promoted listings](https://www.ebay.com/help/selling/listings/promoted-listings-overview?id=5295), and [Etsy Stats](https://help.etsy.com/hc/en-us/articles/115015774268-How-to-Use-Etsy-Stats-for-Your-Shop) | Official first-party help | Seller operations, analytics, discounts, and paid placement are distinct products | Keep growth tooling separate from commerce and trust truth | Do not copy metrics, pricing, attribution, or ad terms |
| [Haraj FAQ](https://haraj.com.sa/en/faq/), [payment policy](https://haraj.com.sa/en/payment-policy/), and [ratings](https://haraj.com.sa/rating.php) | Official first-party Saudi marketplace help/policy | Verification, moderation, marketplace role, payment disclosure, and rating rules are explicitly separated | Provides Saudi-market context without establishing JNBK legality | Do not copy Haraj's legal position, payment model, Arabic copy, or rules |

## Proposed decision register

| Decision | Proposal |
|---|---|
| Managed fixed price | `REFINE` approved architecture; implement only through later gated waves |
| Private offers | `KEEP` external non-binding lane; no checkout conversion |
| Auctions | `DEFER` runtime; retain researched external-lane contract |
| Variants/inventory | `REBUILD` as sellable-unit and reservation aggregates |
| Local pickup | `DEFER` until handoff, safety, returns, and operations policy |
| Returns/refunds | `REBUILD` separate return and manual refund cases |
| Seller stores/watchlists | `REFINE` presentation, `REBUILD` backend authority |
| Reviews | `DEFER` until eligibility policy and managed-order evidence |
| Promoted listings | `DEFER` until JNBK-owned monetization approval |

No row is release authorization.
