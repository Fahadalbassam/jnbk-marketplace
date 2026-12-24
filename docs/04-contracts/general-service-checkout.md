# General Service selection and unpaid checkout — P5E

P5E extends the canonical managed Service checkout boundary to fixed-price
publications and the actual one-to-three published packages, with governed
extras. The result is an immutable unpaid checkout, not payment or work start.
The production policy registry is empty. Only the exact owned disposable TEST
Mongo client can install validated synthetic authority for proof. Environment,
request fields, roles and ordinary database connections cannot enable it.

## Source, selection and preparation

The active immutable V2 publication supplies the stable package ID, tier, title,
description, exact money, revisions, feature values, extras and selected buyer
requirement definitions. Mutable replacement draft content is not a price or
selection source. The opaque source token hashes service ID, publication ID,
revision and publication hash. Both preparation and creation compare it against
current authority. Changed publication requires an explicit current selection;
there is no nearest-package substitution or use of listing starting price.

`GET /api/v1/services/:serviceId/checkout-selection` accepts exactly one
`sourceToken`, one `packageId` and up to twenty unique repeated `extraKey`
parameters; total URL length is at most 8,000. The response is authenticated,
private/no-store and contains authoritative terms or a safe unavailable state.
It does not create checkout, offer, conversation, commercial audit or command
records. Reads consume the existing persistent rate adapter's authenticated
checkout budget of 120 requests/minute, shared across both read endpoints.

The public detail projection adds only a safe token, stable package identities,
optional revision/feature entitlements and frozen bilingual definitions. Old
projections without these optional fields remain readable. Absent descriptions
use explicit unavailable text; machine taxonomy keys are not invented labels.
For single/multi feature values the exact values remain frozen, while missing
source option descriptions are stated as unavailable. No mutable catalogue is
used to retranslate a historical selection.

## Money, extras and fulfillment authority

P5G adds [versioned fulfillment authority](service-fulfillment-v1.md). New
direct snapshots use schema 3 inside the unchanged schema-2 document container;
historical P5D/P5E snapshots retain their exact hashes. The publication's saved
V1 intent now selects the matching fulfillment policy rule. Historical unmodeled
publications retain only the existing exact DIGITAL policy compatibility path.

Exactly one package is selected. Each extra is an optional boolean selection,
at most once, with no quantity multiplier. The selection digest sorts extra
keys; presentation follows frozen display order. A typed rule must match the
exact bundle, taxonomy, gig-schema, brief-schema and availability artifacts,
category, service type and package mode. Its extras allowlist binds tiers,
combination restrictions, count limits and zero-effect permission. Preparation
also returns the extra keys that can be added to the current selection; the UI
disables other choices until the next authoritative response.

The shared Service money parser uses the frozen source pricing version and
publication command/category/provider scope. Per-reference bounds remain
separate from checkout aggregate bounds. SAR/exponent 2 and canonical integer
minor units use bigint for arithmetic and exact formatting. Base and each extra
are independently validated; subtotal is their exact sum and must satisfy
signed-int64 and the explicit checkout policy minimum/maximum. No fees, tax or
payable total are inferred. A zero-effect extra requires both source and
checkout authority plus applicable source pricing rules; current publication
authoring does not admit it merely because an optional schema flag exists.

Only an explicitly `DIGITAL` rule is executable. Fixed-unit, remote sessions,
onsite, physical shipment and hybrid prerequisites remain unavailable. The
typed delivery rule adds nonnegative selected-extra days to package days and
enforces an aggregate maximum. This is estimated work duration, not a date,
priority acceleration, work start, revision deadline or delivery clock.

## Shared transaction and immutable evidence

`POST /api/v1/checkout-sessions` accepts only `{ serviceId, sourceToken,
packageId, extraKeys, intentId }`. UUID intent and command key are minted for an
explicit action. The existing strict JSON, current account/session/security,
Origin/CSRF, persistent commercial abuse limits and transaction engine apply.
Client price, provider, snapshot, requirements answers, state, quantity,
retention and financial fields are rejected.

The new source adapter stores `commerceDomain: services_managed`,
`schemaVersion: 2`, `sourceKind: publication` in `checkout_sessions`. Its
immutable hashed snapshot binds server-derived buyer/provider/source identity,
publication revision/hash/token, full release references, source governing
policy versions, selected package/features/revisions, individual extra money
and delivery effects, requirements definitions, subtotal, estimate semantics,
checkout/retention versions and server creation time. No entire publication or
unrestricted provider/account evidence is copied. Intent and evidence horizons
are stored with the session; commercial snapshot remains unchanged on cancel.

