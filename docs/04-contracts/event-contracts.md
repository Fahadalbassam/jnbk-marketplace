---
title: "Domain and Integration Event Contracts"
status: "G3 CONTRACT — IMPLEMENTATION NOT STARTED"
owner: "Domain Architecture / Messaging / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Event contracts

JNBK v2 events communicate committed state; they do not replace the database, authorize a caller, or create financial/logistics truth. Durable domain state is committed before an outbox event becomes eligible for Socket.IO, in-app notification, email, analytics, or a provider adapter.

Shop events describe discovery, proposals, communication, and participant-reported external-deal state. Services events describe discovery, proposals, collaboration, and participant-reported external-engagement state. Managed peer checkout, payment, shipping, refund, payout, escrow, and ledger events are `HISTORICAL_NOT_ACTIVE` and must not be registered.

## Durable envelope

Every durable event uses:

```json
{
  "eventId": "01J...",
  "name": "message.created",
  "version": 1,
  "occurredAt": "2026-07-24T12:00:00Z",
  "aggregate": {
    "type": "conversation",
    "id": "opaque-id",
    "version": 7
  },
  "actor": {
    "type": "user",
    "id": "internal-user-id"
  },
  "requestId": "01J...",
  "correlationId": "01J...",
  "causationId": "01J...",
  "visibility": "participants",
  "payload": {}
}
```

Rules:

- `eventId` is globally unique and immutable.
- `name` is semantic and version-independent; `version` versions the envelope payload.
- `occurredAt` is server commit time, not a client timestamp.
- Aggregate version is monotonically increasing for durable changes to that aggregate.
- Actor is server-derived and may be `user`, `service`, `admin`, or `system`; an admin event additionally records role/action/reason in restricted audit data, not broad event payloads.
- Correlation and causation IDs form a trace without embedding secrets.
- Visibility is one of `public`, `owner`, `participants`, `recipient`, `scoped_admin`, or `internal`.
- Payload is the minimum schema for the consumer. It is not a persistence snapshot and never includes credentials, raw PII, message bodies in general analytics events, private object keys, provider payloads, or hidden moderation/risk data.

## Commit, outbox, and delivery

1. Authorize, rate-limit, validate, and idempotently execute the command.
2. Commit the aggregate write, idempotency result, required audit record, and outbox record in one MongoDB transaction or an equivalent atomic/recoverable pattern approved before implementation.
3. A worker claims the outbox record with lease/CAS semantics.
4. Each consumer records or derives idempotent processing from `eventId`.
5. Successful delivery records consumer/channel outcome; failures retry with bounded exponential backoff and dead-letter/alert behavior.
6. Marking an outbox record dispatched never changes the underlying domain result.

Delivery is at least once. Consumers must tolerate duplicates. Ordering is guaranteed only per aggregate by committed aggregate version; there is no global order. A consumer detecting a version gap pauses that aggregate and recovers from the authoritative API/repository.

Outbox backlog or a provider outage may delay a notification but cannot roll back or falsely report a committed mutation. Email, push, and realtime are projections.

## First-slice durable registry

| Event name/version | Producer | Visibility | Minimum payload | Consumers |
|---|---|---|---|---|
| `profile.updated` v1 | profile service | `owner` | changed public field names, profile version | cache invalidation, owner realtime refresh, audit where sensitive |
| `intent.updated` v1 | intent service | `owner` | intent version | owner clients |
| `saved_resource.added` v1 | saved service | `owner` | `savedId`, `resourceRef` | owner clients |
| `saved_resource.removed` v1 | saved service | `owner` | `savedId`, `resourceRef` | owner clients |
| `conversation.created` v1 | conversation service | `participants` | `conversationId`, authorized context ref, participant user IDs for routing only | participant user rooms, in-app notifications |
| `conversation.state_changed` v1 | conversation service | `participants` | conversation ID, safe state, version | joined rooms, recovery feeds |
| `conversation.participant_removed` v1 | conversation service/moderation | `participants` plus `internal` security projection | conversation ID, removed user ID for routing, version | forced room leave, cache wipe, audit |
| `message.created` v1 | message service | `participants` | `messageId`, conversation ID, actor-safe message projection reference, version | conversation room, recipient notification |
| `message.read` v1 | message service | `participants` | conversation ID, reader public ref, through-message ID, version | conversation room |
| `notification.created` v1 | notification service | `recipient` | notification ID, recipient user ID for routing, privacy-safe type/preview | recipient user room; email later when approved |
| `notification.read` v1 | notification service | `recipient` | notification ID, read time, version | recipient clients |
| `security.session_revoked` v1 | identity/security service | `owner` plus `internal` | affected internal user/session reference, security version | disconnect matching sockets, cache wipe |
| `upload.intent_created` v1 | upload service | `owner`/`internal` | upload ID, purpose, parent ref, version | upload worker/owner status |
| `upload.object_received` v1 | upload service | `owner`/`internal` | upload ID, checksum, byte size, version | quarantine/scan worker |
| `upload.scan_requested` v1 | upload worker | `internal` | upload ID, object version/checksum, attempt, policy version | Cloudmersive adapter |
| `upload.scan_completed` v1 | scan adapter | `internal` | upload ID, decision class, scanner/policy version, version | governance decision worker |
| `upload.moderation_decided` v1 | moderation service/operator | `owner`/`internal` | upload ID, safe decision class, policy version, version | finalizer/owner status |
| `upload.finalized` v1 | upload service | owner/parent visibility | upload ID, purpose, parent ref, delivery class, version | authorized parent service, owner clients |
| `upload.rejected` v1 | upload service | `owner`/`internal` | upload ID, safe rejection category, version | owner status/security telemetry |
| `upload.deleted` v1 | retention/upload service | `internal` plus owner when product-visible | upload ID, deletion class, version | derivative/cache invalidation, audit |

