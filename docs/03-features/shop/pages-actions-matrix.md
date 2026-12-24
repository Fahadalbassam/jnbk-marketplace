---
title: "Shop Pages and Actions Matrix"
status: "FEATURE-COMPLETE SPECIFICATION - IMPLEMENTATION AND RELEASE NOT AUTHORIZED"
owner: "Product / Shop / Security / UX / API / Legal"
applies_to: "web, mobile, admin"
canonical: true
last_reviewed: "2026-07-24"
---

# Shop page/action matrix

**Model:** `MANAGED_JNBK_COMMERCE` (2026-07-29 contract). Historical external-deal actions below are superseded unless explicitly marked retained for evidence.

This matrix specifies product behavior; candidate routes and APIs are not claims of implementation. No active row invokes peer cart/checkout, buyer-to-seller payment, escrow, lending/BNPL, integrated shipping, marketplace refund execution, seller payout, or authoritative peer financial/logistics state. Those capabilities remain `HISTORICAL_NOT_ACTIVE`.

## Status vocabulary

| Status | Meaning |
|---|---|
| `ACTIVE_CONTRACT` | Approved product behavior inside the external-deal boundary; implementation/release evidence is still required |
| `POLICY_GATED` | Product shape is specified but an identified legal, safety, privacy, verification, or review policy must approve release |
| `SERVICE_COMMAND` | Server-owned deterministic transition; never client authority |
| `ADMIN_GATED` | Purpose-bound action for an explicitly scoped moderator/support/security actor |
| `HISTORICAL_READ_ONLY` | Authorized retained legacy record with persistent historical labeling and no new commerce mutation |
| `HISTORICAL_NOT_ACTIVE` | Hidden, absent, redirected, or fail closed |
| `JNBK_OWNED_ONLY` | Separate future monetization product sold by JNBK; never attached to a peer deal |

## Normative profiles applied to every row

- `AUTHZ-PUBLIC`: eligible public allowlist DTO, visibility/moderation checks, strict query/cursor/sort schema, scrape/risk/rate controls, and non-enumerating errors.
- `AUTHZ-PARTICIPANT`: current authenticated internal principal, exact conversation/offer/auction/deal participation, block/restriction/moderation check, current state and `expected_version`, strict schema, capability/policy/risk/rate gate, CSRF/exact origin where applicable, idempotency/replay, atomic concurrency, safe DTO, audit, and outbox.
- `AUTHZ-OWNER`: `AUTHZ-PARTICIPANT` plus current listing ownership; a seller role, object ID, cached owner DTO, or room name is insufficient.
- `AUTHZ-ADMIN`: dedicated admin host/access layer, current session and authoritative scoped role, case/purpose/reason, target/action policy, protected-target handling, current version, step-up or dual control when required, minimum PII, rate/risk, immutable access/mutation/export audit, and expiring grants.
- `TIME-1`: server time and stored expiry decide eligibility. A client countdown, notification timestamp, offline cache, or socket arrival never wins a race.
- `MONEY-1`: ISO 4217 currency, integer minor units, bounded scaled quantity, deterministic rounding, server recalculation, and no float authority.
- `UX-1`: layout-stable loading, explicit empty/error/blocked/success, stable error/request ID, bounded retry, focus/live-region feedback, and no blind replay.
- `I18N-1`: semantically equivalent Arabic/English; RTL/LTR shell, user content `dir="auto"`, logical layout, accessible labels, no color/icon-only truth.
- `PARITY-1`: responsive web and native mobile consume the same API/DTO/action descriptors, versions, idempotency, server clock, masking, warnings, reports, and terminal truth. Deep links reauthorize and resume refetches. A missing native surface is explicitly deferred, never weakened.
- `TEST-ACTION`: every row has authentication, capability, ownership/participation, state, version, expiry, strict schema/mass assignment, rate/risk, CSRF/origin where applicable, idempotency/replay, concurrency, audit/outbox, safe notification, DTO/privacy, report/evidence/moderation/appeal, English/Arabic, RTL, accessibility, responsive/native, offline/reconnect, and negative cross-object tests.

For every row, cancellation or withdrawal exists only where the row explicitly grants it; a close/cancel never reverses an external payment or delivery. Conflicting participant reports are stored side by side with actor, time, source, version, and evidence rather than reconciled into JNBK truth. Either side may report abuse and appeal a JNBK enforcement decision, but cannot appeal a counterpart's ordinary negotiation choice to JNBK. Evidence access is purpose-limited. Admins may moderate content/accounts and preserve evidence, but cannot accept terms for a participant, select a commercial outcome, or declare peer payment, shipment, delivery, refund, completion, or protection.

