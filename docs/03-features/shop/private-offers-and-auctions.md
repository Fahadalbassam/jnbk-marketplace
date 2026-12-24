---
title: "Shop Structured Private Offers and External Auctions"
status: "APPROVED FOR SPECIFICATION - SAUDI LEGAL, SECURITY, AND RELEASE GATED"
owner: "Product / Shop / Legal / Trust and Safety / Security"
last_reviewed: "2026-07-24"
---

# Structured private offers and external auctions

This specification stays inside Shop model `TRUST_DISCOVERY_EXTERNAL_DEALS`. Offers and bids are participant-authored, non-binding proposals for an arrangement performed outside JNBK. They never create checkout, payment, escrow, credit, shipment, refund, payout, an amount due to JNBK, inventory reservation for payment, or JNBK protection.

The product-choice narrative for `OD-004` is **`APPROVED_STRUCTURED_EXTERNAL_OFFERS`**. The product-choice narrative for `OD-003` is **`APPROVED_EXTERNAL_AUCTION_PROPOSALS`**. The canonical governance register must record those decisions separately; this document does not close unrelated legal, retention, review, contact-information, verification, or monetization questions.

Both capabilities require the External Deal Policy, Offers Policy, External Auction Policy, External Payment Information Policy, Contact Information Policy, Evidence and Retention Policy, Review Policy, Prohibited Items Policy, Trust Badge Definitions, and applicable Arabic/English consumer copy to pass Saudi legal review before public release. Downstream workspace enablement also remains gated by `OD-019` retention periods, `OD-020` schedule methods/thresholds, `OD-021` document terminology and issuer/tax responsibility, and `OD-022` payment-link eligibility. This is a product specification, not legal advice or a claim of legal approval.

## Shared truth and command envelope

Every offer, counteroffer, bid, acceptance, rejection, withdrawal, cancellation, decline, report, and moderation command is server-authoritative and must enforce:

1. authenticated internal principal and current account status;
2. exact listing ownership or buyer/bidder participation for the requested command;
3. listing, conversation, offer/auction, block, restriction, and moderation eligibility;
4. current state and `expected_version`;
5. strict field allowlists, ISO 4217 currency, integer minor-unit money, bounded text, and governed attachments;
6. a stable client action ID/idempotency key, replay handling, atomic concurrency, and safe retries;
7. multi-key risk and rate limits by actor, listing, counterpart/auction, device/session, network, and action family;
8. immutable actor/time/source/version audit plus an outbox event committed with the mutation;
9. recipient-minimal notifications and actor-safe DTOs; and
10. web/mobile parity using the same API, server clock, action descriptors, warnings, and terminal truth.

Object IDs, listing visibility, a room name, a stale notification, a client countdown, or a UI role never authorize a command. Stable state conflicts must return refreshed actor-safe truth without silently replaying the mutation.

## Structured private offers

### Eligibility and fields

A listing may enable private offers only while its configured mode permits them, it is visible and eligible, the seller may receive offers, and neither participant is blocked or restricted. A buyer must start from the listing or its bound conversation. A seller cannot send unsolicited offer artifacts to arbitrary users; a seller counteroffer is allowed only to the buyer who submitted the current offer.

Each immutable offer revision contains:

| Field | Contract |
|---|---|
| `offer_id` / `revision_id` | Stable opaque offer ID and immutable revision ID |
| listing snapshot | Listing ID, seller, mode, title, media reference, public price reference, quantity/availability statement, and listing version at submission |
| participants | Internal buyer and seller IDs; only actor-safe display projections leave the server |
| amount / currency | Positive integer minor units and one allowed ISO 4217 currency; never an amount due to JNBK |
| quantity | Positive bounded decimal/integer under listing unit rules; it does not reserve stock |
| expiry | Required server timestamp inside policy min/max; server time is authoritative |
| terms | Bounded, sanitized participant terms with no active content or hidden contact/payment fields |
| delivery preference | Governed pickup, user-arranged delivery, or discuss-directly reference; not a JNBK shipment |
| author / recipient | Server-derived participant roles and IDs |
| revision / version | Monotonic offer revision and aggregate version |
| disclaimer version | Copy version proving the non-binding external-deal boundary shown at submission |
| moderation metadata | Actor-safe restriction/report projection; internal evidence remains purpose-scoped |

