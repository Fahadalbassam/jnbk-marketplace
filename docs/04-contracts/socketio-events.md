---
title: "Socket.IO Event Contract"
status: "P5C2A FOUNDATION AND P5C2B WEB COMMANDS / EPHEMERA IMPLEMENTED"
owner: "Realtime / API / Security"
applies_to: "web, mobile, Socket.IO"
canonical: true
last_reviewed: "2026-09-11"
---

# Socket.IO events

Socket.IO is an authenticated delivery and command transport over the same JNBK application services used by HTTP. It is never the authorization source, durable database, global clock, financial truth, or offline recovery store.

## Implemented P5C2A subset

P5C2A owns browser delivery/recovery. P5C2B adds `message.send.v1`,
`message.read.v1`, `typing.set.v1` and `presence.set.v1` to the existing room
commands, with `typing.changed.v1` and `presence.changed.v1` outbound hints.
Delivery acknowledgements, notification/admin/commerce handlers and native
mobile bearer/device ticketing remain deferred. No deployment is implied.

The executable strict schemas are in `lib/contracts/realtime/socket-v1.ts`.
Durable envelopes are `{ idempotencyKey, command }`, where `command` is the
unchanged HTTP message/read request including `clientEventId`. The accepted
ACK's `result` is the shared application's committed message/read result;
replays recover original IDs and versions after current authorization.
Canonical actor, operation, HMAC key and normalized payload identity exclude
transport. A different payload conflicts. Room membership is deliberately not
command authority: HTTP and socket commands use the same participant-scoped
application authorization, transaction, attachment binding, audit and outbox.
Receiving a packet or ACK never advances read state. The Inbox uses visible
MessageScroller rows while the selected thread is visible and focused.

The browser retains one immutable in-memory pending command, selects HTTP
before emit for a valid message exceeding the socket cap, and uses volatile
socket emission with a five-second ACK deadline. An uncertain ACK permits a
sequential HTTP attempt using the identical key, event ID and payload. Further
uncertainty retains that command for explicit Retry; definitive rejection
does not fall back. Read recovery retains its original command identity.
No private draft, command or ticket is stored in localStorage.

Ephemeral sets are strict `{ conversationId, active }`; there is no client
duration, text or event ID. Changed packets contain `name`, conversation ID,
public actor `{ role, displayName, avatarUrl }`, `active` and server `expiresAt`.
Typing lasts eight seconds with a shared persistent 30/minute actor+conversation
budget. Presence means only **Connected to this conversation**, with a
30-second connection lease and ten-second visible-selection heartbeat. It
does not establish attention, reading, availability or commercial status.
Independent tabs contribute to the aggregate; leave, disconnect, background,
expiry and observed revocation remove contributions. No global status,
last-seen endpoint, history, business audit, message or outbox row is produced.
Ephemeral changes may be dropped; stale clients return to an empty/unknown
hint. Only current authorized counterparts in the exact joined conversation
receive the minimized projection. Restart discards all contributions.

Room commands contain only `resourceType: "conversation"`, a UUID `resourceId`
and a bounded `clientEventId`. Their acknowledgement contains `clientEventId`
(null for unparseable commands), accepted/rejected `status`, `requestId`,
`serverTime`, an authorized `resourceVersion` for a successful join, or a
generic rejection `code`. A nonmutating room acknowledgement invents no
durable event ID, business version increment or idempotency replay record.
Separate `room.joined.v1`/`room.left.v1` events are not registered in this phase.

Created/read envelopes contain `name`, the original durable audit `eventId`,
`conversationId`, `resourceVersion`, `versionScope` and `serverTime`.
`message.created.v1` carries the current authorized `MessageV1` projection and
uses conversation version scope. `message.read.v1` carries the public reader,
through-message ID/sequence and that reader participant's version; its scope
is `reader`, never the conversation version. Actor projections contain only
public role, display name and avatar; attachment links remain authenticated
canonical HTTP delivery routes. No raw actor/session/upload/storage identity
is copied into these wire DTOs.

