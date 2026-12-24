---
title: "JNBK Marketplace Capability Map vNext Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Product / Architecture / Security / Operations / Mobile"
last_reviewed: "2026-08-02"
---

# JNBK marketplace capability map

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This map is research only. It changes no runtime, canonical taxonomy, API,
database, UI, provider, deployment, or mobile behavior.

## Evidence baseline and legend

The repository baseline is `v2/main` at post-T2B1 commit
`b36c9a2bca3523a8c414967574880720f16ab462`. Current executable APIs are the
internal development auth-proof route plus account/`me` v1 routes. There is no
current Shop, Services, Admin, upload, payment, shipping, messaging, moderation,
or taxonomy-publication API.

`JNBKsa:` means the quarantined legacy Git tree at
`21b1d60e2ab772cad7df429f9a192b22d7c7c3db`; it is evidence only.
`pivot:` means `pivot/trust-discovery-platform` at
`a7436c65acbc75ee8783777d14f6421d71a85b4a`. No legacy surface is reusable as
backend authority.

| State | Meaning |
|---|---|
| `IMPLEMENTED` | Current source exists, but the label does not imply runtime/provider proof |
| `FIXTURE` | Development/presentation data or behavior only |
| `DOCUMENTED` | Product contract, schema, collection/index or design only |
| `MISSING` | No current operation backend |
| `QUARANTINED` | Legacy Git evidence only |

## Current and legacy inventory

### Shop inventory

| Concepts | Current state / paths | Legacy paths | Classification | Security state | Reusability | Recommendation |
|---|---|---|---|---|---|---|
| Fixed-price listings | `features/discovery-browse/shop-adapter.ts`; `app/[locale]/(public)/shop/`; Shop candidate data | `JNBKsa:app/dashboard/shop/listings/**`; `JNBKsa:app/api/me/shop/listings/**` | `FIXTURE/DOCUMENTED` | No owner/lifecycle/price authority | Browse presentation only | `REBUILD` backend |
| Private/public offers and counteroffers | Docs and collection/index names only | `JNBKsa:app/api/me/shop/listings/[id]/offers/**` | `DOCUMENTED/MISSING`; legacy `QUARANTINED` | No participant/expiry/CAS authority | Current contract only | `KEEP` external lane; `REBUILD` |
| Accepted-offer checkout | None; explicitly outside external-offer lane | `JNBKsa:app/api/shop/offers/[offerId]/checkout/route.ts` | `MISSING/QUARANTINED` | Would conflate non-binding acceptance and payment | None | `REJECT/DEFER` pending owner decision |
| Auctions, bidding, reserve, increments, anti-sniping, buy-now coexistence, winner/default | Docs and bid names only | `JNBKsa:app/api/auctions/[postId]/bid/route.ts` and related auction graph | `DOCUMENTED/MISSING`; legacy `QUARANTINED` | No server clock/order/risk/payment authority | Product concepts only | `DEFER`; `REBUILD` external lane if implemented |
| Cart | `features/discovery-cart/cart-store.ts` in-memory basket | `JNBKsa:app/api/shop/cart/**` | `FIXTURE/QUARANTINED` | No persistence, server ownership or stock truth | UI anatomy | `REBUILD` persistent cart |
| Checkout and promo codes | Approved docs; no routes | `JNBKsa:app/api/checkout/**` and promotion paths | `DOCUMENTED/MISSING` | No immutable totals/idempotent commit | None | `REBUILD` for managed fixed price |
| Shipping quotations | Approved OTO-only docs; no adapter | `JNBKsa:app/api/shop/checkout/grouped-quote/**`; SmartShip paths | `DOCUMENTED/MISSING` | No package/quote/provider binding | No backend reuse | `REBUILD` through OTO |
| Shipment create/track and pickup/drop-off/locker | Approved OTO boundary; no operations | `JNBKsa:app/api/providers/orders/[id]/ship/**`; SmartShip | `DOCUMENTED/MISSING` | No provider webhook/reconciliation/handoff truth | Historical evidence only | `REBUILD`; defer unproven pickup/PUDO/locker |
| Seller Order Hub | Docs only | Legacy provider/order dashboard pages | `DOCUMENTED/MISSING` | No seller-order projection authority | Presentation review | `REFINE` UI; `REBUILD` backend |
| Inventory, quantity, variants, condition | Quantity/aspects in candidate wizard; no SKU/inventory repository | Legacy listing/cart models | `DOCUMENTED/MISSING` | No stock ledger, hold, commit or variant snapshot | Candidate vocabulary only | `REBUILD` sellable-unit model |
| Brands/models | Candidate catalog/taxonomy bindings | Legacy taxonomy/catalog data | `DOCUMENTED` | Not authorization or verification | Validate and refine data model | `REFINE`; keep as facets/catalog |
| Bundles | No active model | Legacy listing/product assumptions | `MISSING/QUARANTINED` | Price/stock/return ambiguity | Concept only | `DEFER` until SKU/inventory works |
| Watchlists/favorites | Collection/index names or fixture affordance only | Legacy wishlist/favorite routes | `DOCUMENTED/MISSING` | No owner/privacy/deletion authority | UI patterns | `REBUILD` private saved references |
| Reviews | Shared eligibility specification; no evaluator | Legacy review routes/widgets | `DOCUMENTED/MISSING` | Fixture ratings cannot grant eligibility | Current policy architecture | `DEFER`, then `REBUILD` |
| Returns | Managed-Shop docs only | Legacy return/refund surfaces | `DOCUMENTED/MISSING` | No authorization/receipt/inspection truth | Contract concepts | `REBUILD` separate return case |
| Refunds | Manual-operation target docs; no route | `JNBKsa:app/api/admin/refunds/**` | `DOCUMENTED/MISSING` | No calculation/dual control/execution/reconciliation | No financial reuse | `REBUILD` manual case |
| Disputes | Docs/index names only | Legacy reports/disputes/admin | `DOCUMENTED/MISSING` | No assignment/evidence/appeal authority | Policy/presentation review | `REBUILD` cases |
| Seller stores | Public browse/profile presentation only | Legacy seller storefront/dashboard | `FIXTURE/DOCUMENTED` | No seller capability/listing projection | Presentation | `REFINE` UI; `REBUILD` backend |
| Seller analytics | Docs only | Legacy analytics dashboards | `DOCUMENTED/MISSING` | No metric definitions/privacy thresholds | Presentation only | `DEFER/REBUILD` |
| Messages | `components/ui/message.tsx` is only a primitive; conversation names only | `JNBKsa:app/api/chat/**` | `MISSING/QUARANTINED` | No membership/content/attachment privacy | UI primitive only | `REBUILD` |
| Notifications | Preferences route/repository only | Legacy notification routes | `IMPLEMENTED` preferences; delivery `MISSING` | No outbox/delivery/minimal payload | Keep preferences | `REBUILD` durable delivery |

### Services inventory