The seller may configure a private hidden minimum in the owner-only listing DTO. It is never returned in public, buyer, notification, analytics, export, error, or timing-sensitive responses. It may provide a private seller cue or seller-side filter only. It does not auto-accept, auto-reject, create a reserve, or disclose whether a buyer crossed it.

Public listing viewers see only that private offers are enabled and any policy-approved public terms. A buyer sees their own offer history and seller-authored counters. The seller sees offers for their owned listing. Other buyers see neither existence, amount, identity, count, nor status. Public identity remains the approved display identity; internal audit uses internal IDs. Phone, email, social handle, payment handle, precise location, and external payment link follow the separate contact/payment-link policy and are never exposed merely because an offer exists.

### Lifecycle

```text
draft
  -> submitted
  -> countered/revised
  -> accepted
  -> external deal workspace

draft -> withdrawn
submitted/countered/revised -> rejected | withdrawn | expired | reported
accepted -> external deal workspace | reported
```

`reported` is a safety disposition over the preserved last commercial state. A risk control may freeze further negotiation, redact actor-safe presentation, or restrict the account, but reporting never erases evidence or changes external money/delivery truth.

| State/action | Buyer right | Seller right | Rule |
|---|---|---|---|
| draft/edit | Create, edit, or delete an unsent owned draft | No visibility | Draft is private to its author; device drafts never become server truth without an authenticated save |
| submit | Submit a current draft | Receive only for an owned eligible listing | Submission binds the current listing snapshot and expiry; one active thread per buyer/listing unless policy allows another |
| counter/revise | Counter a seller-authored current counter when the buyer is recipient | Counter a buyer-authored current revision | Only the current recipient may counter; each counter is a new immutable revision and supersedes, but does not delete, the prior revision |
| accept | Accept the seller's current counter | Accept the buyer's current offer | Only the current recipient may accept the exact live revision before expiry |
| reject | Reject the seller's current counter | Reject the buyer's current offer | Terminal for that offer thread; no external obligation is adjudicated |
| withdraw | Withdraw the buyer-authored current proposal before acceptance | Withdraw the seller-authored current counter before acceptance | Only the current author may withdraw; prior revisions remain auditable |
| expire | Observe server expiry | Observe server expiry | Expiry is an atomic service command; a late accept fails with `STATE_CONFLICT` |
| report/block | Report the artifact or block the counterpart at any retained state | Same | Report snapshots policy-approved evidence; block stops new direct interaction and follows the governed freeze policy |

A counter must restate the complete proposed terms; it cannot hide a delta in unstructured text. Currency changes require explicit support by the listing policy and clear reconfirmation. Quantity must be revalidated at every revision, but JNBK does not reserve it. The configured expiry belongs to the current revision; a counter creates a new expiry inside policy bounds. Earlier acknowledgements do not apply to a new revision.

Acceptance is a single atomic, idempotent command over the offer version. It creates or returns exactly one External Deal Workspace/reference ID and stores the accepted revision snapshot. Concurrent accept/withdraw/reject/counter commands serialize; the first valid commit wins and all others receive a non-leaking state/version conflict. Retrying the same acceptance key returns the same result. Acceptance does **not**:

- create a cart, checkout, order, invoice, receipt, payment attempt, ledger entry, escrow, financing, shipment, refund, payout, warranty, or JNBK guarantee;
- charge either participant or validate a payment destination;
- reserve inventory for payment or prove availability; or
- create legal acceptance, payment, shipment, delivery, refund, or protection truth on JNBK.

### Abuse, notifications, and audit

