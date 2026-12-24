---
title: "Shop Roles and Capabilities"
status: "ACTIVE PRODUCT CONTRACT — EXECUTABLE V1 CODES"
owner: "Product / Identity / Security"
last_reviewed: "2026-08-16"
---

# Shop roles and capabilities

Shop model **`MANAGED_JNBK_COMMERCE`**. Roles and capabilities never replace exact ownership, order participation, resource state/version, or target/action policy.

| Actor | Active capabilities | Explicit limits |
|---|---|---|
| guest | browse/search/filter, share public links, view storefronts and safety guidance, local discovery shortlist only | no persistent cart, checkout, payment, order, refund, settlement, or listing mutation |
| authenticated buyer | persistent cart, checkout, pay JNBK via provider UX, view own orders/tracking, open refund requests, report/block | no access to another user's cart/orders; cannot mark paid; cannot mutate shipments |
| seller | create/manage owned listings, manage availability, answer inquiries, supply fulfillment data for owned groups, view owned orders/analytics/moderation status, register settlement beneficiaries | no access to another seller's objects; no buyer payment capture; no manual refund execution; no SmartShip create for new orders |
| verified seller | approved visibility/trust capabilities after seller policy closes | verification is a scoped signal, not payment/delivery/refund guarantee |
| support | scoped order/report assistance and actor-safe projections | no unrestricted PII; no payment/refund/settlement execution without finance role |
| moderator / trust operator | listing/user/report/prohibited-item moderation | no payment capture, refund execution, or settlement transfer |
| finance operator | refund case and settlement case workflow within approval policy | step-up and dual control; cannot bypass audit or beneficiary verification |
| admin/platform admin | explicitly scoped configuration/recovery actions | never a universal bypass; dedicated host, protected-target rules, purpose, reason, step-up, and audit apply |
| service principal | notification, OTO callback ingestion, reconciliation jobs, upload-scan, approved commands | authenticated sender scope, strict schema/state/idempotency/rate; no browser authorization shortcuts |
| historical support operator | authorized read of retained SmartShip and pre-pivot records | read-only unless separate legal retention/recovery authorizes non-commerce metadata correction |

## Executable v1 capability registry

The current executable Shop v1 registry contains exactly four codes. An
effective workspace grant uses the canonical account scope
`scopeType = "account"` and `scopeId = null`. Other scope values do not become
account-wide authority.

| Code | Classification | Executable meaning | Mandatory remaining gates |
|---|---|---|---|
| `shop.sell` | workspace | The current user may enter the Shop seller workspace. | The account must permit commerce. This code grants no listing, order, shipping, beneficiary, settlement, refund, or finance action. |
| `listing.create` | action | The current user may attempt creation of an owned private listing draft. | An effective `shop.sell` grant plus current account, request, resource, and category policy remain required. |
| `listing.manage` | action | The current user may attempt management of an exact owned listing. | An effective `shop.sell` grant plus exact ownership, resource state, and resource version remain required. |
| `listing.publish` | action | The current user may attempt publication of an exact owned listing. | An effective `shop.sell` grant plus ownership, listing state, moderation, taxonomy release, media readiness, seller readiness, and every other publication gate remain required. |

The four codes are independent grants. `shop.sell` does not imply any
`listing.*` action, and an isolated `listing.*` grant does not activate the
seller workspace. Unknown Shop capability codes fail closed.

## Documented capability families

**Discovery and listings:** `shop.browse`, `shop.save`, `shop.sell`, `listing.create`, `listing.publish`, `listing.manage`, `chat.start`, `chat.participant.send`, `content.report`, `user.block`, `shop.analytics.read`, `shop.moderate`.

**Managed commerce:** `shop.cart.read`, `shop.cart.mutate`, `shop.checkout.start`, `shop.checkout.complete`, `shop.order.read`, `shop.fulfillment.seller.update`, `shop.payment.attempt.create` (server-mediated only), `shop.refund.request`, `shop.beneficiary.manage`, `shop.settlement.read` (seller-scoped).

**Finance operations:** `finance.refund_case.read`, `finance.refund_case.calculate`, `finance.refund_case.approve`, `finance.refund_case.execute`, `finance.settlement_case.read`, `finance.settlement_case.calculate`, `finance.settlement_case.approve`, `finance.settlement_case.execute`, `finance.reconcile`.

**Shipping (server):** `shipping.oto.quote`, `shipping.oto.order.create`, `shipping.oto.webhook.ingest`, `shipping.shipment.read` — never exposed to browser clients as direct provider credentials.

The executable registry must not include client-side `shop.mark_paid`, peer
`finance.ledger.mutate`, SmartShip write capabilities for new orders, or escrow
mutations.

JNBK-owned monetization (boosts, placements, credits, subscriptions), if later approved, uses separate capabilities such as `monetization.purchase` and `monetization.reconcile` in a distinct namespace.

## Authorization invariants

- Cart and checkout mutations require authenticated buyer ownership.
- Checkout commit and payment capture require frozen snapshot version match.
- Fulfillment updates require seller ownership of the group or scoped admin recovery.
- Refund and settlement execution require finance role plus approval record.
- Beneficiary PII uses encrypted storage and separate HMAC fingerprint key; reveal is purpose-scoped and audited.
- Capability grants are selected from current internal records for the trusted
  principal; browser capability flags, roles, seller state, and user IDs grant
  nothing.
- Mobile uses the same capability model; no elevated trust for deep links.

See the [authorization matrix](../../07-security/authorization-ownership-matrix.md) and [security specification](security-abuse-privacy.md).