| Concepts | Current state / paths | Legacy paths | Classification | Security state | Reusability | Recommendation |
|---|---|---|---|---|---|---|
| Public Gigs, packages, package features, extras, service types | `lib/domain/services/gigs/**`, `lib/contracts/service-gig-commands.ts`, candidate schemas/tests | `JNBKsa:app/api/me/gigs/**` and gig wizards | Pure domain `IMPLEMENTED`; persistence `MISSING`; legacy `QUARANTINED` | Good validation/immutability; no actor/persistence/upload | Keep T2B1 domain | `KEEP`; integrate only via T2B2+ |
| Provider profiles | Generic profile plus fixture public profiles | Legacy provider profile/dashboard | `FIXTURE/PARTIAL` | No provider capability/public-private authority | Presentation | `REBUILD` provider projection |
| Skills | 700 mixed candidate records | Legacy skill/tag data | `DOCUMENTED` candidate | No active skills or provider evidence | Vocabulary evidence | `REFINE` into separated registries |
| Custom offers | Current product docs only | Legacy inbox/custom-offer routes | `DOCUMENTED/MISSING` | No version/expiry/participant authority | Contract concepts | `REBUILD` external-terms model |
| Client briefs and proposals | `docs/03-features/services/inquiries-briefs-proposals.md`; names only | Legacy brief/proposal routes | `DOCUMENTED/MISSING` | No visibility/invitation/decision authority | Current contracts | `REBUILD` |
| Inquiry/chat | Docs and UI primitives | `JNBKsa:app/api/chat/**` | `DOCUMENTED/MISSING` | No participant/content/rate control | Presentation only | `REBUILD` |
| Free consultations | Product concept only | Legacy consultation pages/routes | `MISSING/QUARANTINED` | No availability/anti-spam/meeting safety | UX research only | `DEFER`, then `REBUILD` |
| Paid consultations | No active payment or booking model | Legacy consultation/payment assumptions | `MISSING/QUARANTINED` | No Services money/refund/no-show truth | None | `DEFER` pending new product contract |
| Zoom/calls | Docs only; no token/calendar/webhook route | `JNBKsa:app/api/integrations/zoom/**` | `DOCUMENTED/MISSING` | No credential isolation/consent/recovery | Presentation only | `DEFER/REBUILD` |
| Milestones/checkpoints | Collaboration docs; no repository/route | Legacy funded service-order milestones | `DOCUMENTED/MISSING`; funded legacy `QUARANTINED` | Must not imply funding/release | Keep collaboration vocabulary | `REBUILD` checkpoints; `REJECT` funded reuse |
| Fixed projects | Pricing/engagement docs only | Legacy service orders | `DOCUMENTED/MISSING` | External terms only | Current contract | `REFINE/REBUILD` external workspace |
| Hourly work | Pricing reference docs only | Legacy time/payment routes | `DOCUMENTED/MISSING` | No verified time/billing truth | Concept only | `DEFER`, then participant time reports |
| Retainers/subscriptions | Pricing reference docs only | Legacy recurring order/payment assumptions | `DOCUMENTED/MISSING` | No recurring billing authority | External-terms concept | `DEFER` runtime; no money claim |
| Revisions/delivery/approval | Collaboration docs only | Legacy workroom/delivery routes | `DOCUMENTED/MISSING` | Participant statements, not verified completion | Current contracts | `REBUILD` workspace |
| Cancellation | Docs only | Legacy order cancellation | `DOCUMENTED/MISSING` | Must separate participant relationship from external money | Current contract concepts | `REBUILD` workspace state |
| Disputes/refunds | Reports policy; no case backend; Services refund is not active | Legacy dispute/refund routes | `DOCUMENTED/MISSING` | No authority over external money | Report concepts only | `REBUILD` trust cases; `REJECT` peer refunds |
| Reviews | Shared eligibility docs; no evaluator | Legacy review routes | `DOCUMENTED/MISSING` | No verified completion/order basis | Policy architecture | `DEFER`, then `REBUILD` |
| Portfolios | Fixture/profile docs only | Legacy portfolio pages/routes | `FIXTURE/DOCUMENTED` | No rights/consent/provenance authority | Presentation | `REBUILD` governed media/evidence |
| Provider availability | Docs only | `JNBKsa:app/api/providers/me/availability/route.ts` | `DOCUMENTED/MISSING` | No CAS/calendar/capacity authority | UX pattern | `REBUILD` |
| External-workspace handoff | Shared and Services contracts; names only | Legacy service-order/workroom | `DOCUMENTED/MISSING` | No participant/attribution/retention enforcement | Current contracts | `REBUILD` external workspace |

### Account/shared inventory

| Concepts | Current state / paths | Legacy paths | Classification | Security state | Reusability | Recommendation |
|---|---|---|---|---|---|---|
| Buyer/client and seller/provider identity | Exact principal in `lib/auth/**`; no domain grant evaluator | Legacy account type/role/navigation | `IMPLEMENTED/PARTIAL`; legacy `QUARANTINED` | Exact identity strong; capability absent | Keep v2 principal | `KEEP/REFINE` |
| Onboarding | Account state/provisioning foundations | Legacy onboarding refs | `PARTIAL` | No seller/provider readiness | Current foundation | `REBUILD` scoped readiness |
| Addresses | `app/api/v1/account/addresses/**`; address repository | Legacy shipping/address routes | `IMPLEMENTED` | Owner/version controls exist | Keep | `KEEP/REFINE` downstream snapshots |
| Payment methods | No active method vault | Legacy payment methods | `MISSING/QUARANTINED` | Avoid client/provider secrets | None | `DEFER/REBUILD` with payment contract |
| Payout/beneficiary data | SVC01A2 initial create in uncommitted code + repository | Legacy payout setup | Initial `NONE -> VERIFIED` implemented (uncommitted), runtime unproven; `A2_RUNTIME_ACTIVATION: BLOCKED_PENDING_INDEX_VERIFY` | Owner-scoped; `OWNER_ATTESTED_STRUCTURAL_V1`; `bankOwnershipVerified=false` | Keep bounded create | Index verify/runtime proof; A3 publication readiness and SVC01B replacement deferred |
| Verification | Account/phone readiness contracts; no general evidence vault | Legacy verification/badges | `PARTIAL/DOCUMENTED` | No broad trust claim | Keep fail-closed ideas | `REBUILD` typed evidence |
| Sessions/devices/security | Auth session/account security foundation | Legacy session/device pages | `PARTIAL` | No full inventory/revoke/step-up operation | Keep auth boundary | `REFINE/REBUILD` operations |
| Notifications | Preference route/repository | Legacy delivery system | Preferences `IMPLEMENTED`; delivery `MISSING` | No outbox or minimal delivery | Keep preferences | `REBUILD` delivery |
| Inbox | None | Legacy chat/inbox | `MISSING/QUARANTINED` | No participant authority | UI review only | `REBUILD` |
| Favorites/watchlists | Names/fixtures only | Legacy wishlist/favorites | `DOCUMENTED/MISSING` | No owner/privacy lifecycle | UI pattern | `REBUILD` |
| Orders | Managed-Shop docs only | Legacy Order Hub | `DOCUMENTED/MISSING` | No authoritative order | Presentation review | `REBUILD` |
| Service engagements | Shared contracts only | Legacy service orders/workroom | `DOCUMENTED/MISSING` | No participant attribution | Current contract | `REBUILD` external workspace |
| Privacy | Docs/policy concepts | Legacy account/privacy | `DOCUMENTED/PARTIAL` | No full cases/retention automation | Current principles | `REBUILD` privacy operations |
| Blocked users/reports/support | Docs and manifest names | Legacy block/report/support routes | `DOCUMENTED/MISSING` | No durable case/consistent cross-domain effect | Policy concepts | `REBUILD` |
| Settings | Account profile/preferences routes and dashboard pages | Legacy settings | `PARTIAL` | Owner-scoped current routes | Keep | `KEEP/REFINE` |
| Language and RTL/LTR | `lib/i18n/**`, localized routes/components | Legacy localized presentation | `IMPLEMENTED` | IDs remain locale-independent | Keep | `KEEP` |
| Mobile compatibility | Fixed fixture/contracts only; no live marketplace API | JNBKmobile reference docs | `FIXTURE/DOCUMENTED` | Client cannot authorize or infer truth | Repository abstraction | `KEEP` boundary; future shared API |

