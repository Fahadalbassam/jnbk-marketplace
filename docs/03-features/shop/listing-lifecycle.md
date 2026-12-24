---
title: "Shop Listing Modes and Lifecycle"
status: "APPROVED FOR SPECIFICATION - POLICY AND RELEASE GATES NOTED"
owner: "Shop / Trust and Safety / Security / Legal"
last_reviewed: "2026-07-24"
---

# Shop listing modes and lifecycle

Shop listings advertise seller-supplied information under `MANAGED_JNBK_COMMERCE`. Listing price and availability support managed cart and checkout; they are not participant-only external-deal references.

## Listing aggregate lifecycle

```text
draft
  -> ready_for_review
  -> scheduled
  -> published <-> paused

scheduled/published/paused -> closed_by_seller | expired
draft/closed_by_seller/expired -> archived
archived/closed_by_seller/expired -> reopened_draft

any non-archived state -> restricted | taken_down
restricted/taken_down -> prior_allowed_state | archived
```

`ready_for_review` may be automatic, risk-based, or manual under seller/category policy. `scheduled` is optional for non-auction listings and required for an external auction with a future start. `published` means discoverable subject to audience, moderation, and policy. `paused` temporarily removes ordinary discovery. `closed_by_seller` is a seller-reported availability signal. `expired` is a server-time transition. `archived` removes active listing actions while retaining governed history. `reopened_draft` starts a new lifecycle cycle and version; it never revives an expired offer, ended auction, withdrawn bid, prior acknowledgement, payment-link version, or closed workspace.

Restriction and takedown are moderation states with a stored prior state. Restoration returns only to a still-valid allowed state after readiness and version checks. A safety freeze may also disable messages/offers/bids without disclosing sensitive risk reasons.

Every transition requires current ownership or scoped moderation authority, exact state and expected version, strict reason/schema, risk/rate gate, idempotency for mutations, atomic update/outbox, and immutable audit. Seller verification/readiness gates remain governed by the approved tier policy; a trust badge says exactly what was checked and never implies payment, delivery, legality, quality, or protection.

## Approved listing modes

Exactly one primary listing mode is active per listing version:

1. `FIXED_ASKING_REFERENCE`;
2. `NEGOTIABLE`;
3. `PRIVATE_OFFER_ENABLED`; or
4. `EXTERNAL_AUCTION`.

Changing primary mode after publication follows the material-edit rules below. All modes require category/taxonomy, title/description, governed media, seller-supplied availability/quantity, currency where monetary values are shown, user-arranged pickup/delivery preference, location at policy-approved granularity, publication/expiry settings, prohibited-item declarations, and disclaimer version.

### Configuration, visibility, and both-side actions

| Mode | Seller configuration | Buyer actions | Seller actions | Visibility and truth |
|---|---|---|---|---|
| fixed asking-price reference | Positive asking amount, ISO 4217 currency, quantity/unit, optional listing expiry, pickup/delivery preference, material terms | View/save/share/report; message seller; start a direct External Deal Workspace proposal at or away from the reference if seller policy permits | Edit before material lock; answer messages; propose/revise/acknowledge workspace terms; pause, close, archive, reopen | Public eligible DTO shows the asking amount as **seller's asking-price reference**. It is never a Buy Now price or amount due to JNBK. Private conversations/workspaces are participant-only. |
| negotiable | Asking-price reference or policy-approved **contact for reference**, currency when amount is present, negotiation flag, optional bounds shown publicly only if intentionally configured, listing expiry, terms | All fixed-mode discovery actions; message/negotiate; start/revise a direct proposal | Respond, revise, acknowledge/decline a proposal; manage lifecycle | Public DTO shows **Negotiable** and only seller-approved public terms. Individual proposals and counterpart identity are private. |
| private-offer-enabled | Public asking reference if used, currency, accepted quantity rules, required offer-expiry range, delivery options, owner-only hidden minimum if used, offer eligibility | All discovery actions; create/edit/submit/withdraw current private offer; counter a seller revision; accept/reject/report when eligible | Receive owned-listing offers; counter, accept, reject, withdraw own counter, report; manage lifecycle | Public shows that private offers are enabled, not offer count/value/identity/status or hidden minimum. Exact participants see only their own thread. Governed by [structured private offers](private-offers-and-auctions.md). |
| external auction | Item/quantity snapshot, currency, starting amount, optional hidden reserve, increment, start/end, anti-sniping policy, bidder eligibility, material terms, seller-decision expiry | View/watch/share/report; eligible user places or withdraws a bid under policy; sees masked auction projection and own bid status | Configure/schedule before open; cancel under policy; after close accept or decline the provisional proposal; report | Public eligible DTO shows auction state, starting/current eligible amount, reserve-met signal if approved, server end, and masked bidder aliases. Reserve, internal identity, risk, reports, and contact data remain private. Governed by [external auctions](private-offers-and-auctions.md). |

