# Managed Service offers and unpaid checkout — P5D

This finite provider-neutral boundary implements custom offers inside the
authorized Service inquiry. It does not implement payment, engagement execution,
delivery, refund, liability or settlement. The normal production policy registry
is empty; new commercial commands fail closed until separately approved policy
and deployment/index activation. See the P5D run and evidence.

## Authority and immutable terms

The aggregate uses canonical `offers` with `commerceDomain: services_managed`.
Every query is domain and actor scoped. A draft is visible only to its provider;
the intended client can read a sent revision after current conversation and
participant authorization. Foreign and absent offer/checkout IDs produce the
same safe not-found result. Private reads are `Cache-Control: no-store`.

All mutations reload the enabled/onboarded actor, current session and security
version inside a transaction. New create/edit/send/revise/accept additionally
check the exact active published Service revision, both current participants,
provider capability/profile/public eligibility/phone/Agreement authority and
existing protected beneficiary readiness. The current mutable authority rows
are fenced by conditional writes in that transaction; a concurrent suspension
or publication change conflicts and revalidates. Internal `commerceFence`
counters never enter DTOs or commercial hashes. Agreement evidence and approved
content remain unchanged; append-only authority is evaluated at the existing
transaction read point.

Terms include title, scope, deliverables, exclusions, included revision count,
estimated work days, fulfillment mode, requirements definitions, expiry and
authored subtotal. Private requirement answers are excluded. Five fulfillment
modes remain represented; only `DIGITAL` currently has executable prerequisites.
Custom extras are an empty strict list until governed applicability exists.
The estimate explicitly means work duration, not a promised start date or an
engagement/delivery clock. All private free text uses the existing B1 validator.

Money uses the shared Service parser, explicit SAR/exponent 2 and decimal text.
Stored `amountMinor` is a bounded signed-int64 positive integer string; no
floating-point conversion is used. Sending freezes canonical terms with
offer/series/revision, exact Service/publication and actor binding, source,
schema, pricing/retention/policy versions and a canonical SHA-256 content hash.
Clients cannot replace identity, source, price or hash through action input.

## Transition contract

| Command          | Actor and prior state                                            | Result                                                                 |
| ---------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Create           | Current provider in eligible inquiry                             | New private `draft`, version 1                                         |
| Edit             | Provider, exact draft version                                    | New draft version; no sent terms changed                               |
| Send             | Provider, exact draft version, valid expiry/source/policy        | Frozen `sent`; real structured message                                 |
| Withdraw         | Provider, actionable `sent`                                      | Terminal `withdrawn`; structured activity                              |
| Decline          | Intended client, actionable `sent`                               | Terminal `declined`; structured activity                               |
| Revise           | Provider, unaccepted sent/withdrawn/declined/effectively expired | New private draft in the same series                                   |
| Send replacement | Provider, new draft and unaccepted predecessor                   | New frozen sent revision; actionable predecessor atomically superseded |
| Accept           | Intended client, exact actionable version/hash before expiry     | Terminal `accepted`, one frozen unpaid checkout                        |
| Expiry           | Server time at or beyond sent terms expiry                       | Effective `expired`; new acceptance denied                             |

Private revision creation does not withdraw the old sent offer. Sending the
replacement is the atomic supersession boundary. Accepted and superseded
revisions cannot be revised or edited. Multiple independently authored offers
per conversation are allowed; there is no conversation-wide offer uniqueness.
Mongo command-time expiry predicates supplement application checks; browser
countdowns and TTL cleanup are never acceptance authority.

Acceptance, checkout creation/binding, audits, idempotency, structured message
and its existing outbox intent commit together. Unique series/revision and
checkout offer/revision indexes plus transaction CAS prevent incompatible
winners. Same-key replay reauthorizes and returns the original result. A new-key
duplicate acceptance with the original sent version/hash converges on the same
checkout under current policy. Different payload under the same key conflicts.
Expired/cancelled checkout does not reactivate its accepted offer.

## HTTP and DTO contract

All paths below have `/api/v1` prefix. Mutations require browser Origin/CSRF,
current authentication, strict bounded JSON, `Idempotency-Key`, persistent
shared abuse limits, scoped authority and transactional evidence. Maximum JSON
is 128 KiB, depth 5, 256 nodes, 20 array entries and 4,000 characters per string.
No status PATCH, socket offer mutation or upload channel exists.