### Admin/operations inventory

| Concepts | Current state / paths | Legacy paths | Classification | Security state | Reusability | Recommendation |
|---|---|---|---|---|---|---|
| Listing/Gig moderation and user/provider controls | Docs/manifest names only | `JNBKsa:app/api/admin/gigs/**`, listings/users routes | `DOCUMENTED/MISSING`; legacy `QUARANTINED` | No staff evaluator/step-up/case | Table anatomy only | `REBUILD` dedicated boundary |
| Disputes, appeals, SLA queues | Docs/manifest names only | Legacy reports/flags/admin | `DOCUMENTED/MISSING` | No assignment/evidence/appeal/audit authority | Workflow concepts | `REBUILD` cases |
| Refunds, payouts/settlements, payments | Managed-Shop target docs only | `JNBKsa:app/api/admin/refunds/**`, seller-payouts, payments | `DOCUMENTED/MISSING` | No dual control/provider execution/reconciliation | No financial code reuse | `REBUILD` manual operations |
| Shipping | OTO-only target docs | Legacy OTO/SmartShip/admin recovery | `DOCUMENTED/MISSING` | No provider truth or recovery | No backend reuse | `REBUILD` OTO operations |
| Uploads/scanning | `lib/uploads/index.ts` explicitly deferred | Legacy uploads/evidence/R2/scanning | `MISSING/QUARANTINED` | No quarantine/scan/access/retention | Concepts only | `REBUILD` end-to-end |
| Audit events and risk flags | Collection/index contracts only | Legacy audit/flag routes | `DOCUMENTED/MISSING` | No writer, access policy or disposition | Schema ideas only | `REBUILD` |
| Feature flags | No governed runtime | Legacy flags/config | `MISSING/QUARANTINED` | Must not bypass product/release gates | None | `REBUILD` with approvals |
| Fee configuration | Docs only | Legacy fee/admin routes | `DOCUMENTED/MISSING` | No immutable version/calculation authority | None | `DEFER` |
| Taxonomy/release controls | Candidate validation/access code only | Legacy taxonomy admin | `DOCUMENTED/PARTIAL` | No author/reviewer/releaser operation | Keep validators | `REBUILD` governance tooling |
| Reconciliation | Dev auth script only; no finance/shipping reconciliation | Legacy provider reconciliation routes | `MISSING/QUARANTINED` | No provider evidence/cases | None | `REBUILD` |

## Proposed feature cards

The following cards use the exact capability-map fields. Repository/source
details are expanded in the domain architecture and source-register documents.

### Managed fixed-price Shop

- FEATURE_KEY: `shop.managed-fixed-price`
- DOMAIN: Shop
- CURRENT_STATE: Owner-approved target; fixture browse and in-memory cart; backend missing
- CURRENT_REPOSITORY_EVIDENCE: `docs/00-governance/product-contract.md`; `docs/03-features/shop/cart-checkout-payment.md`; `features/discovery-cart/cart-store.ts`
- LEGACY_EVIDENCE: `JNBKsa:app/api/checkout/**`, cart, payment, order and provider routes; quarantined
- EXTERNAL_PATTERN: Fixed-price marketplaces separate listing, variant, cart, payment, fulfillment, return and seller operations; see Shop official source register
- USER_VALUE: Authoritative physical-goods purchase and fulfillment
- ACTORS: Buyer, seller, payment/OTO services, support, finance and fulfillment staff
- LIFECYCLE: Listing through seller-grouped checkout, backend-confirmed payment, order, shipment, manual refund/settlement
- STATE_MACHINE: Separate listing, inventory, cart, checkout, payment, order, shipment, return, refund and settlement machines
- DATA_ROOTS: Listings, sellable units, inventory, carts, checkout sessions, payment attempts, orders, fulfillment groups, cases, outbox/audit
- OWNERSHIP/AUTHORIZATION: Exact principal; buyer cart/order; seller listing/order; provider/service identities; scoped staff grants
- IDEMPOTENCY/CAS: Required on cart mutation, hold, checkout, payment commit, shipment and cases
- PAYMENT_IMPACT: Backend provider truth only; browser/mobile return is UX-only
- SHIPPING/LOGISTICS_IMPACT: OTO-only for new shipments; immutable package/quote binding
- UPLOAD/MEDIA_IMPACT: Governed listing media and case evidence
- MODERATION/COMPLIANCE: Prohibited goods, seller/category eligibility, consumer and privacy policies
- ADMIN_OPERATIONS: Payment/shipping recovery, return/refund, settlement, moderation and reconciliation queues
- NOTIFICATIONS: Outbox-backed, localized, recipient-minimal order/exception events
- AUDIT_EVENTS: Every money, stock, shipment, case and privileged transition
- MOBILE_COMPATIBILITY: Same APIs; no provider calls or client-finalized truth
- DEPENDENCIES: Listing/SKU/inventory, providers, cases, evidence, capabilities and operations
- RISKS: Oversell, price race, forged payment, shipment drift, refund/settlement abuse
- RECOMMENDATION: `REBUILD` backend to approved contract; reuse presentation only
- PRIORITY: P0 for managed-Shop implementation program, not this research milestone
- IMPLEMENTATION_PHASE: Shop P1 after separately authorized engineering plan

### Offers and counteroffers