- Apply low burst and sustained budgets per buyer, seller, listing, offer thread, device/session, network, and repeated-counterpart graph. Duplicate offers, tiny oscillating counters, account farms, Unicode/contact obfuscation, and cross-endpoint evasion feed risk controls.
- Draft saves may have a higher bounded budget than submissions. Submissions, counters, and reports fail safely if their configured limiter is unavailable. Exact ceilings are approved under the shared rate policy before release.
- Notifications say only **New private offer**, **Offer revised**, or the actor-safe terminal status. Lock-screen, email, SMS, analytics, and push previews omit amount, terms, contact details, payment links, hidden minimum, precise location, report detail, and moderation evidence.
- Every accepted/rejected/withdrawn/expired/reported transition records actor/service, source, previous/current state and version, revision ID, listing snapshot version, request/action ID, safe reason code, notification outcome, and moderation correlation where applicable.
- Neither participant can appeal the other participant's commercial choice to reject or withdraw. Either may report abuse and appeal a JNBK moderation/restriction decision through the governed case route. Support cannot force acceptance or rewrite external-deal truth.

## External auction proposals

Every bid is a **non-binding external proposal** unless a future Saudi legal review expressly approves different terminology. The UI must never call a bidder a purchaser, create an auction invoice, enforce payment, or display **amount due to JNBK**.

### Seller configuration

Before scheduling, the owner seller configures:

- listing/item snapshot and offered quantity;
- ISO 4217 currency and positive starting amount in integer minor units;
- optional positive reserve amount, private to the seller and authorized moderators;
- positive minimum increment or a policy-approved deterministic increment table;
- server start and end timestamps in an allowed window;
- anti-sniping trigger window, extension duration, and maximum total extension;
- bidder eligibility tier and geographic/category restrictions approved by policy;
- user-arranged pickup/delivery preference and bounded material terms;
- listing/auction expiry, cancellation policy, and disclaimer version; and
- governed media and prohibited-item declarations.

The preview shows how server time, increments, reserve status, extensions, masking, seller decision, reporting, and non-binding terminology work. Proxy/automatic bidding, buy-now conversion, bidder deposits, card capture, credit checks, and bid settlement are not part of this specification.

### Lifecycle

```text
scheduled
  -> open
  -> closing
  -> provisional_highest_eligible_bid
  -> seller_accepted
  -> external deal workspace

provisional_highest_eligible_bid -> seller_declined
scheduled/open/closing/provisional_highest_eligible_bid -> cancelled | reported | voided
```

`reported` is a safety disposition over a preserved auction state. A reported auction may be frozen or voided by policy; reporting alone does not select a bidder or erase bid history. `seller_accepted` means only that the seller selected the current non-binding proposal for an external workspace.

### Server time, ordering, and extensions

- The server publishes `server_now`, authoritative start/end times, and an approximate client offset. Client countdowns are presentation only.
- A bid command includes auction version and idempotency key. In one atomic transaction/serialization boundary the server re-checks eligibility, state, authoritative time, current high amount, required increment, currency, moderation/block status, and rate/risk policy; assigns a monotonic auction sequence; stores the immutable bid; updates the projection; and enqueues notifications.
- Amount comparison uses canonical integer minor units. Equal amounts do not replace the earlier eligible bid. Sequence, not client timestamp or socket arrival order, breaks any otherwise valid ordering.
- A bid inside the configured trigger window extends the authoritative end by the configured duration without exceeding the locked maximum extension. The accepted response and room event include the new end/version. Replayed bids cannot extend again.
- `closing` is an explicit server phase used while the final ordering, risk holds, withdrawals/voids, and moderation eligibility are resolved. No client can declare itself highest.
- The provisional result is computed from eligible, non-withdrawn, non-voided bids after the final authoritative end. If the reserve is unmet, the seller may decline; the product must not imply a sale. Public reserve presentation is limited to an optional **reserve met/not met** signal; the reserve amount stays private.

### Bidder eligibility and identity

A bidder must be authenticated, not the seller, not blocked/restricted, eligible for the listing/category/auction tier, inside any approved location rule, and pass current risk/rate gates. Eligibility is rechecked on every bid and before provisional selection. Verification labels describe only what was checked and never imply funds, creditworthiness, or protection.

Public viewers and other bidders receive a stable auction-scoped masked alias, amount, server sequence/time, and actor-safe status only. They never receive internal ID, username if policy masks it, contact information, device/network data, report history, or bid-risk reason. The seller also sees the masked alias until seller acceptance; after acceptance, the selected bidder and seller become workspace participants and receive only the approved participant identity projection. Authorized moderators may resolve internal identity for a documented case and audited purpose.