Each recipient must still have a current enabled account, live bound session,
matching security version and readable participant authority at projection
time, and must have explicitly joined that conversation. The server-derived
user room alone receives no private message payload. Active, restricted and
archived conversation readability follows the existing HTTP policy; realtime
does not invent an additional restriction or relax HTTP authorization.

The transport body cap is 8 KiB UTF-8 and the complete envelope cap is 16 KiB.
An existing valid HTTP message that cannot fit produces only a generic recovery
signal to a currently authorized joined recipient. HTTP retrieves the full
message; source content is neither truncated nor rejected by this adapter.

The current web ticket route accepts an empty JSON object with the shared
browser mutation guard, exact Origin and CSRF. It returns `{ ticket,
expiresInSeconds: 60 }` inside the ordinary no-store API response envelope.
Current claims have `clientType: "web"` and a web-session UUID. Missing/null
Origin and mobile claims fail closed; the future mobile contract below grants
no exception to browser checks. Mongo `rate_limit_state` holds only keyed
nonce/claim/user/session bindings and explicit expiry, with atomic one-time
consume and cleanup at issue time plus 120 seconds.

The dedicated Mongo limits remain enforced even when a generic development
limiter toggle is off. Ticket attempts consume user and user-session budgets
of 10/minute and 60/hour, network 100/minute and 1,000/hour, plus a 10,000/hour
global budget. Room join/leave/probes share user, session and connection limits
of 30/minute, network 300/minute and global 3,000/minute. Handshakes add network
120/minute and global 3,000/minute budgets. Dependency failure denies access.
Current account/session/participant restrictions are authoritative; no new
adaptive risk engine, native client dimension or policy override is introduced.

The Inbox coalesces event-driven HTTP recovery, deduplicates 1,024 recent event
IDs and tracks at most 256 version scopes. Recovery follows the actual
ascending opaque message cursor, at most six pages per batch, with continued
batches when needed, at most 20 batches/minute and a 15-second request deadline.
There is no periodic HTTP polling loop. A mounted Inbox makes at most eight
connection attempts with fresh tickets and jittered backoff; after exhaustion
its ordinary HTTP actions remain usable until remount. Unmount aborts requests
and clears socket listeners/timers. Selection serializes leave/join, and an
uncertain leave closes the old connection before fresh authorization.

## Namespace and transport

- Namespace: `/v1`.
- Path: `/socket.io`.
- Production scheme: TLS only (`wss://`).
- Launch transport: WebSocket. Long-polling is disabled unless a later proxy/browser compatibility decision proves it necessary under the same origin, authentication, size, and rate controls.
- Event names end in `.v1`. Unknown names or versions return `EVENT_UNSUPPORTED` and are not guessed.
- Maximum decoded event envelope: 16 KiB. Message body maximum: 8 KiB UTF-8. At most five already-governed attachments per message. Lower domain limits may apply.

## Ticket contract

`POST /api/v1/socket-ticket` returns a signed, no-store, single-use ticket with:

| Claim | Contract |
|---|---|
| `iss` | configured JNBK internal socket-ticket issuer |
| `aud` | exact `jnbk.socket.v1` |
| `sub` | immutable internal `userId` |
| `sid` | current web-session or mobile-device-session ID |
| `clientType` | `web` or `mobile`, matching the authenticated request |
| `jti` | cryptographically random ticket ID |
| `securityVersion` | current account/session security version |
| `iat` / `exp` | server timestamps; 60-second lifetime and at most 5 seconds accepted clock skew |

The ticket contains no role, capability, participant list, resource, or room authorization. It is signed with a dedicated rotatable key/purpose distinct from web sessions.