- FEATURE_KEY: `shop.external-offers`
- DOMAIN: Shop
- CURRENT_STATE: Documented external non-binding lane; no runtime
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/shop/private-offers-and-auctions.md`; collection/index names
- LEGACY_EVIDENCE: Legacy listing-offer and accepted-offer checkout routes; quarantined
- EXTERNAL_PATTERN: Offers have versioned terms, counters, expiry, withdrawal and distinct reservation/payment semantics
- USER_VALUE: Private negotiation without overstating a managed transaction
- ACTORS: Listing owner seller, eligible buyer, moderators/support
- LIFECYCLE: Draft, submitted, countered, accepted, declined, withdrawn, expired, superseded
- STATE_MACHINE: Accepted creates one external workspace reference only
- DATA_ROOTS: Offer thread, immutable revisions, listing snapshot, participants, audit/outbox
- OWNERSHIP/AUTHORIZATION: Exact listing owner/current recipient and participant visibility
- IDEMPOTENCY/CAS: Expected aggregate version and stable action key on every transition
- PAYMENT_IMPACT: None; no checkout, charge, obligation, refund or payout
- SHIPPING/LOGISTICS_IMPACT: Participant reference only; no JNBK shipment
- UPLOAD/MEDIA_IMPACT: Governed bounded attachments if later approved
- MODERATION/COMPLIANCE: Contact/payment-link policy, rate/risk, prohibited goods, reports/blocks
- ADMIN_OPERATIONS: Freeze/void content, investigate reports, preserve evidence; cannot force acceptance
- NOTIFICATIONS: Minimal new/revised/terminal status; omit terms and PII
- AUDIT_EVENTS: Revision, author/recipient, state/version, expiry and action result
- MOBILE_COMPATIBILITY: Server clock/actions; refetch on resume; no stale offline accept
- DEPENDENCIES: Listing authority, conversations, external workspace, moderation
- RISKS: Spam, coercion, hidden contacts, price probing, accidental commerce claims
- RECOMMENDATION: `KEEP` contract and `REBUILD` only as external lane
- PRIORITY: P2 after core managed fixed price and shared trust capabilities
- IMPLEMENTATION_PHASE: Separate owner-approved external-deal wave

### Auctions

- FEATURE_KEY: `shop.external-auctions`
- DOMAIN: Shop
- CURRENT_STATE: Documented non-binding proposal lane; no runtime
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/shop/private-offers-and-auctions.md`; bid manifest names
- LEGACY_EVIDENCE: Legacy auction/bid routes and sockets; quarantined
- EXTERNAL_PATTERN: Reserve, increment, proxy bidding, anti-sniping, buy-now and unpaid winner are separable policies
- USER_VALUE: Time-bounded price discovery if JNBK later confirms the lane
- ACTORS: Seller, eligible masked bidders, moderators/support
- LIFECYCLE: Scheduled, active, ended, provisional, seller-accepted/declined, reserve-not-met, cancelled/voided
- STATE_MACHINE: Seller acceptance creates external workspace; no winner checkout
- DATA_ROOTS: Auction config, immutable bids, server sequence, projection, risk holds, audit/outbox
- OWNERSHIP/AUTHORIZATION: Seller owns config; bidder eligibility per bid; moderator case for void
- IDEMPOTENCY/CAS: Atomic sequence/version and bid idempotency; authoritative server time
- PAYMENT_IMPACT: None; binding/payment/default behavior unauthorized
- SHIPPING/LOGISTICS_IMPACT: None beyond participant-authored external terms
- UPLOAD/MEDIA_IMPACT: Listing media only under governed pipeline
- MODERATION/COMPLIANCE: Bid manipulation, collusion, identity masking, prohibited goods, legal copy
- ADMIN_OPERATIONS: Freeze/void/recalculate from documented case; no sale creation
- NOTIFICATIONS: Outbid/extension/provisional/terminal minimal events
- AUDIT_EVENTS: Config, bid sequence, eligibility, extension, void and seller decision
- MOBILE_COMPATIBILITY: Realtime projection only; HTTP snapshot authoritative
- DEPENDENCIES: Listing, server clock, risk, realtime, workspace and operations
- RISKS: Races, shill bidding, reserve leakage, binding-language and payment confusion
- RECOMMENDATION: `DEFER`; `REBUILD` only after renewed owner/legal decision
- PRIORITY: P4
- IMPLEMENTATION_PHASE: Separate auction program, not managed Shop P1

### Accepted-offer managed checkout

- FEATURE_KEY: `shop.accepted-offer-checkout`
- DOMAIN: Shop
- CURRENT_STATE: Not authorized and not implemented
- CURRENT_REPOSITORY_EVIDENCE: Current external-offer contract explicitly denies checkout/reservation
- LEGACY_EVIDENCE: Legacy accepted-offer checkout route; quarantined
- EXTERNAL_PATTERN: Competitors vary on whether acceptance binds, reserves, or requires payment
- USER_VALUE: Potentially faster negotiated managed purchase, only if separately approved
- ACTORS: Buyer, seller, checkout/payment services, operations
- LIFECYCLE: Would require accepted revision -> frozen managed quote -> stock hold -> checkout -> payment/order
- STATE_MACHINE: Must be new conversion aggregate; cannot alter external-offer acceptance
- DATA_ROOTS: Conversion record, offer snapshot, SKU/hold, checkout and payment references
- OWNERSHIP/AUTHORIZATION: Exact participants plus current managed-listing eligibility
- IDEMPOTENCY/CAS: Atomic one-time conversion with offer/listing/inventory versions
- PAYMENT_IMPACT: Material new managed-money contract
- SHIPPING/LOGISTICS_IMPACT: Material managed fulfillment contract
- UPLOAD/MEDIA_IMPACT: Inherits listing/evidence governance
- MODERATION/COMPLIANCE: Consumer terms, expiry, price/stock fairness and cancellation
- ADMIN_OPERATIONS: Payment/order/hold recovery and disputes
- NOTIFICATIONS: Must distinguish accepted negotiation from payable checkout
- AUDIT_EVENTS: Conversion eligibility, snapshots, hold, expiry and outcomes
- MOBILE_COMPATIBILITY: New versioned flow; never infer conversion locally
- DEPENDENCIES: Entire managed fixed-price stack and new owner/legal decision
- RISKS: Double sale, stale terms, accidental binding claim and fund/stock loss
- RECOMMENDATION: `REJECT` for current model; `DEFER` future research
- PRIORITY: Not scheduled
- IMPLEMENTATION_PHASE: None without a new product contract

### Shop variants and inventory

- FEATURE_KEY: `shop.sellable-units-inventory`
- DOMAIN: Shop
- CURRENT_STATE: Candidate aspects/quantity only; backend missing
- CURRENT_REPOSITORY_EVIDENCE: Shop taxonomy/catalog/wizard candidates
- LEGACY_EVIDENCE: Legacy listing/cart models; quarantined
- EXTERNAL_PATTERN: Variant combinations carry SKU, price, quantity, media and visibility
- USER_VALUE: Accurate selection and stock for size/color/model-compatible goods
- ACTORS: Seller, buyer, checkout service, fulfillment and operations
- LIFECYCLE: SKU draft/active/paused/retired; inventory available/held/committed/released/adjusted
- STATE_MACHINE: Lease-based checkout holds, never cart reservation
- DATA_ROOTS: Sellable units, option values, stock ledger, holds, adjustments and snapshots
- OWNERSHIP/AUTHORIZATION: Listing owner changes; checkout service holds/commits; scoped ops adjusts
- IDEMPOTENCY/CAS: Required per stock change/hold/commit/release
- PAYMENT_IMPACT: Commit aligned with backend-confirmed payment/order protocol
- SHIPPING/LOGISTICS_IMPACT: Package facts and restrictions per SKU
- UPLOAD/MEDIA_IMPACT: Variant media references governed and owner-scoped
- MODERATION/COMPLIANCE: Safety, condition, compatibility, expiry and controlled-goods fields
- ADMIN_OPERATIONS: Stock correction, oversell and catalog/compatibility review
- NOTIFICATIONS: Seller low-stock and buyer-safe availability changes
- AUDIT_EVENTS: Every stock/variant mutation and correction
- MOBILE_COMPATIBILITY: Stable variant IDs/options; server availability authoritative
- DEPENDENCIES: Listing, taxonomy facets, checkout/order, OTO package validation
- RISKS: Oversell, phantom stock, incompatible item, stale cache and fulfillment mismatch
- RECOMMENDATION: `REBUILD`
- PRIORITY: P0 for managed-Shop backend
- IMPLEMENTATION_PHASE: Shop P1/P2