Routing-only IDs remain inside trusted consumers and are projected out before public/client delivery.

## Realtime mapping

Only an explicit adapter maps durable events into the [Socket.IO registry](socketio-events.md). The adapter:

- reloads current recipient/participant authorization and the actor-safe DTO when necessary;
- omits recipients removed after the original commit;
- emits the durable `eventId` and aggregate version for deduplication/recovery;
- uses privacy-safe recipient projections;
- treats a Socket.IO acknowledgement as transport evidence only, never as domain read/accept/payment/completion evidence.

Typing and short-lived presence events are intentionally ephemeral, not outbox events. They carry no durable state and disappear on disconnect/TTL.

### Conversation machine delivery consumer

P5C2-PREQ registers `conversation_realtime_v1` over `socketio`, one canonical
`notifications` machine row per committed message/read audit event, keyed by
source event + consumer + conversation `recipientKey` + channel. No
`recipientUserId`, user Inbox state or notification read lifecycle is present.
Retention uses [OD-048](../03-features/shared/retention-policy.md#conversation-realtime-delivery-outbox-od-048).

The stored envelope uses the existing audit UUID and server timestamp.
`message.created` v1 orders by the updated conversation aggregate version.
`message.read` v1 orders by the updated `conversation_participant` aggregate
version for that reader; it does not falsely advance the conversation version.
Its reader projection is reconstructed from the participant/source authority.
The pointer payload is only conversation ID, message ID and sequence. Current
authorization and safe projection are reconstructed at delivery. The adapter
maps semantic names plus schema version to the existing `.v1` wire names.
No-op reads and idempotent replays create no new delivery event. Initial inquiry
messages use the same producer; `conversation.created` delivery remains deferred.

## Notification mapping

In-app notifications are durable recipient-owned records. Socket.IO, future push, and future email are delivery channels for a safe projection of those records.

- Channel payloads never embed sensitive report/evidence content, exact private terms, precise location, contact data, external payment destination, or a reusable signed URL.
- A notification contains an authorized resource reference, not authorization. Opening it rechecks current access.
- Rapid message/read/state events may be coalesced for channel delivery without dropping durable in-app truth.
- Resend is inactive during G3. FCM/APNs background push is deferred.

## Provider and worker events

Provider callbacks/results first enter a strict purpose-bound adapter. The adapter authenticates the sender or obtains the result over a server-authenticated channel, enforces body/timeout/replay constraints, stores only required normalized evidence, and emits a JNBK event. Raw provider payloads do not become domain events.

Cloudmersive results can affect only the matching quarantined upload/checksum/attempt and allowed transition. No provider event can activate a peer payment, shipping, refund, payout, or managed-order state.

## Evolution

- Additive optional payload fields require consumer compatibility proof.
- Removing/renaming a field, changing semantics/visibility, or changing an enum incompatibly increments `version`.
- Producers may dual-publish two versions only for a bounded migration with consumer inventory, metrics, rollback, and removal date.
- Unknown names/versions are quarantined or dead-lettered and alerted; they are never guessed.
- Event schemas, sample fixtures, redaction checks, and web/mobile/realtime projections are contract-tested.

## Required tests

Test aggregate/outbox atomicity; duplicate delivery; consumer crash before/after acknowledgement; out-of-order and version-gap recovery; dead-letter replay; recipient removed between commit and emit; session revocation fan-out; notification coalescing/privacy; event-schema downgrade/unknown version; request/correlation injection; payload redaction; provider replay/wrong-purpose result; upload checksum/attempt mismatch; mobile offline duplicate recovery; and attempted registration of historical managed peer-commerce events.

## P5D structured conversation activity

Offer lifecycle activity is an actual persisted canonical message with a strict
server-authored offer/revision/hash pointer. Domain mutation, audit, idempotency,
message and existing message.created outbox intent commit atomically. The exact
reference is reauthorized for HTTP and realtime projection. Draft preparation
has no transcript event. No separate offer/payment event family or retention
extension is registered; OD-048 remains limited to the existing message delivery
rows. See [managed offers](managed-service-offers.md).