The server stores only a hash/one-way nonce representation sufficient for atomic one-time consumption across nodes, expiring no later than two minutes after issue. Handshake atomically consumes `jti`; replay, wrong audience/client/session, expiry, revocation, security-version mismatch, or signature failure returns `SOCKET_TICKET_INVALID`. A failed/retried transport handshake uses a newly minted ticket.

Ticket minting is deliberately non-idempotent because the credential is short-lived and one-time: every successful HTTP response contains a new `jti`. If a client loses the response or cannot determine whether a handshake consumed it, it requests a fresh rate-limited ticket. Ticket minting never creates a durable business/domain mutation.

Web ticket minting requires the browser origin/CSRF contract. Mobile ticket minting requires its bearer and current device session; an `Origin` header grants nothing.

`RL-SOCKET-TICKET` has an initial maximum of 10 successful/attempted mints per minute and 60/hour per user+session/device, combined with normalized network, replay, risk, and global budgets. Denial issues no credential.

## Internal room names

Only the server constructs room names:

| Room | Membership |
|---|---|
| `user:{userId}` | automatically joined after a valid connection; only that current internal principal |
| `conversation:{conversationId}` | explicitly joined after current `conversation_participants` authorization |
| `admin:{scope}:{resourceId}` | only a dedicated admin connection with scoped role, current step-up where required, target/case policy, reason, and audit |

Clients submit typed resource IDs, never raw room names. A room name is not returned as an authorization artifact. Guessing it, receiving an old notification, or possessing an event ID grants no access.

User and conversation membership is removed promptly on logout, revocation, suspension, block where policy applies, participant removal, conversation restriction, or admin-role loss. Sensitive commands revalidate membership and resource state on every event; periodic/version-triggered checks close stale passive membership.

## Client-to-server registry

Each command carries `clientEventId`, uses a strict DTO, receives an acknowledgement, and applies the same domain service as HTTP.

| Event | Payload | Authorization/state | Persistence and rate |
|---|---|---|---|
| `room.join.v1` | `RoomJoinCommandV1` | current principal; `requireParticipant` for conversation; active/retained actor access | no domain mutation; max 30 joins/min/user+device/socket with probing controls |
| `room.leave.v1` | resource type/ID, `clientEventId` | current socket membership | removes local membership; bounded with joins |
| `message.send.v1` | strict `{ idempotencyKey, command: MessageCreateRequestV1 }` | current participant; active conversation; content/contact/attachment/state gates | shared HTTP/socket persistent chat and generic mutation budgets; commit before ACK |
| `message.read.v1` | strict `{ idempotencyKey, command: ReadReceiptCommandV1 }` | current participant; referenced message belongs to conversation and is actor-visible | shared budgets; monotonic persisted read position; actual viewing only |
| `typing.set.v1` | conversation ID and `active` boolean | current participant; joined active conversation and live presence lease | ephemeral TTL 8 seconds; max 30/min/user+conversation; no outbox |
| `presence.set.v1` | conversation ID and `active` boolean | current participant; joined active conversation | ephemeral 30-second lease; 10-second visible heartbeat; user 120/min, connection 20/min, network 1200/min |
| `delivery.ack.v1` | delivered durable `eventId`, `clientEventId` | event was addressed to this current user/session | transport cursor only, coalesced; max 120/min/session; never marks a message read |
| `notification.read.v1` | notification ID, desired `read=true`, `clientEventId` | recipient owner; retained notification | same idempotent service as HTTP; `RL-USER-MUTATION` |

Rejected, stale, unauthorized, malformed, or rate-limited commands produce no target notification, domain event, or partial state.

## Command acknowledgement

The following broader registry acknowledgement is a future contract. The
implemented P5C2B strict ACK carries the exact shared application `result`
described above; it does not fabricate a separate socket event identity.
The implemented nonmutating room acknowledgement is specified above:

```json
{
  "clientEventId": "client-generated-id",
  "status": "accepted",
  "eventId": "01J...",
  "resourceVersion": 7,
  "requestId": "01J...",
  "serverTime": "2026-07-24T12:00:00Z",
  "replayed": false
}
```