### Consultations

- FEATURE_KEY: `services.consultations`
- DOMAIN: Services
- CURRENT_STATE: Documented concept; booking/availability/meeting/payment runtime missing
- CURRENT_REPOSITORY_EVIDENCE: Services provider/call/workspace documents
- LEGACY_EVIDENCE: Legacy consultation and Zoom routes; quarantined
- EXTERNAL_PATTERN: Marketplaces separate availability, booking, requirements, payment, attendance, cancellation, summary and conversion
- USER_VALUE: Bounded expert discussion and optional path to a custom offer
- ACTORS: Client, eligible provider, meeting service, support/moderation
- LIFECYCLE: Free request/slot/book/start/end/cancel/reschedule; paid adds payment/no-show/refund gates
- STATE_MACHINE: Free and paid are separate; conversion creates a custom-offer draft
- DATA_ROOTS: Availability, booking, requirements, meeting reference, attendance statements, summary, case/audit
- OWNERSHIP/AUTHORIZATION: Exact client/provider; provider capability/category and slot authority
- IDEMPOTENCY/CAS: Slot CAS, booking/reschedule/cancel keys, webhook deduplication
- PAYMENT_IMPACT: Free has none; paid is deferred until new Services payment contract
- SHIPPING/LOGISTICS_IMPACT: None; on-site consultation would invoke location/safety gates
- UPLOAD/MEDIA_IMPACT: Requirements/summary files through governed upload; recording separately prohibited/gated
- MODERATION/COMPLIANCE: Regulated advice, minors, crisis, claims, anti-spam, consent and privacy
- ADMIN_OPERATIONS: Booking/meeting recovery, no-show/dispute and credential review
- NOTIFICATIONS: Minimal reminders/changes with safe meeting-link timing
- AUDIT_EVENTS: Availability version, slot, booking actions, meeting events and conversion
- MOBILE_COMPATIBILITY: Same server calendar/actions; refresh on resume; no local double booking
- DEPENDENCIES: Provider evidence, availability, meetings, messaging, cases; payment for paid lane
- RISKS: Double booking, token leakage, unlicensed advice, harassment and false attendance
- RECOMMENDATION: `DEFER`; free lane may precede paid after gates
- PRIORITY: S3 free, S6 paid
- IMPLEMENTATION_PHASE: Separate consultation waves

### Collaboration milestones

- FEATURE_KEY: `services.collaboration-milestones`
- DOMAIN: Services
- CURRENT_STATE: Documented as checkpoints; no runtime
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/services/requirements-milestones-deliverables.md`
- LEGACY_EVIDENCE: Legacy funded service-order milestones; quarantined
- EXTERNAL_PATTERN: Managed marketplaces connect milestones to funding/release; JNBK must not
- USER_VALUE: Structure scope, submissions, revisions and participant decisions
- ACTORS: Client, provider, support/moderation
- LIFECYCLE: Proposed, acknowledged, in-progress, submitted, revision-requested, approved, disputed, cancelled
- STATE_MACHINE: No `funded` or `released`; participant approval is not verified completion
- DATA_ROOTS: Workspace, checkpoints, deliverables, revisions, acknowledgements, evidence, audit/outbox
- OWNERSHIP/AUTHORIZATION: Exact workspace participants and current recipient/author
- IDEMPOTENCY/CAS: Expected versions and action keys for every transition
- PAYMENT_IMPACT: External reference only; no money truth
- SHIPPING/LOGISTICS_IMPACT: None
- UPLOAD/MEDIA_IMPACT: Governed deliverables/evidence with rights, scan and retention
- MODERATION/COMPLIANCE: Prohibited content, confidentiality, attribution and regulated deliverables
- ADMIN_OPERATIONS: Reports/evidence access; cannot approve work for participant
- NOTIFICATIONS: Participant-minimal checkpoint/submission/revision state
- AUDIT_EVENTS: Actor statements, versions, files and state conflicts
- MOBILE_COMPATIBILITY: Same API/action descriptors; safe file handling
- DEPENDENCIES: Workspace, uploads, messaging, acknowledgements and reports
- RISKS: Implying payment/completion, IP leakage and revision conflict
- RECOMMENDATION: `REBUILD` from current external-engagement contract
- PRIORITY: S2
- IMPLEMENTATION_PHASE: External workspace wave

### Services engagement models

- FEATURE_KEY: `services.engagement-models`
- DOMAIN: Services
- CURRENT_STATE: Fixed/hourly/daily/consultation/retainer/custom references documented; no managed money
- CURRENT_REPOSITORY_EVIDENCE: Services pricing, proposals and workspace documents
- LEGACY_EVIDENCE: Legacy service orders, funding, time and subscriptions; quarantined
- EXTERNAL_PATTERN: Fixed, hourly, milestone and recurring work have different caps, reports and control states
- USER_VALUE: Match scope and collaboration terms to the work
- ACTORS: Client, provider, support/moderation
- LIFECYCLE: Proposal terms -> accepted external engagement -> cycles/checkpoints/time reports -> participant closure
- STATE_MACHINE: Model-specific collaboration substates; all exclude paid/funded/released
- DATA_ROOTS: Terms snapshot, units/caps, periods, checkpoints, time reports, participant statements
- OWNERSHIP/AUTHORIZATION: Exact proposal/workspace participants and current version
- IDEMPOTENCY/CAS: Required on acceptance, period/checkpoint/time-report changes
- PAYMENT_IMPACT: Participant-authored price references only
- SHIPPING/LOGISTICS_IMPACT: None unless separately gated on-site service
- UPLOAD/MEDIA_IMPACT: Governed supporting/deliverable files
- MODERATION/COMPLIANCE: Misleading money/completion claims, labor/regulated scope and disputes
- ADMIN_OPERATIONS: Trust cases only; no external fund adjudication
- NOTIFICATIONS: Terms/cycle/checkpoint changes without private price in unsafe channels
- AUDIT_EVENTS: Terms versions, acknowledgements, reports and closure statements
- MOBILE_COMPATIBILITY: Server-calculated display; no client money truth
- DEPENDENCIES: Proposals, workspace, messaging, evidence and policy copy
- RISKS: Escrow/billing implication, stale terms and employment classification ambiguity
- RECOMMENDATION: `REFINE` model; `REBUILD` external workspace; reject legacy managed money
- PRIORITY: S2/S3
- IMPLEMENTATION_PHASE: External engagement waves

### Services custom offers

- FEATURE_KEY: `services.custom-offers`
- DOMAIN: Services
- CURRENT_STATE: Documented; runtime missing
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/services/inquiries-briefs-proposals.md`
- LEGACY_EVIDENCE: Legacy inbox/proposal/order routes; quarantined
- EXTERNAL_PATTERN: Personalized offers are versioned, expiring and withdrawable and may express several work forms
- USER_VALUE: Tailor a provider's scope to a client's inquiry
- ACTORS: Client, provider, moderator/support
- LIFECYCLE: Draft, submitted, countered/revised, accepted, declined, withdrawn, expired, superseded
- STATE_MACHINE: Acceptance creates one external engagement snapshot only
- DATA_ROOTS: Inquiry/conversation, immutable offer revisions, Gig reference, terms, audit/outbox
- OWNERSHIP/AUTHORIZATION: Participant thread; only current recipient acts on live revision
- IDEMPOTENCY/CAS: Expected version/action key; atomic accept-versus-withdraw/counter
- PAYMENT_IMPACT: None; price is an external reference
- SHIPPING/LOGISTICS_IMPACT: None; delivery mode may trigger on-site gate
- UPLOAD/MEDIA_IMPACT: Governed scope/reference attachments
- MODERATION/COMPLIANCE: Contact/payment-link leakage, prohibited service and regulated eligibility
- ADMIN_OPERATIONS: Report/freeze/appeal; cannot force commercial decision
- NOTIFICATIONS: Minimal new/revised/terminal event
- AUDIT_EVENTS: Full revision authorship, snapshots, expiry and decision
- MOBILE_COMPATIBILITY: Server time/actions; no stale accept
- DEPENDENCIES: Inquiry/messaging, Gig/provider readiness, workspace and compliance
- RISKS: Unsolicited spam, scope bait-and-switch and payment implication
- RECOMMENDATION: `REBUILD` from current contract
- PRIORITY: S2
- IMPLEMENTATION_PHASE: Proposal/workspace wave