Notifications are outbox-backed, deduplicated, preference-aware, localized, and minimal. Push/email/SMS/lock-screen previews omit private amount/terms unless intentionally public, contact/payment links, precise location, document/evidence content, hidden minimum/reserve, risk reason, and moderation detail. Opening a notice always refetches authorized server truth.

Rate policies use `RL-PUBLIC-READ`, `RL-SEARCH`, `RL-USER-MUTATION`, `RL-LISTING-MUTATION`, `RL-MESSAGING`, `RL-OFFER`, `RL-AUCTION-BID`, `RL-EXTERNAL-LINK`, `RL-UPLOAD`, `RL-REPORT`, `RL-REVIEW`, `RL-ANALYTICS`, `RL-ADMIN`, and `RL-ADMIN-SENSITIVE`. They are atomic/shared-instance, multi-key, and endpoint-alias/reconnect resistant under the [rate-limit and abuse policy](../../07-security/rate-limit-abuse-policy.md).

## A. Pages and surfaces

| ID | Surface / candidate route | Actor and actor-safe content | Primary actions | Status |
|---|---|---|---|---|
| SH-PUB-001 | Shop landing `/shop` | guest/user; categories, eligible listings, trust/external-deal boundary | browse, search, open category/safety | `ACTIVE_CONTRACT` |
| SH-PUB-002 | Search/results `/shop/search` | guest/user; validated query, facets, mode filters, eligible cards, paid-placement label only if separately approved | search, filter/sort, view, save, share, report | `ACTIVE_CONTRACT` |
| SH-PUB-003 | Category `/shop/categories/[slug]` | guest/user; governed taxonomy/category copy and eligible listings | browse, filter/sort, view/save | `ACTIVE_CONTRACT` |
| SH-PUB-004 | Listing detail `/shop/listings/[id]` | public DTO; media, seller terms, mode, price reference/auction projection, availability statement, user-arranged delivery preference, seller signal definitions | message, save/share/report/block; private offer or bid only when authorized | `ACTIVE_CONTRACT` |
| SH-PUB-005 | Seller storefront `/shop/sellers/[handle]` | public profile, exactly defined trust signals, eligible listings | browse/message/report/block | `POLICY_GATED` by verification/contact policies |
| SH-PUB-006 | Auction room `/shop/auctions/[id]` | public or bidder projection; server time, auction terms, masked sequence, reserve-met signal if approved | watch, bid/withdraw if eligible, report | `POLICY_GATED` by External Auction Policy and Saudi legal review |
| SH-PUB-007 | Trust and safety `/shop/trust-safety` | prohibited-item, scam/link/meetup, non-binding proposal, external payment/delivery, report/appeal guidance | report, support, return to discovery | `ACTIVE_CONTRACT`; policy copy legal-reviewed before release |
| SH-USR-001 | Watchlist `/dashboard/shop/watchlist` | user-owned saved listings and changed/unavailable/mode labels | view, remove, share, message | `ACTIVE_CONTRACT` |
| SH-USR-002 | Inbox `/dashboard/messages` | exact participant conversations, safe listing snapshot, blocks/reports | send message/attachment, negotiate, start offer/deal, report/block | `ACTIVE_CONTRACT` |
| SH-USR-003 | Private offers `/dashboard/shop/offers` | buyer's own and seller's owned-listing offer threads, immutable revisions, expiry and disclaimer | draft, submit, counter, accept/reject/withdraw/report | `POLICY_GATED` by Offers Policy and Saudi legal review |
| SH-USR-004 | External Deal Workspace `/dashboard/deals/[id]` | immutable reference ID; listing/source snapshot; participants; offer/bid history; agreed price/quantity; line items/discount; pickup/delivery; schedule/links; acknowledgements; documents/evidence; messages; reports; revision/lifecycle/review status | revise/acknowledge, manage structured terms, report participant statements, upload/export, close/archive/reopen/report/block/review | `ACTIVE_CONTRACT` with artifact-specific policy gates |
| SH-USR-005 | Deal history `/dashboard/deals` | user's actor-safe external deal summaries and attributed lifecycle/report status | filter/open/archive/report | `ACTIVE_CONTRACT` |
| SH-USR-006 | Reference documents `/dashboard/deals/[id]/documents` | governed JNBK-generated non-tax references and participant-supplied documents, issuer/truth labels, scan state | view/download/export/upload/report | `POLICY_GATED` by document/evidence/retention policies |
| SH-USR-007 | Reviews `/dashboard/shop/reviews` | eligibility source/window, subject, moderation state, external-deal disclaimer | submit/edit/report when policy permits | `POLICY_GATED` by review eligibility policy |
| SH-SEL-001 | Seller overview `/dashboard/shop` | owned listing/mode/readiness/inquiry/deal summaries | create/manage listings, offers, auctions, inbox | `ACTIVE_CONTRACT` |
| SH-SEL-002 | Create/edit listing `/dashboard/shop/listings/new` and `/dashboard/shop/listings/[id]/edit` | owner DTO, mode configuration, media scan, version/readiness/material locks | save/preview/submit/publish/schedule | `ACTIVE_CONTRACT` with seller/category gates |
| SH-SEL-003 | Listing management `/dashboard/shop/listings` | owned lifecycle, visibility, expiry, mode, moderation | edit, pause/resume, close, archive, reopen | `ACTIVE_CONTRACT` |
| SH-SEL-004 | Offer manager `/dashboard/shop/offers` | owned-listing offer threads, no other seller/buyer data | counter, accept/reject, withdraw seller counter, report | `POLICY_GATED` |
| SH-SEL-005 | Auction manager `/dashboard/shop/auctions/[id]` | owner auction DTO, terms/locks, masked bids, server time, provisional proposal | configure/schedule/cancel under policy, accept/decline provisional, report | `POLICY_GATED` |
| SH-SEL-006 | Seller analytics `/dashboard/shop/analytics` | owned thresholded aggregates for impressions/views/saves/messages/offers/bids/deal starts/reports | filter and safe aggregate export | `ACTIVE_CONTRACT` |
| SH-SEL-007 | Moderation status `/dashboard/shop/moderation` | owned restrictions, safe reason, correction/appeal route | correct, acknowledge, appeal | `ACTIVE_CONTRACT` |
| SH-ADM-001 | Listing/prohibited-item moderation `/admin/shop/listings` | scoped case DTO, listing/media/history | restrict, takedown, quarantine, restore, escalate | `ADMIN_GATED` |
| SH-ADM-002 | Offer/auction safety `/admin/shop/negotiation` | redacted offer/bid/room evidence and link/risk projection | freeze, void under policy, restrict, preserve, decide appeal | `ADMIN_GATED` |
| SH-ADM-003 | Reports `/admin/shop/reports` | purpose-scoped queue, target, approved evidence, reporter-safe status | triage, request evidence, act, close/appeal | `ADMIN_GATED` |
| SH-ADM-004 | External-deal safety `/admin/shop/external-deals` | redacted deal/message/schedule/link/document evidence and access history | moderate content/account, preserve/hold, escalate | `ADMIN_GATED` |
| SH-ADM-005 | User/seller moderation `/admin/shop/users` | scoped identity/risk/moderation evidence | warn, restrict/suspend/recover, handle appeal | `ADMIN_GATED` |
| SH-ADM-006 | Policy/configuration | versioned listing/offer/auction/link/document/review/retention controls without secret thresholds in ordinary UI | propose/approve/roll back under dual-control policy | `ADMIN_GATED`; release policy applies |