Current buyer/session, provider account/profile/restrictions/capabilities,
phone, Agreement, beneficiary and active publication authority are evaluated
with the buyer as command actor. Shared CAS fences serialize mutable authority
changes. Append-only Agreement versions/acceptances retain P5D's transaction
read-point contract; fencing an old Agreement row cannot serialize insertion
of a new registry version. Registry activation and any future revocation writer
require their separately governed activation/serialization workflow.

Authority fences, checkout insertion, minimal audit and completed idempotency
result commit together, or none do. No fake offer/conversation, Inbox activity,
notification, realtime event or outbox intent is needed by direct creation.

## Intent, ownership, cancellation and retention

The command identity is actor + operation + idempotency-key fingerprint. Its
digest is the strict normalized request. Same identity/body returns the
original retained result, even after source/policy drift. Changed body conflicts.
Actor + explicit intent is unique across command keys: matching selection
converges on the existing session without reactivation, while changed selection
conflicts. New explicit intents permit independent identical repeat purchases.

The browser stores only bounded selection references/intent/key/body in
sessionStorage before sending. Storage failure prevents transmission. Lost
responses retain that exact command across reloads, with explicit retry and no
automatic resubmission. A successful creation retains the reference through
navigation; the summary's explicit new-selection action clears it. Cancellation
similarly retains its exact session/version/hash/key across reloads.

`GET /api/v1/checkout-sessions/:sessionId` and POST `/:sessionId/cancel` are
shared owner-scoped adapters. Direct read depends on current owner authority,
not continued provider/publication eligibility. Foreign and absent IDs return
the same safe not-found result. Read projects source/provider labels and frozen
terms, effective state, version and dates; internal bindings, policies, audit,
beneficiary and retention evidence stay private.

Stored states are `draft` and terminal `cancelled`; `expired` is effective
server-time state. Cancellation requires exact version/hash, a draft before
expiry, current owner and matching usable policy. Mongo CAS also checks the
database clock. No mutation changes frozen terms. Cancellation is not a refund.

Existing managed checkout/audit/idempotency retention classes are reused with
separate typed durations. Checkout retention covers action lifetime; retry
covers action lifetime but cannot exceed checkout retention; audit covers
checkout retention. Frozen retry/audit horizons keep different-key convergence
bounded after policy drift. Command purge never exceeds underlying checkout
evidence. A hold preserves evidence but does not extend action/retry horizons.
TTL lag cannot extend repository authority. After evidence is lawfully purged,
deduplication cannot be promised; no permanent tombstone authority is invented.

## P5D and index compatibility

P5D schema-1 records have no sourceKind; the original parser, accepted snapshot,
hash, offer/revision uniqueness, command results and cancellation still apply.
The old GET response remains `ManagedCheckoutV1`. `?representation=2` explicitly
returns `{ schemaVersion: 2, sourceKind: custom_offer, checkout: ManagedCheckoutV1 }`;
direct sessions return the publication variant of `ManagedCheckoutV2`.
Both variants use the existing localized checkout page and transaction engine.
P5D records are never backfilled or rehashed for presentation.

`uq_managed_checkout_offer_revision` keeps its existing unique key and adds
`offerId: { $type: string }` to the managed-domain predicate, preserving all
legacy P5D records while excluding direct documents. New
`uq_managed_checkout_publication_intent` is unique on domain/client/intent and
partial on domain + sourceKind publication. Existing owner read and hold-aware
TTL indexes serve both. Mixed actual direct/P5D records are required proof.

Production apply is not performed. A separately authorized activation must
inventory existing names/options and duplicates, stop new commercial writers,
replace the offer/revision index predicate under controlled maintenance,
create the intent index, and verify both exact definitions and duplicate
rejection before enabling writes. Do not run createIndex over a conflicting
same-name definition and assume it changed. Backups, ingress and operational
load evidence remain separate activation gates.

Rollback disables new direct commands by withholding policy and preserves the
shared compatibility readers, immutable snapshots, audit/idempotency evidence
and mixed indexes. Do not drop commercial data or indexes or automatically
revert to code unable to read already-created direct sessions. P5D activation
retains its own existing policy and operations gates.

## Finite boundary and evidence

Production policy approval/registration, aggregate and extra/delivery rules,
retention/effective dates, index activation and deployment remain closed.
Fees, tax, total due, payment attempts/capture, ledger/liability/refund/settlement,
requirements answers, engagement, shipping and paid-work clocks are absent.
Briefs and milestones keep their recorded status; P5E does not complete Services
V1, Shop or the financial core.

The P5E run note
records the exact candidate, failures, disposable Mongo/browser evidence,
visual review, regression and final-source gates. This is internal code/proof
review, not external security certification or production readiness.