| Path                                    | Methods and payload                                      |
| --------------------------------------- | -------------------------------------------------------- |
| `/conversations/:conversationId/offers` | GET bounded history with opaque cursor; POST `{ terms }` |
| `/service-offers/:offerId`              | GET authorized current revision projection               |
| `/service-offers/:offerId/edit`         | POST `{ expectedVersion, terms }`                        |
| `/service-offers/:offerId/send`         | POST `{ expectedVersion, snapshotHash: null }`           |
| `/service-offers/:offerId/withdraw`     | POST exact `{ expectedVersion, snapshotHash }`           |
| `/service-offers/:offerId/revise`       | POST exact `{ expectedVersion, snapshotHash }`           |
| `/service-offers/:offerId/decline`      | POST exact `{ expectedVersion, snapshotHash }`           |
| `/service-offers/:offerId/accept`       | POST exact `{ expectedVersion, snapshotHash }`           |
| `/checkout-sessions/:sessionId`         | GET intended-client-owned summary                        |
| `/checkout-sessions/:sessionId/cancel`  | POST exact checkout `{ expectedVersion, snapshotHash }`  |

`ManagedOfferV1`, `ManagedOfferPageV1`, `ManagedOfferCommandResultV1` and
`ManagedCheckoutV1` have strict runtime serialization schemas in
`lib/contracts/services/managed-offer-v1.ts`. Safe public source/provider labels,
terms, state and capabilities are projected; no internal user/session IDs,
beneficiary details, audit/idempotency rows or storage metadata are disclosed.
Only the intended client receives checkout navigation identity.

## Structured Inbox activity

The optional strict `MessageV1.structuredReference` has discriminator
`managed_service_offer`, exact offer ID/revision/hash and activity action.
Only the trusted application append path authors it. Ordinary `POST /messages`
and socket message commands reject that input; JSON in message text has no
commercial effect. Reading and realtime projection reauthorize the exact
referenced aggregate; unavailable references degrade to safe generic activity.
Cards load the aggregate projection and keep immutable revision facts distinct
from current capabilities. Rail previews contain only New offer/Offer updated.

Each lifecycle activity is a real canonical message with its existing sequence,
unread behavior and `message.created` delivery intent. OD-048 applies only to
that machine delivery row under its existing 30-day rule. No new offer event
family and no ephemeral terms payload are introduced. Draft creation/edit and
private revision preparation create no conversation activity.

The actual `/{locale}/dashboard/messages` experience uses installed shadcn/Base
UI Card, Badge, Button, Field/Input/Textarea, Select, Dialog/AlertDialog,
Separator, Empty and Spinner within MessageScroller/Message/Bubble. The
conversation-level controller survives responsive shell changes and message
refreshes. Draft form state and immutable pending HTTP commands live in memory.
An uncertain result offers explicit same-key/body retry; it does not auto-send.
The client never stores private terms in localStorage. Ordinary upload controls
remain absent. Server capabilities govern presentation; routes remain authority.

## Checkout, retention and activation

`checkout_sessions` stores the accepted snapshot and initially has state
`draft` (unpaid), with effective expiry and terminal cancellation. There is no
payment attempt, `payment_pending`, captured state, liability, or active
engagement. The client page is
`/{locale}/dashboard/services/checkout/:sessionId`; it shows the authored
subtotal, unavailable platform fees/tax/payable total and unavailable payment.
It has no Pay button. Cancellation is not a refund and cannot reopen the offer.

Typed policy supplies validity, pricing/category/mode applicability, offer and
checkout lifetimes, and separate offer/checkout/audit/idempotency retention.
Missing, unknown, expired or environment-inapplicable policy denies before
commercial writes. No production durations, fee rates, tax, checkout floor,
shipping allocation, revision deadline, effective date or owner decision is
invented. The process-owned TEST seam requires the exact disposable Mongo
client capability, nonproduction process and validated synthetic policy;
request, role or environment flags alone cannot install it.

Four domain-partial TTL indexes use `retention.purgeAfter` and require
`retention.legalHold: false`; legacy rows and held evidence are excluded.
Repositories also enforce retention on reads, so TTL lag does not extend
authority. Retry policy duration cannot exceed either offer or checkout
retention. Each completed command also caps its actual purge date at the
persisted offer and any bound checkout purge dates; later duplicate acceptance
or cancellation cannot extend retry evidence beyond those records. A held
record with a past planned horizon remains readable but cannot authorize a new
retry record. Legal-hold administration is a separate
governed workflow, not a browser option.

Production activation requires approved applicable policy versions, exact
index inventory/application/verification (including replacement of the legacy
listing-offer uniqueness with its listing-only partial filter), deployment,
provider readiness and separate ingress/load/backup evidence. This run applies
indexes only to owned disposable local replica sets. Rollback disables new
commands by leaving policy unavailable and preserves accepted snapshots/audits;
it must not drop indexes or commercial evidence as an automatic rollback.
P5E adds the [general fixed/package checkout boundary](general-service-checkout.md)
through the shared session read/cancel adapter and localized presentation. Its
explicit v2 wrapper leaves the original v1 DTO, document and accepted hash
unchanged. Pending checkout cancellation now retains only its bounded exact
command references/key in sessionStorage for explicit recovery across reloads.
Offer draft terms remain memory-only.

Full Services V1, physical/session prerequisites,
payment/provider execution, delivery, refunds and settlement remain separate.