Every surface uses the normative profiles above. External payment information always displays:

> External payment information supplied by participants.
>
> JNBK did not process or independently verify this payment.

Every calculated amount display always says:

> Calculated from participant-entered terms.
>
> Not verified by JNBK.

## B. Normative action inventory

### Discovery, communication, safety, and listing management

| ID | Action / candidate command | Buyer or bidder right | Seller right | Availability, expiry, conflict, and required outcome | Status |
|---|---|---|---|---|---|
| SH-ACT-001 | browse/search/filter/sort listings | Public eligible read | Same public read; own ranking gets no hidden competitor data | `AUTHZ-PUBLIC`; validated mode/category/query/cursor/sort; no mutation; rate/scrape tests | `ACTIVE_CONTRACT` |
| SH-ACT-002 | view listing/seller/auction projection | Public or bidder actor-safe DTO | Public DTO or owner DTO only for owned resource | Recompute visibility/masking/server time; hidden/restricted targets return non-enumerating response | `ACTIVE_CONTRACT` |
| SH-ACT-003 | save/unsave listing | Idempotent owned server relation; guest local save has no authority | May save as an ordinary user but cannot inspect who saved | Eligible or retained with unavailable label; no cart/reservation; changed/closed notice is minimal | `ACTIVE_CONTRACT` |
| SH-ACT-004 | share listing | Share canonical public URL only | Same | No private query, offer/bid/deal token, referrer secret, or unpublished preview; share never grants access | `ACTIVE_CONTRACT` |
| SH-ACT-005 | report listing/user/message/offer/bid/deal/link/document | Report a visible or participant target with optional governed evidence | Same for visible/owned/participant target | Enumerated reason, dedupe/rate, case ID, evidence purpose; reports remain attributed and may conflict without creating transaction truth | `ACTIVE_CONTRACT` |
| SH-ACT-006 | block/unblock user | Idempotently block/unblock another user; self-target denied | Same | Recompute future messages/offers and notice eligibility; does not erase evidence or manipulate a bid; unblock does not auto-rejoin | `ACTIVE_CONTRACT` |
| SH-ACT-007 | start conversation | Start with eligible listing/seller after spam/risk checks | Cannot start as the buyer against self; receives participant DTO | Stable buyer/seller/listing binding; duplicate start returns same allowed relation; listing expiry blocks new start | `ACTIVE_CONTRACT` |
| SH-ACT-008 | send message or governed attachment | Exact active participant | Exact active participant | Current conversation/block state; stable action ID; attachment purpose/scan; minimal **New message** notice; report/evidence rules apply | `ACTIVE_CONTRACT` |
| SH-ACT-009 | create listing draft | No command | Create owned draft with one approved mode | `AUTHZ-OWNER` after atomic creation; idempotent; private until published | `ACTIVE_CONTRACT` |
| SH-ACT-010 | edit/configure listing and mode | No command; sees only a later eligible public version | Owner edits allowlisted fields and fixed/negotiable/private-offer/auction configuration | State/version/material-lock checks; safe diff; active snapshots do not mutate; material mode change follows lifecycle policy | `ACTIVE_CONTRACT` |
| SH-ACT-011 | preview/validate/submit readiness | No command | Owner previews actor-safe render and submits readiness/review | Validation is not publication or legal approval; governed media/prohibited-item/seller-tier gates; retry idempotent | `ACTIVE_CONTRACT` |
| SH-ACT-012 | schedule/publish listing | No command; may receive follower notice after visibility | Owner requests; service publishes only when all gates/time pass | Expected version, server time, readiness/moderation; one publication outbox; no payment/shipping activation | `ACTIVE_CONTRACT` |
| SH-ACT-013 | pause/resume listing | No command; sees unavailable/changed label where authorized | Owner may pause/resume eligible non-open-auction listing | Recompute new conversation/offer eligibility; current workspaces retain snapshots; moderation conflict wins | `ACTIVE_CONTRACT` |
| SH-ACT-014 | close listing as unavailable | No command; active participant gets seller-attributed notice | Owner closes eligible listing with reason | Terminal for that lifecycle cycle; child artifacts follow mode policy; no verified sale/payment/delivery | `ACTIVE_CONTRACT` |
| SH-ACT-015 | archive listing | No command; retained history only where authorized | Owner archives eligible draft/terminal listing | Hidden from discovery; governed history retained; no child artifact deletion or financial reversal | `ACTIVE_CONTRACT` |
| SH-ACT-016 | reopen/relist | No command until republished | Owner creates new `reopened_draft` lifecycle cycle | Fresh readiness/version and new offer/auction IDs; old bids/offers/workspaces never revive or migrate | `ACTIVE_CONTRACT` |
| SH-ACT-017 | correct and appeal moderation | Affected buyer/bidder may appeal their own enforcement | Affected seller may correct owned listing and appeal | Case/policy/window/evidence, no direct state bypass; notice omits protected evidence; decision audited | `ACTIVE_CONTRACT` |
| SH-ACT-018 | view/export seller analytics | No seller analytics access | Owner reads thresholded aggregates and exports allowlisted dimensions | No private offer text/identity, payment link/contact/location/evidence, hidden value, or cross-seller data | `ACTIVE_CONTRACT` |