For an accepted idempotent replay, return the original safe IDs/version with `status: "replayed"` and `replayed: true`, after current authorization/disclosure checks. Errors use `EventErrorV1` and the [error-code registry](error-code-registry.md).

An acknowledgement means the server accepted or durably committed the named command as specified. It never means the counterparty saw a message, accepted terms, paid, received delivery, completed work, or obtained JNBK protection.

## Server-to-client registry

| Event | Audience | Payload |
|---|---|---|
| `room.joined.v1` | requesting connection | resource type/ID, authorized current version, server time |
| `room.left.v1` | requesting connection | resource type/ID, reason class when safe |
| `message.created.v1` | current conversation participants | durable event ID, aggregate version, `MessageV1` actor-safe projection |
| `message.read.v1` | current conversation participants | durable event ID, reader public ref, through-message ID, version |
| `typing.changed.v1` | current conversation participants except actor as configured | conversation ID, actor public ref, boolean, expiry; no durable event ID |
| `conversation.updated.v1` | current participants | durable event ID, safe state/context changes, version |
| `notification.created.v1` | recipient `user` room | durable event ID and privacy-safe `NotificationV1` |
| `notification.read.v1` | recipient `user` room | durable event ID, notification ID/read time/version |
| `room.revoked.v1` | affected connections | resource type/ID and generic reason; connection leaves immediately |
| `session.revoked.v1` | affected session/device connections | generic revocation instruction, then disconnect |
| `server.error.v1` | affected connection | stable code/request ID; no stack/provider/policy detail |

Before emit, the adapter uses the outbox event and current authorization to determine recipients and projection. Durable records commit before emit. Typing remains a future ephemeral resource contract and is not implemented in P5C2A.

## Delivery, ordering, reconnect, and offline recovery

- Durable delivery attempts may repeat; clients deduplicate by `eventId`. P5C2A uses bounded retries and does not promise an end-to-end client receipt. A completed local dispatch with no connected eligible recipient is valid; HTTP provides offline recovery.
- Aggregate `version` orders committed conversation/message/read/notification changes; no global ordering is promised.
- A gap, stale version, missed acknowledgement, app backgrounding, or reconnect triggers cursor-based HTTP recovery.
- Socket.IO connection recovery, if enabled later, is an optimization and never replaces participant reauthorization or HTTP recovery.
- Every reconnect requires a fresh single-use ticket and new room authorization. Reconnect does not reset limits, idempotency, membership, or sequence.
- `delivery.ack.v1` is optional transport evidence used for diagnostics/recovery cursors. It is separate from `message.read.v1`.
- Mobile background push through FCM/APNs is deferred. Offline clients receive persisted state through HTTP after reconnect.

## Privacy and product truth

- Only current conversation participants receive message content.
- User-room notification previews exclude private offer terms, precise location/contact information, reports/evidence, external payment destinations, and signed URLs.
- Room denials and errors do not reveal whether another user's resource exists.
- Admin rooms are never “join all”; each scope/target is authorized and audited.
- No event emits managed peer checkout, payment, shipment, refund, payout, escrow, or ledger truth.
- Participant-reported external payment/delivery/completion information remains attributed and carries the required “not verified by JNBK” semantics in its authorized UI projection.

## Required tests

Test forged/expired/replayed/wrong-audience ticket; atomic ticket consumption across nodes; web origin/CSRF and native origin spoofing; arbitrary room name/ID; nonparticipant and removed participant; revocation after connect; stale policy/security version; event schema smuggling/oversize/compression; actor/sender spoofing; duplicate `clientEventId` same/different payload; persistence/outbox failure before emit; duplicate/out-of-order emit; version-gap HTTP recovery; reconnect with consumed ticket; distributed rate evasion; typing leakage/TTL; delivery acknowledgement confused with read state; notification recipient/preview leakage; admin public-host/join-all attempt; and historical managed-event registration.