### Services briefs and proposals

- FEATURE_KEY: `services.briefs-proposals`
- DOMAIN: Services
- CURRENT_STATE: Detailed product contract; no runtime
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/services/inquiries-briefs-proposals.md`; collection/index names
- LEGACY_EVIDENCE: Legacy brief/proposal API and dashboard; quarantined
- EXTERNAL_PATTERN: Structured brief, invitation/matching and provider proposal are separate private artifacts
- USER_VALUE: Let clients express needs and compare complete provider terms
- ACTORS: Client owner, invited/eligible providers, moderation/support
- LIFECYCLE: Brief draft/published/receiving/closed/expired/withdrawn; proposal draft/submitted/revised/accepted/terminal
- STATE_MACHINE: One accepted proposal creates one external workspace; multiple acceptance only if policy explicitly allows
- DATA_ROOTS: Brief, visibility/invitations, requirements, proposals/revisions, decisions, audit/outbox
- OWNERSHIP/AUTHORIZATION: Client owns brief; provider eligibility/category; private proposal visibility
- IDEMPOTENCY/CAS: Required on publish/invite/submit/revise/accept/close
- PAYMENT_IMPACT: External price references only
- SHIPPING/LOGISTICS_IMPACT: Delivery mode/location gates only
- UPLOAD/MEDIA_IMPACT: Governed briefs, samples and reference files
- MODERATION/COMPLIANCE: Spam, discrimination, academic integrity, regulated scope and PII
- ADMIN_OPERATIONS: Report/restrict/freeze with evidence and appeal
- NOTIFICATIONS: Invitation/proposal/decision minimal events
- AUDIT_EVENTS: Visibility, invite, revision, actor decision and policy versions
- MOBILE_COMPATIBILITY: Same API and actor-safe action descriptors
- DEPENDENCIES: Provider readiness, taxonomy/facets, messaging, uploads and workspace
- RISKS: Privacy leakage, mass solicitation, prohibited requests and stale acceptance
- RECOMMENDATION: `REBUILD` from current v2 contracts
- PRIORITY: S2
- IMPLEMENTATION_PHASE: Brief/proposal wave

### Reviews

- FEATURE_KEY: `shared.reviews`
- DOMAIN: Shared Shop/Services
- CURRENT_STATE: Eligibility architecture documented; no evaluator/runtime
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/shared/review-eligibility.md`; fixture ratings are non-authoritative
- LEGACY_EVIDENCE: Legacy review routes/widgets; quarantined
- EXTERNAL_PATTERN: Marketplaces tie review eligibility and metrics to specific interaction states and policies
- USER_VALUE: Accountable feedback with clear evidence limits
- ACTORS: Eligible participant, review subject, moderators/appeal reviewers
- LIFECYCLE: Eligibility grant -> draft -> published/held -> edited-window/removed/appealed
- STATE_MACHINE: Domain-specific grant; external Services completion remains participant-attributed
- DATA_ROOTS: Eligibility grant, review, response, moderation/appeal, metric projection, audit/outbox
- OWNERSHIP/AUTHORIZATION: Exact grant/author/subject; one review per policy subject
- IDEMPOTENCY/CAS: Grant consumption and publish/edit/moderate actions versioned/idempotent
- PAYMENT_IMPACT: Shop order may provide eligibility; review never changes payment
- SHIPPING/LOGISTICS_IMPACT: Delivery milestone may inform Shop eligibility only
- UPLOAD/MEDIA_IMPACT: Review media separately gated and scanned
- MODERATION/COMPLIANCE: Retaliation, fraud, extortion, PII, defamation and disclosure policy
- ADMIN_OPERATIONS: Moderation, evidence-preserving removal and independent appeal
- NOTIFICATIONS: Minimal eligibility/new response/moderation state
- AUDIT_EVENTS: Grant basis/version, authorship, edits, moderation and metric changes
- MOBILE_COMPATIBILITY: Same grant/action contract; no cached eligibility
- DEPENDENCIES: Orders/workspaces, policy, moderation, blocks and metrics governance
- RISKS: Fake reviews, coercion, unsupported verification and privacy harm
- RECOMMENDATION: `DEFER` until approved eligibility evidence, then `REBUILD`
- PRIORITY: P2/S3
- IMPLEMENTATION_PHASE: Shared trust wave

### Disputes

- FEATURE_KEY: `shared.disputes`
- DOMAIN: Shared, with Shop and Services projections
- CURRENT_STATE: Documented concepts/manifest names; no durable case operation
- CURRENT_REPOSITORY_EVIDENCE: Shop/Services dispute/security docs and shared workspace contracts
- LEGACY_EVIDENCE: Legacy report/dispute/admin routes; quarantined
- EXTERNAL_PATTERN: Issue intake, evidence, participant response, escalation and remedy are distinct phases
- USER_VALUE: Structured safety and commerce issue handling
- ACTORS: Participants, support, moderator, finance/fulfillment specialists, appeal reviewer
- LIFECYCLE: Intake, triaged, assigned, investigating, decision, execution/reconciliation if applicable, closed/appealed
- STATE_MACHINE: Shared case links domain machines but never replaces payment/shipment/refund truth
- DATA_ROOTS: Case, claims, evidence, timeline, assignment, decisions, appeal, audit/outbox
- OWNERSHIP/AUTHORIZATION: Participant-safe access; assigned/scoped staff; conflicts/protected targets
- IDEMPOTENCY/CAS: All statements, decisions and executions versioned/idempotent
- PAYMENT_IMPACT: Shop remedy may link refund case; Services cannot adjudicate external funds
- SHIPPING/LOGISTICS_IMPACT: Shop case may link shipment exception/return
- UPLOAD/MEDIA_IMPACT: Private governed evidence with purpose access
- MODERATION/COMPLIANCE: PII, legal hold, retaliation, fraud and regulator escalation
- ADMIN_OPERATIONS: Assignment, SLA, decision, execution link, reconciliation and appeal
- NOTIFICATIONS: Actor-safe case milestones only
- AUDIT_EVENTS: Every evidence access, state, assignment, reason and decision
- MOBILE_COMPATIBILITY: Safe case projection; secure uploads; no staff operations
- DEPENDENCIES: Cases/queues, uploads, capabilities, domain aggregates and retention
- RISKS: Wrong-domain remedy, evidence leakage, staff conflict and false promises
- RECOMMENDATION: `REBUILD`
- PRIORITY: P1 for managed Shop; S2 for Services trust
- IMPLEMENTATION_PHASE: Shared operations foundation