### Structured private offers

| ID | Action / candidate command | Buyer right | Seller right | Availability, expiry, conflict, and required outcome | Status |
|---|---|---|---|---|---|
| SH-ACT-019 | save/edit/delete private-offer draft | Own private unsent draft only | No visibility; seller counter draft exists only after a submitted offer | Draft ownership/schema/rate; no recipient notice; deleting a draft does not delete audit required by policy | `POLICY_GATED` |
| SH-ACT-020 | submit private offer | Submit current owned draft to eligible listing/seller | Receive only for owned eligible listing | Required amount/currency/quantity/expiry/terms/delivery, listing snapshot, idempotency; minimal notice; no reservation | `POLICY_GATED` |
| SH-ACT-021 | counter/revise current offer | Counter seller-authored current revision as recipient | Counter buyer-authored current revision as recipient | Full immutable replacement revision, new expiry, expected version; simultaneous commands serialize; prior acknowledgement invalid | `POLICY_GATED` |
| SH-ACT-022 | accept current offer/counter | Accept seller's current counter as recipient | Accept buyer's current offer as recipient | Exact live revision before server expiry; one idempotent workspace/reference ID; accept/withdraw race first valid commit wins | `POLICY_GATED` |
| SH-ACT-023 | reject current offer/counter | Reject seller's current counter as recipient | Reject buyer's current offer as recipient | Terminal commercial choice with minimal notice; no JNBK appeal or external obligation | `POLICY_GATED` |
| SH-ACT-024 | withdraw current authored offer/counter | Withdraw buyer-authored live revision | Withdraw seller-authored live counter | Author only, pre-acceptance/pre-expiry; immutable history; concurrent accept gets deterministic conflict | `POLICY_GATED` |
| SH-ACT-025 | report private offer | Report own participant thread/revision | Report owned-listing participant thread/revision | Freeze policy, evidence snapshot, block effects, actor-safe notices; no hidden-min/counterpart data leak | `POLICY_GATED` |
| SH-ACT-026 | expire private-offer revision | Observe actor-safe expiry | Observe actor-safe expiry | Service command at authoritative timestamp/version; idempotent; late submit/counter/accept fails and cannot recreate checkout | `SERVICE_COMMAND` |