Guests may browse, view, share canonical public URLs, report through an approved authenticated/report path, and keep a local saved list. Authentication is required for messaging, server saves, offers, bids, workspaces, block, and evidence. The owner seller may never bid on their own auction or create a fake buyer offer against their listing.

### Expiry, editing, closure, archive, and reopen

| Mode | Expiry | Editing restrictions | Close/archive/reopen |
|---|---|---|---|
| fixed asking-price reference | Optional listing expiry is server-authoritative; expiry blocks new conversations/proposals but retained participants may access governed history | Draft: editable allowlist. Published: material price, quantity, item identity, and terms create a new listing version and visible change marker; existing workspaces retain their snapshot | Seller may pause or close as unavailable. Archive hides the listing. Reopen creates `reopened_draft`; old proposals/workspaces stay linked to old versions and are never re-priced automatically. |
| negotiable | Same listing-expiry contract; each direct proposal has its own required expiry | Published material changes create a new version. Existing proposals do not mutate; the UI warns both participants when current listing terms differ from their snapshot | Same as fixed. Closing the listing does not cancel external arrangements; active workspace participants receive a listing-closed notice and decide their communication artifact separately. |
| private-offer-enabled | Listing expiry blocks new offer submission. Every submitted/countered revision has its own server expiry within configured limits | Enabling/disabling offers, currency, quantity rules, hidden minimum, or public material terms is versioned. Accepted/rejected/withdrawn/expired threads never change. Pending threads retain their snapshot and may be frozen if policy says the edit is incompatible | Seller may pause new submissions. Closing/archive expires or freezes outstanding unaccepted offers according to published policy with notices; it does not undo an accepted offer/workspace. Reopen starts new offer eligibility and never revives prior threads. |
| external auction | Start/end/anti-sniping/seller-decision times are server-authoritative. Auction end is not listing payment due date | Before first eligible bid, governed edits may reschedule with notices. After first eligible bid, item identity, quantity, currency, amounts, reserve, increment, times/extensions, eligibility, and material terms are locked. Material correction requires cancel/new version | Scheduled cancellation and live cancellation follow auction policy. An open/closing auction cannot be seller-paused; moderation may freeze/void it. Acceptance/decline/cancel/void ends that auction cycle. Reopen creates a new draft and new auction ID; bids never migrate. |

Changing from one primary mode to another after publication is always a material edit. If there is no active offer/bid, the seller must pause and publish a new version with follower notices. An active private-offer thread is preserved against its snapshot and handled under policy. An external auction with any eligible bid cannot change mode; it must finish or be cancelled/voided under the exceptional policy, then be relisted as a new version.

Closing, expiry, archive, restriction, or takedown affects the JNBK listing and communication eligibility only. It does not cancel a participant's external agreement, reverse external money, cause a refund, stop a courier, or decide ownership. Existing authorized workspaces remain accessible or safely frozen according to moderation/retention rules.

## Lifecycle command matrix

| Transition | Initiator | Preconditions | Result, notice, and evidence |
|---|---|---|---|
| create draft | seller | `listing.create`; readiness/rate/entitlement; strict schema | owner and mode assigned; idempotent draft; private audit |
| edit/configure | owner seller | editable state; expected version; field/mode allowlist; governed media | new version and safe diff; public DTO/cache invalidated; affected participants notified only when material |
| submit for readiness/review | owner seller | required fields, media scan, prohibited-item declarations, seller/category policy | deterministic readiness result or case; no publication guarantee |
| schedule/publish | owner seller or approved service command | readiness, moderation, verification tier, server time, expected version | discoverable only to approved audience; audit/outbox; followers receive minimal notice if enabled |
| pause/resume | owner seller | non-auction-active eligible state; no conflicting moderation | discovery hidden/restored; child-action eligibility recomputed; no external-deal truth changes |
| close unavailable | owner seller | scheduled/published/paused; expected version; reason | seller-attributed closure; child proposals handled by mode policy; no sale verification |
| expire | service principal | authoritative expiry reached; current version; idempotent job | new actions denied; minimal participant/follower notices; job audit |
| archive | owner seller or retention/moderation service under policy | allowed terminal/draft state; current version | hidden; governed history and snapshots retained under class policy |
| reopen/relist | owner seller | terminal state; fresh readiness; no protected moderation block | new draft lifecycle cycle/version; new offer/auction IDs; old evidence immutable |
| restrict/takedown/freeze/restore | scoped moderator/service | case/policy/reason/target; current version; protected-target rules | safe reason and appeal route; reports/evidence retained; exact participant/public visibility recalculated |

## Reports, moderation, and appeals