### Shop returns and refunds

- FEATURE_KEY: `shop.returns-refunds`
- DOMAIN: Shop
- CURRENT_STATE: Approved manual-operation target; no runtime
- CURRENT_REPOSITORY_EVIDENCE: `docs/03-features/shop/refunds-returns-disputes.md`; product contract
- LEGACY_EVIDENCE: Legacy returns/refunds/admin finance routes; quarantined
- EXTERNAL_PATTERN: Return authorization, shipping/receipt, inspection, escalation and monetary remedy are separate
- USER_VALUE: Governed resolution for non-delivery, damage, wrong item and policy-approved returns
- ACTORS: Buyer, seller, support, fulfillment and finance staff
- LIFECYCLE: Return requested/authorized/in-transit/received/inspected/resolved; refund opened/approved/executed/reconciled
- STATE_MACHINE: Return, refund, payment and settlement remain independent
- DATA_ROOTS: Return case, evidence, shipment reference, inspection, refund calculation/approval/execution/reconciliation
- OWNERSHIP/AUTHORIZATION: Order participants; scoped assigned staff; finance dual control
- IDEMPOTENCY/CAS: Required on every case/finance transition and provider operation
- PAYMENT_IMPACT: Manual JNBK refund only after approved case; backend evidence
- SHIPPING/LOGISTICS_IMPACT: Return method/label/receipt through approved provider capability
- UPLOAD/MEDIA_IMPACT: Private damage/item/evidence uploads
- MODERATION/COMPLIANCE: Consumer policy, prohibited evidence, fraud and privacy
- ADMIN_OPERATIONS: SLA, inspection decision, calculation, maker/checker, execution and reconciliation
- NOTIFICATIONS: Case milestones without sensitive evidence/payment details
- AUDIT_EVENTS: Evidence access, calculation inputs, approvals, execution and reconciliation
- MOBILE_COMPATIBILITY: Same case/API truth; photo upload governed; no refund inference
- DEPENDENCIES: Orders, payment, OTO/returns, cases, uploads, finance capabilities
- RISKS: Double refund, false receipt, evidence leakage and settlement mismatch
- RECOMMENDATION: `REBUILD` manual cases
- PRIORITY: P0/P1 managed-Shop dependency
- IMPLEMENTATION_PHASE: Managed Shop operations wave

### Provider availability

- FEATURE_KEY: `services.provider-availability`
- DOMAIN: Services
- CURRENT_STATE: Documented/fixture hints; no repository/API
- CURRENT_REPOSITORY_EVIDENCE: Provider profile/onboarding/call documents
- LEGACY_EVIDENCE: `JNBKsa:app/api/providers/me/availability/route.ts`
- EXTERNAL_PATTERN: Dated availability affects new work while existing commitments remain
- USER_VALUE: Set expectations and prevent unserviceable inquiries/bookings
- ACTORS: Provider, eligible client viewer, operations
- LIFECYCLE: Draft -> active windows -> unavailable/expired; bookings consume capacity, not the definition
- STATE_MACHINE: Versioned time zone/windows/blackouts/capacity; no ranking truth
- DATA_ROOTS: Availability policy, windows, blackouts, capacity and booking references
- OWNERSHIP/AUTHORIZATION: Provider manages own; system books; operations correct via case
- IDEMPOTENCY/CAS: Window mutation and slot booking require versions/action keys
- PAYMENT_IMPACT: None
- SHIPPING/LOGISTICS_IMPACT: On-site radius/location remains separate
- UPLOAD/MEDIA_IMPACT: None
- MODERATION/COMPLIANCE: Truthful display, anti-spam and regulated-hours constraints
- ADMIN_OPERATIONS: Booking conflict/support correction with audit
- NOTIFICATIONS: Upcoming unavailability and booking-change minimal events
- AUDIT_EVENTS: Window/capacity/booking changes
- MOBILE_COMPATIBILITY: Server time zone/availability; refresh before booking
- DEPENDENCIES: Provider readiness, calendar/booking and consultations
- RISKS: Double booking, stale time zone, oversubscription and misleading availability
- RECOMMENDATION: `REBUILD`
- PRIORITY: S3
- IMPLEMENTATION_PHASE: Consultation/availability wave

### Stores and public profiles

- FEATURE_KEY: `shared.public-commerce-profiles`
- DOMAIN: Shop seller stores and Services provider profiles
- CURRENT_STATE: Fixture/public presentation; backend authority incomplete
- CURRENT_REPOSITORY_EVIDENCE: Public provider routes/components, Shop/Services profile docs and generic profile repository
- LEGACY_EVIDENCE: Legacy seller/provider storefront/profile/portfolio pages
- EXTERNAL_PATTERN: Marketplace storefronts aggregate eligible inventory/services, policies, evidence and metrics as distinct signals
- USER_VALUE: Evaluate a seller/provider and discover their eligible offerings
- ACTORS: Public viewer, seller/provider owner, moderators
- LIFECYCLE: Draft -> review/ready -> public -> paused/restricted/archived
- STATE_MACHINE: Public projection depends on current capabilities, evidence and eligible content
- DATA_ROOTS: Profile/store, public projection, offerings, evidence labels, portfolio and metrics
- OWNERSHIP/AUTHORIZATION: Owner edits; public reads safe projection; moderators act via case
- IDEMPOTENCY/CAS: Versioned edits/publication and projection rebuilds
- PAYMENT_IMPACT: None; no financial trust claim
- SHIPPING/LOGISTICS_IMPACT: Seller fulfillment readiness is scoped and separately proven
- UPLOAD/MEDIA_IMPACT: Avatar/banner/portfolio media rights and scanning
- MODERATION/COMPLIANCE: Claims, credentials, impersonation, prohibited content and disclosure
- ADMIN_OPERATIONS: Evidence/profile/content review and restriction/appeal
- NOTIFICATIONS: Review/publication/restriction minimal events
- AUDIT_EVENTS: Owner changes, evidence labels, projection and moderation
- MOBILE_COMPATIBILITY: Same public DTO; stable IDs; no hidden evidence
- DEPENDENCIES: Capabilities, evidence, uploads, listings/Gigs and moderation
- RISKS: False verification, privacy leakage, stale credentials and metric gaming
- RECOMMENDATION: `REFINE` presentation; `REBUILD` authority/projection
- PRIORITY: P1/S1
- IMPLEMENTATION_PHASE: Domain onboarding/public profile waves