### External auction proposals

| ID | Action / candidate command | Bidder right | Seller right | Availability, expiry, conflict, and required outcome | Status |
|---|---|---|---|---|---|
| SH-ACT-027 | place bid proposal | Eligible non-owner submits amount on open auction | No bid on own auction; receives masked projection | Atomic amount/increment/currency/time/eligibility/version/rate check, monotonic sequence, idempotency, possible one-time extension | `POLICY_GATED` |
| SH-ACT-028 | withdraw own bid | Withdraw own active bid only while policy/time allows | Cannot withdraw a bidder's bid | Immutable withdrawal, atomic reorder, rate/gaming detection; closing/provisional withdrawal requires scoped void route | `POLICY_GATED` |
| SH-ACT-029 | cancel scheduled auction | No command; watcher receives minimal notice | Owner cancels before open with reason | Expected version; auction terminal; no payment/refund/compensation; relist needs new auction ID | `POLICY_GATED` |
| SH-ACT-030 | cancel live auction | No command; may report/appeal moderation only | Owner before first eligible bid, or exceptional post-bid policy/moderation approval | Atomic cancellation/freeze, reason and notices; cannot erase bids or avoid safety case | `POLICY_GATED` |
| SH-ACT-031 | report auction or masked bid event | Report visible auction/event without learning identity | Report owned auction/event | Case snapshots approved projection, not hidden bidder/reserve/risk data; may freeze but cannot select a winner | `POLICY_GATED` |
| SH-ACT-032 | open scheduled auction | Observe/refetch authorized projection | Observe owner projection | Service command at authoritative start after listing/readiness/moderation recheck; idempotent outbox | `SERVICE_COMMAND` |
| SH-ACT-033 | extend end / enter closing | Observe new authoritative end/phase | Same plus owner projection | Service/atomic bid effect; locked extension policy and max; replay cannot extend twice; client clock ignored | `SERVICE_COMMAND` |
| SH-ACT-034 | determine provisional highest eligible bid | Receives own status and masked/public projection only | Receives exact provisional proposal through owner DTO | After final end, atomically exclude withdrawn/void/ineligible bids, apply reserve signal, sequence tie-break; not a sale | `SERVICE_COMMAND` |
| SH-ACT-035 | accept provisional proposal | Selected bidder becomes workspace participant and receives minimal notice | Owner accepts exact provisional version before decision expiry | One idempotent workspace/reference ID; no invoice, charge, reservation, payment enforcement, or JNBK protection | `POLICY_GATED` |
| SH-ACT-036 | decline provisional proposal | Receives actor-safe declined/expired notice | Owner declines before decision expiry; service may apply configured expiry outcome | Terminal for auction cycle; no bidder penalty/payment/refund; commercial choice not appealable to JNBK | `POLICY_GATED` |
| SH-ACT-037 | freeze/void/restore auction or bid | Affected bidder sees safe status and may appeal enforcement | Affected seller sees safe status and may appeal | Scoped moderator, case/reason/version/protected target; atomic reordering; evidence and audit; never moderator selection | `ADMIN_GATED` |

### External Deal Workspace, structured external payment information, documents, closure, and reviews