### Withdrawal, cancellation, seller decision, and voiding

| Action | Rule |
|---|---|
| bidder withdrawal | A bidder may withdraw their own current active bid only while `open`, before the locked anti-sniping window, within the configured one-withdrawal/abuse policy. The immutable bid becomes withdrawn and ordering is atomically recalculated. During `closing` or provisional state, only a scoped moderator may void a bid for documented error, compromise, abuse, or legal/safety reason. |
| scheduled cancellation | The owner seller may cancel before `open` with a reason. All watchers receive a minimal notice. |
| live cancellation | Before the first eligible bid, the owner may cancel with a reason. After any eligible bid, seller cancellation is allowed only under the published exceptional safety/material-error policy and may require moderation approval; it never creates compensation or refund rights on JNBK. |
| seller acceptance | Only the owner seller may accept the exact provisional bid before its seller-decision expiry. The atomic idempotent command creates or returns one External Deal Workspace using the auction/listing/bid snapshot. |
| seller decline | Only the owner seller may decline the provisional proposal before decision expiry. A server expiry may apply the policy-approved declined outcome. No bidder is charged or penalized financially by JNBK. |
| moderator void | A scoped moderator may void a bid or auction only from a case, with policy/reason, expected version, protected-target rules, and immutable audit. Reordering is atomic and participants receive an actor-safe notice and appeal route. |

After the first eligible bid, item identity, title/description in any material respect, quantity, currency, starting amount, reserve, increment, start/end/extension policy, eligibility tier, and pickup/delivery terms are locked. Only non-material typo/accessibility corrections approved by policy may be versioned with a visible change record. A material change requires cancellation under policy and a new auction/listing revision; old bids never migrate.

### Realtime, moderation, and notifications

Auction Socket.IO is projection delivery, never command authority. Each connection uses a short-lived ticket; every room join loads the auction and rechecks public or bidder/seller authorization. Every bid-related event rechecks session/device, bidder eligibility, block/restriction, auction state/version, and event schema/rate. Arbitrary room names, client-supplied actor IDs, client timestamps, and client **highest bidder** flags are ignored. Reconnect refetches the actor-safe HTTP snapshot before applying newer sequenced events.

Notifications are minimal: auction opened, bid status changed, end extended, closing, provisional proposal available to the seller, seller accepted/declined, cancelled, or actor-safe moderation update. A bidder may learn that they are currently outbid through an authorized channel; they do not learn another bidder's identity, hidden reserve, risk result, contact details, or report evidence. Notification delivery is outbox-backed, deduplicated, preference-aware, localized, and cannot change state.

Users may report the auction, listing, seller, masked bidder event, or suspicious content without learning the masked identity. Moderation can freeze bidding, remove content, void a bid/auction, restrict an account, preserve governed evidence, and decide an appeal. It cannot create a sale, require payment, refund external money, or override a participant report as verified transaction truth.

## Handoff to the External Deal Workspace

An accepted private-offer revision or seller-accepted provisional bid creates one Shop workspace under the shared [External Deal Workspace](../shared/external-deal-workspace.md) contract. Its immutable origin snapshot includes source type, listing revision, participants, accepted offer/bid revision and auction sequence when applicable, agreed price reference, quantity, currency, material terms, delivery preference, disclaimer version, and audit/reference ID.

The workspace may then carry participant-entered line items, discounts, user-arranged delivery amount, seller-supplied tax amount, an [external payment schedule](../shared/external-payment-schedule.md), private governed [external payment links](../shared/external-payment-link-policy.md), [participant acknowledgements](../shared/participant-acknowledgements.md), attachments/evidence, messages, reports, revisions, closure, and policy-approved [review eligibility](../shared/review-eligibility.md). It does not inherit payment, shipping, refund, payout, escrow, tax-invoice, or protection truth.

See [listing lifecycle](listing-lifecycle.md), the [Shop page/action matrix](pages-actions-matrix.md), [security, abuse, and privacy](security-abuse-privacy.md), and [Shop test cases](test-cases.md).
