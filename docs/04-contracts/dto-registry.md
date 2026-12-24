---
title: "DTO Registry"
status: "PARTIALLY IMPLEMENTED - W1, M2B1, M2B3A AND P5C2A WEB SUBSET ACTIVE"
owner: "API / Domain Architecture / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-09-11"
---

# DTO registry

This registry is the allowlist boundary between JNBK v2 transports and domain/persistence models. A DTO name and version identify a schema with strict request parsing and projection-specific output. Web HTTP, mobile HTTP, Socket.IO, and background recovery use the same registered shapes.

No DTO contains MongoDB operators/internal `_id` representation, passwords, tokens, cookies, Auth0 raw claims, session secrets, capability/role source records, risk scores, moderation notes, raw provider payloads, R2 bucket/object keys, scan-provider secrets, or PII not required by that projection.

The dedicated P5C2A `POST /api/v1/socket-ticket` response is an explicit
credential issuance exception, like the existing CSRF issuance boundary:
no-store `{ ticket, expiresInSeconds: 60 }` inside the ordinary API envelope.
It contains no domain authorization. It must never be merged into business
DTOs, event bodies, storage, URLs or logs. Implemented `RoomCommandV1`,
`RoomAckV1` and `RealtimeEventV1` schemas live in
`lib/contracts/realtime/socket-v1.ts`; their exact registered web subset,
reader-version scope and safe message projection are specified in
[Socket.IO events](socketio-events.md#implemented-p5c2a-subset).

## Shared scalar contracts

| Type | Contract |
|---|---|
| `OpaqueId` | 1–128 URL-safe characters; treated as opaque; no client semantic parsing |
| `Version` | positive integer used for optimistic concurrency |
| `UtcTimestamp` | RFC 3339 UTC string |
| `Locale` | supported BCP 47 value, initially `ar-SA` or `en` |
| `Cursor` | opaque, integrity-protected, projection/query-bound token |
| `IdempotencyKey` | 16–128 URL-safe characters, transported in `Idempotency-Key` unless an event schema names `clientEventId` |
| `ResourceRef` | `{ "type": one of "listing", "service", or "provider", "id": OpaqueId }` |
| `PublicActorRef` | `{ "userId": OpaqueId, "displayName": string, "avatarUrl": string or null }` with policy-approved public fields only |
| `MoneyReference` | `{ "amount": decimal-string, "currency": ISO-4217 }`; participant-authored communication only, never JNBK payment truth |

Strings have route-specific maximum code-point and byte limits, are normalized under the named field policy, and reject prohibited control/bidi characters. Clients cannot supply fields marked server-derived.

## Identity, profile, and intent DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `MeResponseV1` | output | `userId`, `displayName`, `avatarUrl`, `locale`, `accountState`, `capabilityHints[]`, `profileVersion`, `securityVersion`; hints are non-authoritative |
| `PrivateProfileResponseV1` | output | `displayName`, `bio`, `avatarUrl`, `locale`, masked contact summaries, `createdAt`, `updatedAt`, `version`; owner identity is derived server-side and not serialized |
| `PublicProfileResponseV1` | output | `displayName`, `bio`, `avatarUrl`, policy-approved trust signals with definition/version; no internal user ID, email, phone, private evidence, or internal status |
| `ProfilePatchRequestV1` | input | `expectedVersion`, and explicit optional `displayName`, `bio`, `locale`, `avatarUploadId`; unknown fields rejected |
| `IntentResponseV1` | output | `shopModes[]`, `serviceModes[]`, `locale`, `version`, `updatedAt` |
| `IntentPutRequestV1` | input | `expectedVersion`, `shopModes[]`, `serviceModes[]`, `locale`; enum/array limits apply |

Profile email, phone, password, identity link, role, capability, verification evidence, and account state cannot be mass-assigned through `ProfilePatchRequestV1`.

## W1 account and security DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `CredentialMethodSummaryV1` | output | `credentialMethod` (`password`, `google`, `apple`, `microsoft`, `passkey`, `federated`, `unknown`), `canUsePasswordLogin`, `canAddPasswordLogin`; no Auth0 subject, issuer, tokens, or raw claims |
| `AddressV1` | output | opaque `addressId`, `purpose` (`buyer_destination`, `seller_origin`), policy-approved fields, `version`, timestamps |
| `AddressCreateRequestV1` | input | `purpose`, allowlisted address fields; server derives owner |
| `AddressPatchRequestV1` | input | `expectedVersion`, allowlisted fields only |
| `SettlementBeneficiaryV1` | output | opaque `beneficiaryId`, masked IBAN last four, bank display name, verification status, `version` |
| `SettlementBeneficiaryCreateRequestV1` | input | allowlisted beneficiary fields; step-up and phone readiness gates apply server-side |
| `NotificationPreferencesV1` | output | owner-scoped channel/category toggles, `version` |
| `NotificationPreferencesPatchRequestV1` | input | `expectedVersion`, allowlisted preference fields |

## Managed Shop DTOs (proposed)

| DTO | Direction | Allowed fields |
|---|---|---|
| `CartV1` | output | `cartId`, seller-grouped line items, `version` |
| `CheckoutSessionV1` | output | `sessionId`, fulfillment groups, snapshots, state, `version` |
| `PaymentAttemptV1` | output | `attemptId`, `orderId`, state; no secrets |
| `OrderSummaryV1` / `OrderDetailV1` | output | authoritative order fields; immutable line snapshots |
| `ShippingQuoteV1` | output | OTO-normalized quote options |
| `ShipmentTrackingV1` | output | tracking events; no raw OTO payload |
| `RefundCaseSummaryV1` | output | case ID, state, safe amounts |
| `SettlementCaseSummaryV1` | output | case ID, state, masked beneficiary reference |

Mobile consumes the same DTOs. No raw Mongo documents, provider payloads, secrets, full IBAN, or hidden admin metadata.

## Discovery and public resource DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `DiscoveryQueryV1` | input | M2B1 exact keys: required `kind:"listing"`; optional `locale:"en"\|"ar-SA"`, `sort:"newest"`, opaque `cursor`, and canonical integer `limit` from 1 through 50; defaults are `en`, `newest`, and 20 |
| `DiscoveryPageV1` | output | top-level `data: ListingCardV1[]`; standard `meta` plus `page:{nextCursor:string\|null,hasMore:boolean}`; no total, offset, page number, or query echo |
| `ListingCardV1` | output | exact M2B1 fields: `listingId`, localized `title`, safe-integer `amountMinor`, `currency:"SAR"`, `categoryKey`, canonical `condition`, `publishedAt`, `seller:{displayName,avatarUrl:null}`, and `thumbnail:null` |
| `ListingDetailV1` | output | exact M2B3A fields: `listingId`, localized `title`, localized `description`, safe-integer `amountMinor`, `currency:"SAR"`, `categoryKey`, canonical `condition`, `publishedAt`, `updatedAt`, positive safe-integer `version`, `seller:{displayName,avatarUrl:null}`, and deliberately empty `media:[]` |
| `ServiceCardV1` | output | `serviceId`, title, safe thumbnail, category, provider public summary, participant-authored starting-price display if applicable, public state |
| `ServiceDetailV1` | output | card fields plus sanitized description, approved deliverable/scope summary, provider public projection, external-engagement disclaimer, `version`, `updatedAt` |
| `ProviderCardV1` | output | `providerId`, display name, safe avatar, public categories/location granularity, approved trust-signal summaries |
| `ProviderDetailV1` | output | card fields plus sanitized bio/portfolio references, public services, approved trust-signal definitions; no private readiness evidence |

Public DTOs never expose private contact data unless a separately approved contact policy explicitly adds a versioned field. External amount, delivery, and completion claims are attributed to participants and labeled not verified by JNBK.

M2B1 Listing discovery is managed-JNBK-commerce authority, not an external-deal
projection. The public seller object intentionally has no internal user ID,
profile ID, handle, email, phone, location, role, capability, trust badge, or
rating. Listing media and seller avatar delivery are not yet governed for this
slice, so both public media fields are literal `null`. Category and condition
URL filters are not accepted until a published Shop taxonomy authority and
matching reviewed index plans exist. The stored condition identity is
`new | like_new | used | refurbished`; fixture values such as `handmade` and
`pre-owned` are not canonical persistence identities.

`amountMinor` is the Listing aggregate's base display-price amount in integer
minor SAR units. Clients format it for presentation. It is not a Checkout
total, payment instruction, inventory reservation, shipping quote, discount,
tax calculation, or proof of the price ultimately charged.

M2B3A activates the same anonymous projection at
`GET /api/v1/listings/:id`. Its only query key is optional `locale`, defaulting
to `en` and accepting only `en | ar-SA`; the lowercase UUIDv4 path ID is
strictly parsed. It reuses M2B1 structural Listing, published Shop taxonomy,
enabled seller-account, and exactly-one-active-profile authority. Unknown and
all private/ineligible Listing states return the same `RESOURCE_NOT_FOUND`
shape. Arbitrary attributes, inventory, quantity, variations, internal seller
identity, and private localized persistence objects are absent. `media` is an
empty array until governed public Listing media delivery exists; it is not a
placeholder or evidence that media was queried.

`DiscoveryPageV1.page.hasMore` means that the bounded structural Listing scan
has a continuation cursor. Live account/profile eligibility can remove every
card in that scanned window, so `data` may be empty while `hasMore` is true and
`nextCursor` is non-null. Web and mobile clients must follow the opaque cursor
until `hasMore` is false; they must not interpret an intermediate empty page as
end-of-results or substitute fixtures.

## Saved-resource DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `SavedResourceCreateV1` | input | `resource: ResourceRef` |
| `SavedResourceV1` | output | `savedId`, `resource`, current safe public card projection or `unavailable`, `createdAt` |
| `SavedResourcePageV1` | output | `items[]`, cursor metadata |
| `SavedResourceDeleteResultV1` | output | `savedId`, `removed: true`; identical safe result for an already-removed owner record |

The server derives `userId`. A save is not a cart, reservation, checkout, purchase intent, inventory hold, or payment instruction.

## Conversation and message DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `ConversationCreateRequestV1` | input | `context: ResourceRef`, optional `initialMessage`, `clientEventId`; no participant IDs |
| `ConversationSummaryV1` | output | `conversationId`, authorized context summary, actor-safe counterpart summary, safe last-message preview, unread count, `state`, `updatedAt`, `version` |
| `ConversationDetailV1` | output | summary fields plus current actor-visible participants and policy/disclaimer version |
| `ConversationPageV1` | output | summaries and cursor metadata |
| `MessageCreateRequestV1` | input | `conversationId`, `clientEventId`, `expectedConversationVersion`, `body`, bounded `attachmentUploadIds[]`; sender/time/state are server-derived |
| `MessageV1` | output | `messageId`, `conversationId`, `sender: PublicActorRef`, sanitized body, authorized governed attachments, `createdAt`, optional `editedAt`, actor-safe delivery state, `version` |
| `MessagePageV1` | output | messages in stable order and cursor metadata |
| `MessageAckV1` | output | `clientEventId`, `messageId`, `conversationId`, `eventId`, `committedAt`, `version`, `replayed` |
| `ReadReceiptCommandV1` | input | `conversationId`, `throughMessageId`, `clientEventId` |

The server validates that every attachment belongs to the sender, purpose, and conversation and is deliverable. A payload cannot choose sender, recipient, room, moderation state, read count, or timestamps.

## Notification DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `NotificationV1` | output | `notificationId`, approved `type`, privacy-safe title/body, authorized `resourceRef`, `createdAt`, optional `readAt`, `version` |
| `NotificationPageV1` | output | notifications and cursor metadata |
| `NotificationReadRequestV1` | input | `expectedVersion` or idempotent desired state `read: true` |
| `NotificationReadResultV1` | output | `notificationId`, `readAt`, `version` |

Push/email previews are a stricter projection than `NotificationV1`; private terms, precise location, report/evidence detail, contact data, and payment-link data are excluded.

## Socket ticket and event DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `SocketTicketRequestV1` | web input | Empty JSON object; current web principal/session/client type are server-derived; no connection/user/session/audience override |
| `SocketTicketResponseV1` | web output | `ticket`, `expiresInSeconds: 60`; ordinary API envelope with `no-store` |
| `RoomCommandV1` | web input | `resourceType: "conversation"`, UUID `resourceId`, bounded `clientEventId`; used for join/leave, no raw room name |
| `RoomAckV1` | web output | `clientEventId` or null, accepted/rejected `status`, `requestId`, `serverTime`, authorized join `resourceVersion` or rejection `code`; durable commands additionally carry the original shared application `result` |
| Socket send/read envelope | web input | Strict `{ idempotencyKey, command }`; exact HTTP command schema; no actor, transport authority or policy bypass |
| Ephemeral set | web input | Strict conversation UUID and boolean `active`; typing/presence have no text, timestamp, duration or event ID |
| `EphemeralEventV1` | web output | Strict typing/presence discriminant, conversation UUID, public actor role/name/avatar, boolean `active`, server `expiresAt`; no durable event ID or internal identity |
| `RealtimeEventV1` | web output | Strict message-created or message-read discriminated envelope; exact source `eventId`, conversation ID, scoped resource version, source server time and currently authorized projection |
| P5C2A `server.error.v1` | web output | Generic `code`, `requestId`, `serverTime`; no raw payload or policy detail |
| `EventAckV1` | future mutation output | `clientEventId`, `status: "accepted" or "replayed"`, optional authorized `resourceVersion`, optional `eventId`; deferred in P5C2A |
| `EventErrorV1` | future mutation output | `clientEventId` when safe, stable error `code`, generic `message`, `requestId`, optional bounded `retryAfterSeconds`; broader command contract deferred |

Exact realtime envelopes and event-specific payloads are in [Socket.IO events](socketio-events.md).

## Upload DTOs

| DTO | Direction | Allowed fields |
|---|---|---|
| `UploadIntentRequestV1` | input | purpose enum, authorized parent reference, original display filename, declared MIME, byte size, SHA-256 checksum |
| `UploadIntentResponseV1` | output | `uploadId`, narrow upload method/URL or form fields, required headers, `expiresAt`, maximum bytes; never bucket/key |
| `UploadCompleteRequestV1` | input | `uploadId`, checksum, observed byte size, idempotency evidence |
| `UploadStatusV1` | output | `uploadId`, purpose, safe state enum, safe rejection category when appropriate, `createdAt`, `updatedAt`, optional retry guidance |
| `UploadReferenceV1` | output | `uploadId`, safe filename, safe content type, byte size, approved visibility, delivery endpoint/reference; never raw object key |
| `ServiceMediaOwnerV1` | output | owner-visible `mediaId`, ordered position, optional alt text, bounded readiness state, validated dimensions when available, and `displayReference: null`; never storage keys, URLs, hashes, manifests, governance/provider evidence, or audit internals |
| `ServiceMediaListResponseV1` | output | Service ID/version, zero-to-ten ordered `ServiceMediaOwnerV1` items, and computed pre-publication media readiness; it is not publication or delivery authority |
| `UploadDeliveryRequestV1` | input | `uploadId`, authorized parent context |

Scanner results, moderation notes, reviewer identity, internal object versions, and signed delivery URLs outside their short-lived response are not persisted in client DTOs.

## Event and error envelopes

Durable events use the [event contract](event-contracts.md). API errors use the [error-code registry](error-code-registry.md). DTO validation returns only the failing public field path and safe rule identifier; it does not echo secrets or unbounded user content.

## Schema governance

1. Every route/event names its input and output DTO version.
2. Runtime schemas and generated static types must come from one definition or a parity test.
3. Request schemas are strict; response schemas are serialization allowlists.
4. Additive output fields require compatibility review. Input fields are never accepted before server semantics and authorization are implemented.
5. Schema fixtures cover Arabic/English, RTL-safe text, Unicode normalization, maximum sizes, unknown keys, prototype/MongoDB operator keys, and redaction.
6. Contract tests run identically for web and mobile principals.

## Managed Service offer DTOs (P5D)

`ManagedOfferV1`, `ManagedOfferPageV1`, `ManagedOfferCommandResultV1`, and
`ManagedCheckoutV1` use strict runtime schemas in
`lib/contracts/services/managed-offer-v1.ts`. `MessageV1` adds only the optional
server-authored `managed_service_offer` reference; ordinary message input
rejects it. Provider drafts remain provider-only at the repository boundary.
See [managed offers](managed-service-offers.md) for routes, limits, safe fields,
current capabilities and immutable revision semantics.

## General Service checkout DTOs (P5E)

Strict schemas in `lib/contracts/services/managed-checkout-v2.ts` define
`PublicationSelectionV1` (service/token/package/unique extra keys),
`CreateCheckoutRequestV1` (selection plus opaque UUID intent),
`CheckoutPreparationV1` (frozen terms, available extra keys, safe availability),
`CheckoutCommandResultV1` (session/version/hash/replay) and `ManagedCheckoutV2`.
The latter discriminates publication terms from an unchanged `ManagedCheckoutV1`
custom-offer wrapper requested using `representation=2`. Legacy GETs keep their
original P5D shape. Safe public details add optional source token, stable
entitlements and frozen bilingual definitions. No internal actor/provider IDs,
requirements answers, beneficiary, audit, retention or policy evidence is
projected. See [general checkout](general-service-checkout.md).

## Managed Service requirements DTOs (P5F)

P5G adds optional safe fulfillment mode to public detail, a fulfillment status to
checkout preparation and schema-3 checkout read wrappers, and a V1 fulfillment
intent to owner draft content. Original P5D responses and P5E snapshot parsers
remain available. The [fulfillment contract](service-fulfillment-v1.md) specifies
the document/snapshot version distinction. Physical snapshots and future activation
inputs are internal only; no browser input or public/private-content projection
accepts them.

Strict schemas in `lib/contracts/services/managed-requirements-v2.ts` define
`RequirementsClientDto`, `RequirementsCommandResult`, frozen definition/answer
unions, and Start/Save/Submit/Amend/Withdraw requests. The client DTO contains only
its owned checkout/brief IDs, versions, readiness, frozen prompts/constraints,
private draft answers, latest submission reference/revision/hash/time, safe
capabilities, unavailable attachment status and notice/declaration evidence.
Actor IDs, source internals, storage, governance decisions, retention and audit
internals are excluded. Command results contain safe references only.

The seven private routes and exact limits are documented in
[managed requirements](managed-service-requirements.md). Checkout DTOs remain
unchanged; the checkout UI separately reads a private readiness projection.
No answers enter public, provider, Inbox, message, notification, email, financial
or realtime DTOs. All response paths retain private/no-store behavior.