| ID | Action / candidate command | Buyer right | Seller right | Availability, expiry, conflict, and required outcome | Status |
|---|---|---|---|---|---|
| SH-ACT-038 | start direct External Deal Workspace | Eligible fixed/negotiable listing conversation participant proposes one workspace | Eligible owner seller receives/proposes within bound conversation | Exact participant/listing snapshot; unique active-relation policy and idempotency; no order/checkout | `ACTIVE_CONTRACT` |
| SH-ACT-039 | propose/revise workspace core terms | Propose/revise when action descriptor permits | Same | Immutable complete revision of price reference, quantity, terms, pickup/delivery; expected version/expiry; counterpart notice | `ACTIVE_CONTRACT` |
| SH-ACT-040 | acknowledge/activate current workspace revision | Acknowledge exact revision for self; after mutual acknowledgement may request activation | Same | Idempotent per participant/revision; two acknowledgements derive `acknowledged`; a separate eligible request enters `active`; changed terms invalidate acknowledgement; neither state verifies payment/delivery | `ACTIVE_CONTRACT` |
| SH-ACT-041 | manage line items and amount breakdown | Add/revise participant-proposed items when permitted | Same; seller alone attributes seller-supplied tax amount | `MONEY-1`; new immutable terms version; server/client compare; acknowledgement invalidated; mandatory calculation disclaimer | `ACTIVE_CONTRACT` |
| SH-ACT-042 | create/revise/cancel external payment schedule entry | Propose or agree participant-entered schedule under role/action descriptor | Same | Stable entry ID, required fields/state/version; amount/due/recipient/link change creates new version and invalidates acknowledgement | `POLICY_GATED` |
| SH-ACT-043 | add/change/remove external payment link | May add/change/remove only when the buyer is the entry's designated recipient; otherwise may view/acknowledge/report | May add/change/remove only when the seller is the entry's designated recipient; otherwise may view/acknowledge/report | One link per entry, multiple entries; canonical safe URL, SSRF/redirect/private-network controls, host interstitial, no auto redirect/card collection; version/audit | `POLICY_GATED` |
| SH-ACT-044 | report external payment sent | Attribute **participant_reported_sent** with optional governed evidence | Same if the seller is sender under participant terms | Current entry/version; cannot report for counterpart; notice/disclaimer; no JNBK payment confirmation | `POLICY_GATED` |
| SH-ACT-045 | report external payment received | Buyer may report receipt only if buyer is configured recipient; otherwise acknowledge seller report as participant | Seller may report receipt only if seller is configured recipient; otherwise acknowledge buyer report | Current entry/version; actor attribution; conflicts remain side by side; mutual acknowledgement is still unverified | `POLICY_GATED` |
| SH-ACT-046 | dispute/waive/cancel schedule entry | Dispute with evidence; waive/cancel only if action descriptor/role permits | Same | Versioned state; disagreement remains `disputed`; waiver/cancel changes future schedule reference only, never refunds/reverses money | `POLICY_GATED` |
| SH-ACT-047 | upload/govern participant document or evidence | Upload own quotation/payment confirmation/delivery document/contract/evidence under purpose | Seller uploads own quotation/invoice/receipt/delivery document/contract/evidence with issuer attribution | Purpose-bound initiation, quarantine/scan, participant access, immutable version, report/delete/hold policy; no tax/payment verification | `POLICY_GATED` |
| SH-ACT-048 | view/download/export reference document | Authorized participant views/downloads JNBK-generated non-tax reference or participant document | Same | Reauthorize parent and scan/retention state; version/timestamp/reference/issuer/disclaimer; export audit; never receipt/tax invoice/proof | `POLICY_GATED` |
| SH-ACT-049 | report participant outcome/complete | Report own `participant_reported_complete`, issue, handoff, or closure statement | Same | Actor/time/source/evidence; counterpart may agree or conflict; never unqualified `completed`, `paid`, `delivered`, or `refunded` | `ACTIVE_CONTRACT` |
| SH-ACT-050 | execute workspace lifecycle action family | Only the exact buyer-authored or buyer-recipient subcommand in the table below | Only the exact seller-authored or seller-recipient subcommand in the table below | Server/service expiry is never participant-authored; every subcommand has distinct actor/state rules, immutable history, and no external reversal | `ACTIVE_CONTRACT` |
| SH-ACT-051 | submit/edit/report review | Eligible buyer may submit/edit in window or report a review | Eligible seller may review buyer only if policy grants reciprocal eligibility; may report/respond under policy | Versioned eligibility source, one-per-relation rule, anti-sybil/retaliation, moderation/appeal; never proof of verified transaction | `POLICY_GATED` |
| SH-ACT-052 | moderate report/content/account and access evidence | No admin command; affected participant gets safe notice/appeal/export-delete route where applicable | Same | `AUTHZ-ADMIN`; purpose-bound read/mutation/export/hold, minimum data, expiry/step-up/audit; cannot alter participant commercial truth | `ADMIN_GATED` |

#### `SH-ACT-050` lifecycle subcommands

Each subcommand below is separately authorized and tested even though the exact total counts the shared workspace-lifecycle resource contract once.