Every mode exposes an actor-safe report control on listing detail; participants also report a conversation, private offer, bid event, document, link, or workspace from that artifact. Reports use an enumerated reason, optional purpose-bound governed evidence, duplicate suppression, rate/risk controls, case ID, and reporter-safe status. Reporting does not reveal another user's private offer, bid identity, report, or moderation record.

A block stops new direct messaging/offers and removes future direct notifications under policy. It does not erase existing audit/evidence, silently withdraw the other user's bid, or grant access to a restricted artifact. An auction block after a bid is handled by the safety policy so it cannot be used to manipulate ordering.

Scoped moderators may restrict visibility, quarantine media, freeze offers/bids/messages, takedown/restore, void an auction or bid under the exceptional rule, restrict accounts, preserve evidence, and decide appeals. They cannot accept/reject an offer for a participant, select an auction proposal, declare an external payment, create a shipment/refund/payout, or certify ownership. Seller and buyer may appeal a JNBK moderation decision; they cannot appeal a counterpart's ordinary decision not to negotiate.

## Notifications and privacy

- Listing publication, material change, pause/resume, closure, expiry, cancellation, auction extension, and moderation notices are outbox-backed, deduplicated, localized, preference-aware, and contain only the minimum actor-safe information.
- Public and follower notifications omit private offer/bid amounts unless the auction amount is already an authorized public field. They always omit hidden minimum/reserve, contact/payment link, precise location, report evidence, risk result, and internal moderation detail.
- Opening any notification reauthorizes and refetches current server truth. A revoked participant or taken-down listing receives no cached private projection.
- Public, buyer, bidder, seller-owner, participant, support, moderator, and security DTOs are separate allowlists. Analytics records allowlisted events and coarse aggregates, never private offer terms, payment links, exact search/contact/location content, or hidden values.

## Rate and abuse profile

All modes use multi-dimensional, atomic, shared-instance policies from the [rate-limit and abuse policy](../../07-security/rate-limit-abuse-policy.md):

| Family | Required keys and behavior |
|---|---|
| public discovery/detail/share | network/device, query cost, cursor depth, listing/category; WAF/scrape signals; bounded `429` and no hidden-state leak |
| save/message/report/block | user, target, conversation/listing, device/network; dedupe and account-age/risk; stable generic failure |
| listing draft/edit/publish/lifecycle | seller, listing, category, device/network; daily creation and mutation budgets; write path fails safely if limiter unavailable |
| private offer | buyer/seller, listing, counterpart graph, offer thread, device/network; low submission/counter burst, duplicate/oscillation detection |
| external auction | bidder, auction, seller graph, device/session/network; atomic bid budget, reconnect/endpoint alias resistance, global auction pressure control |
| upload/evidence | user, purpose, object, byte/count/scanner budget; remain quarantined on failure |
| moderator/admin | admin actor, case, action, target, host/session; stricter sensitive-access/export budget and immutable audit |

Exact numeric ceilings are server configuration requiring load, security, Trust and Safety, and operations approval before release. Clients cannot select a policy. No write action launches without a configured failure mode, retry contract, false-positive recovery route, and abuse telemetry.

## Web and mobile parity

Web uses canonical server-rendered public DTOs and responsive participant surfaces. Mobile provides native equivalents using the same versioned API and Socket.IO authorization contract. For every mode both must preserve:

- seller mode configuration and material-edit warnings;
- authoritative server timestamps and auction countdown correction;
- offer/bid state, version, attribution, masking, expiry, withdrawal/cancellation rules, and idempotent retry;
- persistent external/non-binding and **not verified by JNBK** warnings at action time and in resulting workspace;
- report/block/appeal access, safe evidence upload, loading/empty/error/blocked/success, and accessibility;
- English/Arabic semantic parity, RTL/LTR, `dir="auto"` for user content, screen-reader labels, reduced motion, and no color-only state; and
- deep-link reauthorization, background/resume refetch, minimal notifications, offline cache expiry, and no queued stale bid/accept command.

There is no mobile-only or web-only commercial truth. If a native UI is not ready, the action is explicitly deferred on mobile rather than weakened or silently redirected to a managed checkout.

## Acceptance trace

The minimum mode-specific cases are defined in [Shop test cases](test-cases.md). Each mode must pass discovery/privacy, owner/non-owner lifecycle, expiry/server clock, material edit, close/archive/reopen, report/block, moderation/appeal, notification minimization, distributed rate-limit, web/mobile parity, Arabic/English, accessibility, concurrency, and historical-route fail-closed cases.

See [structured offers and auctions](private-offers-and-auctions.md), the [Shop page/action matrix](pages-actions-matrix.md), [security, abuse, and privacy](security-abuse-privacy.md), and the shared [External Deal Workspace](../shared/external-deal-workspace.md).