### Watchlists and favorites

- FEATURE_KEY: `shared.saved-items`
- DOMAIN: Shared Shop and Services
- CURRENT_STATE: Fixture/name only; durable backend missing
- CURRENT_REPOSITORY_EVIDENCE: Browse components and collection/index declarations
- LEGACY_EVIDENCE: Legacy wishlist/favorite routes
- EXTERNAL_PATTERN: Saved resources and seller-originated communications are distinct from reservation/purchase
- USER_VALUE: Privately revisit relevant listings, Gigs and providers
- ACTORS: Authenticated owner and notification service
- LIFECYCLE: Saved -> updated reference -> removed/target unavailable
- STATE_MACHINE: Idempotent save/delete; target visibility projected separately
- DATA_ROOTS: Saved resource, owner, domain/type/key, timestamps, preference and audit
- OWNERSHIP/AUTHORIZATION: Exact owner only; target safe visibility on read
- IDEMPOTENCY/CAS: Natural owner/resource uniqueness and stable mutation key
- PAYMENT_IMPACT: None; never reservation
- SHIPPING/LOGISTICS_IMPACT: None
- UPLOAD/MEDIA_IMPACT: None
- MODERATION/COMPLIANCE: Private data, blocks, deleted/restricted target handling
- ADMIN_OPERATIONS: Aggregate abuse investigation only; no routine content access
- NOTIFICATIONS: Opt-in, bounded, safe target changes; no private terms
- AUDIT_EVENTS: Save/remove and privileged access where applicable
- MOBILE_COMPATIBILITY: Sync through API; offline intent retries idempotently
- DEPENDENCIES: Exact principal, target projections, preferences and outbox
- RISKS: Privacy leakage, notification spam and false stock/availability implication
- RECOMMENDATION: `REBUILD` simple shared backend
- PRIORITY: P2/S2
- IMPLEMENTATION_PHASE: Shared engagement wave

### Account capability structure

- FEATURE_KEY: `account.scoped-capabilities`
- DOMAIN: Shared identity/authorization
- CURRENT_STATE: Exact principal/account gates implemented; domain grant evaluator missing
- CURRENT_REPOSITORY_EVIDENCE: `lib/auth/**`, guarded account routes, and owner-scoped account repositories
- LEGACY_EVIDENCE: Legacy roles, account types and dashboard navigation; quarantined
- EXTERNAL_PATTERN: Marketplaces distinguish buyer/client, seller/provider readiness and staff authority rather than one UI role
- USER_VALUE: One account can safely use several marketplace capabilities
- ACTORS: Account holder, provisioning/evidence services, scoped staff
- LIFECYCLE: Grant pending/active/suspended/revoked/expired with readiness recomputation
- STATE_MACHINE: Identity -> account state -> scoped grant -> resource/state/compliance decision
- DATA_ROOTS: Capability definitions/grants, evidence/readiness, restrictions and decision audit
- OWNERSHIP/AUTHORIZATION: Server evaluator; never client/Auth0-role/route inference
- IDEMPOTENCY/CAS: Grant/revoke/review mutations versioned and audited
- PAYMENT_IMPACT: Gates high-risk Shop actions but does not create money truth
- SHIPPING/LOGISTICS_IMPACT: Gates seller/operations scope but not provider truth
- UPLOAD/MEDIA_IMPACT: Evidence access tied to purpose/scoped grant
- MODERATION/COMPLIANCE: Category/evidence/restriction and protected-target evaluation
- ADMIN_OPERATIONS: Provision, review, suspend, revoke and appeal with separation
- NOTIFICATIONS: Actor-safe grant/readiness/restriction state
- AUDIT_EVENTS: Every decision input/version/outcome and privileged access
- MOBILE_COMPATIBILITY: API action descriptors only; navigation never permission
- DEPENDENCIES: Exact principal, evidence vault, policy engine and audit
- RISKS: Privilege escalation, stale grants, broad badges and client-side inference
- RECOMMENDATION: `KEEP` identity foundation; `REBUILD` capability evaluator
- PRIORITY: P0 shared dependency
- IMPLEMENTATION_PHASE: Before any seller/provider/admin mutation backend

### Admin moderation and operations

- FEATURE_KEY: `admin.case-operations`
- DOMAIN: Admin/Operations
- CURRENT_STATE: Contracts/manifest names only; no admin app or API
- CURRENT_REPOSITORY_EVIDENCE: Shop/Services admin/security docs and index manifests
- LEGACY_EVIDENCE: Legacy admin listing/Gig/user/report/refund/payout/payment/shipping/upload routes
- EXTERNAL_PATTERN: Marketplace operations separate moderation, appeals, payment, fulfillment, remedy and analytics authority
- USER_VALUE: Safe, explainable recovery and policy enforcement
- ACTORS: Support, moderators, risk, finance, fulfillment, taxonomy reviewers and appeal reviewers
- LIFECYCLE: Intake -> triage -> assign -> investigate -> decide -> execute/reconcile -> close/appeal
- STATE_MACHINE: Shared case links but never replaces each domain truth machine
- DATA_ROOTS: Cases/queues, assignments, evidence access, decisions, approvals, executions, reconciliation, audit/outbox
- OWNERSHIP/AUTHORIZATION: Dedicated scoped/time-bounded staff grants, step-up, conflict/protected-target rules
- IDEMPOTENCY/CAS: Every state/action/side effect versioned and idempotent
- PAYMENT_IMPACT: Finance actions separate, dual-controlled and provider-reconciled
- SHIPPING/LOGISTICS_IMPACT: OTO recovery only for new Shop shipments
- UPLOAD/MEDIA_IMPACT: Private evidence quarantine/scan/reveal/download/retention
- MODERATION/COMPLIANCE: Policy/version, reason, proportional action, appeal and legal hold
- ADMIN_OPERATIONS: This is the operating foundation; no shortcut status edits
- NOTIFICATIONS: Actor-safe case/decision events; sensitive data omitted
- AUDIT_EVENTS: All staff access, decisions, approvals, execution and reconciliation
- MOBILE_COMPATIBILITY: No staff mobile scope proposed; user case projection shares API truth
- DEPENDENCIES: Staff identity, capability evaluator, cases, evidence, outbox and domain backends
- RISKS: Insider abuse, PII leakage, wrong-domain truth, untracked side effects and SLA theater
- RECOMMENDATION: `REBUILD` dedicated Admin/Ops boundary
- PRIORITY: P0 before managed commerce launch and regulated categories
- IMPLEMENTATION_PHASE: Operations foundation before domain execution waves

## Capability-map conclusion

The only implementation directly retained as a Services domain foundation is
the T2B1 pure Gig domain. Exact-principal/account foundations and current
taxonomy validators are also reusable. Presentation may be reviewed case by
case. All marketplace persistence, money, shipping, messaging, upload,
capability, moderation, case and release authority requires new v2 work under
separately authorized milestones. No legacy route is reactivated.