| Subcommand | Exact actor | Available state/time | Version, conflict, notice, and consequence |
|---|---|---|---|
| withdraw current proposal | participant who authored the current `draft`, `proposed`, or `revised` version | before mutual acknowledgement and before server expiry | Exact expected version and idempotency key; accept/acknowledge race has one commit; counterpart is notified only if the version was visible; result is `withdrawn`, with no external cancellation |
| decline current proposal | counterparty recipient of the current `proposed` or `revised` version | before mutual acknowledgement and before server expiry | Exact expected version; revise/acknowledge/decline race has one commit; proposer gets a minimal notice; result is `declined`, not a JNBK commercial ruling |
| expire current proposal | authenticated service principal only | current proposal `expiresAt` reached by server time while `draft`, `proposed`, or `revised` remains eligible | Compare-and-set job is idempotent; a concurrent participant command wins only if committed before expiry; both visible participants get minimal notice; result is `expired` and requires a new proposal/version |
| request or acknowledge workspace cancellation | either current participant for their own request; only the counterparty may acknowledge the other participant's request | `acknowledged`, `active`, `participant_reported_complete`, or `disputed`, subject to restriction policy | Each statement is attributed to its actor/version. A unilateral request remains visible; the policy-defined matching acknowledgement may derive `cancelled`. It never cancels an external contract, reverses money, or creates a refund |
| record closure | either current participant for self under `SH-ACT-049`; counterparty may agree or conflict | `active` or an already participant-reported outcome | Stores `participant_reported_complete` and actor/time/evidence only; no unqualified `completed` state. Closure is not an additional `SH-ACT-050` state mutation |
| archive workspace | either participant after `withdrawn`, `declined`, `expired`, `cancelled`, `participant_reported_complete`, `disputed`, `reported`, or `blocked`; scoped service/moderator only under retention/case policy | exact current terminal/restricted state and version | Ordinary collaboration becomes read-only while safety/export rights remain; counterpart receives only policy-approved notice; history is retained and no link/document/evidence is silently deleted |
| reopen workspace | both current participants where the relationship permits, or scoped support for an assigned case | `archived`, inside the approved reopen window, with no blocking moderation rule | New lifecycle epoch and terms version; fresh acknowledgement required; old offers, bids, schedule acknowledgements, links, reviews, or external reports never revive; notification is participant-minimal |

### Exact action total

`SHOP_ACTIONS_TOTAL = 52`.

The total is the number of distinct normative **action-family contracts** in section B, `SH-ACT-001` through `SH-ACT-052` inclusive. Paired inverses with the same actor/resource/control profile count once. A grouped lifecycle family counts once only because every unlike subcommand is separately defined by actor, availability, state/time, version/conflict, notification, and consequence in the adjacent table and is independently parameterized in tests. The count includes participant, seller, service, and scoped-admin contracts. It excludes page navigation/CTA labels, analytics events, historical fail-closed capabilities, and future JNBK-owned monetization.

## C. Workspace lifecycle and Shop projection

The shared [External Deal Workspace](../shared/external-deal-workspace.md) lifecycle is:

```text
draft
  -> proposed
  -> revised
  -> acknowledged
  -> active
  -> participant_reported_complete

draft/proposed/revised -> withdrawn | declined | expired
acknowledged/active/participant_reported_complete -> cancelled | disputed | reported | blocked | archived
archived -> reopened
```

`reported`, `blocked`, and `disputed` preserve participant attribution and may coexist with a retained commercial snapshot. No state is serialized or rendered as JNBK-confirmed `paid`, `funded`, `shipped`, `delivered`, `completed`, `refunded`, `escrowed`, or `protected`.

The Shop workspace must expose, through an actor-safe projection:

- immutable audit/reference ID and origin type (`direct`, `private_offer`, or `external_auction`);
- linked listing snapshot, participants, offer/bid history, agreed price reference, quantity, current revision, and acknowledgements;
- line items, discounts, participant-supplied delivery amount, seller-supplied tax amount, totals, and variances;
- user-arranged pickup/delivery notes;
- [external payment schedule](../shared/external-payment-schedule.md) with multiple private governed link entries under the [external payment link policy](../shared/external-payment-link-policy.md);
- messages, attachments/evidence, participant-supplied documents, [reference documents](../shared/reference-document-taxonomy.md), and version history;
- participant reports, conflicting statements, report/block, moderation/appeal projection, closure/archive/reopen, and [review eligibility](../shared/review-eligibility.md).

## D. Deterministic amount calculations

The client may preview, but the server recomputes and returns canonical values. Quantity is a canonical non-negative decimal with an allowlisted unit and bounded scale; money uses integer currency minor units with pinned currency metadata. Arbitrary-precision decimal arithmetic and `ROUND_HALF_UP` apply identically on web, mobile, API, and PDF export.

```text
line_amount_minor = ROUND_HALF_UP_TO_MINOR_UNIT(unit_amount_minor * quantity)
line_item_subtotal_minor = sum(line_amount_minor)
discount_amount_minor = participant-entered fixed amount
  or ROUND_HALF_UP_TO_MINOR_UNIT(line_item_subtotal_minor * discount_rate_basis_points / 10000)
reference_total_minor = line_item_subtotal_minor - discount_amount_minor
  + participant_supplied_delivery_amount_minor + seller_supplied_tax_amount_minor
deposit_total_minor = sum(current active DEPOSIT entries)
installment_total_minor = sum(current active INSTALLMENT entries)
milestone_reference_total_minor = sum(current active MILESTONE_REFERENCE entries)
active_scheduled_amount_minor = sum(current entries not waived or cancelled)
participant_mutually_acknowledged_amount_minor = sum(current entries in mutually_acknowledged)
remaining_scheduled_amount_minor = max(
  0,
  active_scheduled_amount_minor - participant_mutually_acknowledged_amount_minor
)
```

Quantity, unit amount, discount, delivery, tax, deposit, installment, and milestone-reference labels preserve who supplied them. Deposits/installments/milestone-style entries allocate the reference total and are not added to it again. A deposit or installment is external schedule terminology, not a JNBK-held balance, credit, financing, escrow, or BNPL product. A schedule/reference-total variance is displayed; JNBK does not silently force equality. Changing a calculation input creates a new version and invalidates affected acknowledgements. The UI says **Participant-mutually-acknowledged amount** and **Remaining scheduled amount**, never **amount paid** or **balance due**.

Every amount display and export states **Calculated from participant-entered terms. Not verified by JNBK.** JNBK does not calculate, certify, or advise on Saudi tax compliance. A seller-supplied tax amount remains seller-attributed.

## E. Documents and issuer truth

The Shop workspace supports these governed [document taxonomy](../shared/reference-document-taxonomy.md) projections:

- JNBK-generated non-tax references: External Deal Summary, External Payment Schedule, Amount Breakdown, Participant Acknowledgement, and Deal Closure Summary;
- participant-supplied: quotation, invoice, receipt, payment confirmation, delivery document, statement of work, and contract; and
- JNBK-owned transaction documents only in the separate monetization scope: JNBK receipt, JNBK invoice, and applicable JNBK credit/refund note.

A JNBK-generated peer reference includes participant attribution, issuer/truth class, immutable reference ID, version, generated timestamp, source timestamps, and disclaimer. It is not a tax invoice, receipt, proof of payment, escrow, proof of delivery, JNBK guarantee, or legal certification. PDF export reauthorizes the workspace, uses a governed renderer, sanitizes content/metadata, prevents remote fetches, embeds scan/issuer labels, records audit, and obeys retention/legal hold.

## F. Explicitly inactive or separate capabilities

| Capability | Classification | Required behavior |
|---|---|---|
| peer cart, Buy Now, checkout | `HISTORICAL_NOT_ACTIVE` | hidden/redirect to saved items or stable fail-closed response; no new mutation |
| buyer-to-seller NeoLeap/Al Rajhi or card payment | `HISTORICAL_NOT_ACTIVE` | no peer attempt/result/callback/ledger; external links do not become processor routes |
| authoritative peer order | `HISTORICAL_READ_ONLY` only for retained legacy records | persistent historical banner, exact participant/scoped-admin read, no mutation or relabeling |
| SmartShip/OTO/Fastlo quote/shipment/tracking/delivery | `HISTORICAL_NOT_ACTIVE` | no quote, label, create, refresh, webhook truth, or delivered state |
| peer return/refund execution | `HISTORICAL_NOT_ACTIVE` | report/moderation/evidence only; no money reversal or refund claim |
| seller wallet, earnings, payout, escrow, peer ledger | `HISTORICAL_NOT_ACTIVE` | no balance, hold, release, settlement, reconciliation, or protection |
| boosts, sponsored placement, advertising credits, subscriptions | `JNBK_OWNED_ONLY` | separate product/catalog/payment/entitlement/policy and truthful placement labels; never tied to peer price |

Historical mutation endpoints return a stable unavailable response (`404`, `409`, or `410` under migration policy) without resource-existence leakage and without calling a provider. Historical reads preserve original provenance.

## G. Release gates and links

Before public release, Saudi legal review is required for the External Deal, Offers, External Auction, External Payment Information, Review, Contact Information, Evidence and Retention, Prohibited Items, Paid Placement Disclosure, and Trust Badge Definitions policies. Exact retention periods remain open under `OD-019`; external schedule methods/thresholds under `OD-020`; document terminology and issuer/tax responsibility under `OD-021`; and payment-link participants/tiers/destinations/risk eligibility under `OD-022`. Seller verification tiers, review eligibility/windows, and JNBK-owned subscriptions/boosts also require their recorded approvals.

See [listing modes/lifecycle](listing-lifecycle.md), [structured offers and auctions](private-offers-and-auctions.md), [security, abuse, and privacy](security-abuse-privacy.md), [Shop test cases](test-cases.md), and [participant acknowledgements](../shared/participant-acknowledgements.md).
