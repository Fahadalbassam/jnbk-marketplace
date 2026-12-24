---
title: "Realtime and Chat Security"
status: "G3 CONTRACT — SECURITY AND RELEASE APPROVAL REQUIRED"
owner: "Security / Messaging"
applies_to: "web, mobile, Socket.IO"
canonical: true
last_reviewed: "2026-09-11"
---

# Realtime and chat security

Socket.IO is transport, never authorization, clock, ordering, or financial truth. HTTP and realtime resolve the same internal principal and the same listing, conversation, offer, auction, external workspace, schedule-entry, acknowledgement, attachment, report, block, and moderation policies.

P5C2A implements the [web delivery/recovery foundation](../04-contracts/socketio-events.md#implemented-p5c2a-subset). P5C2B adds thin message/read command adapters over the same HTTP application and bounded conversation typing/presence. Every command reloads current account/session/security-version and participant authority, consumes shared persistent budgets and preserves B1, attachment, state/version and idempotency rules. Ephemeral projections expose public counterpart role/name/avatar only, use volatile delivery and never write business history. Native mobile, admin and commerce socket handlers remain unregistered. The broader G3 requirements below remain future feature/release contracts. No adaptive risk system is invented here. Production ingress, load and operational rotation verification remain required before deployment.

## G3 launch security profile

The normative namespace/event/ticket DTO registry is [Socket.IO events](../04-contracts/socketio-events.md); the custom-server lifecycle is the [Socket.IO runtime contract](../06-engineering/socketio-runtime.md). The first slice uses namespace `/v1`, path `/socket.io`, TLS/WebSocket only, strict `.v1` event schemas, a 16 KiB decoded envelope cap, and compression disabled.

### Ticket and handshake

`POST /api/v1/socket-ticket` authenticates a current JNBK web session or mobile bearer plus device session, applies the canonical authorization/risk/rate boundary, and issues a dedicated signed ticket:

- exact audience `jnbk.socket.v1`;
- immutable internal subject;
- current web-session or mobile-device-session ID;
- `web`/`mobile` client type;
- current security version;
- random `jti`;
- 60-second lifetime with no more than five seconds clock skew.

Ticket `jti` is atomically consumed once using a hashed, TTL-backed replay record. A raw ticket is never logged or stored. It contains no role, capability, room, participant list, resource, or authorization result. Wrong issuer/audience/client/session/security version, expiry, revocation, malformed signature, or replay denies generically and creates no socket.

Cookie-authenticated web mint/handshake uses exact allowlisted host/origin and CSRF where applicable. Native mobile trust comes from bearer/device/ticket evidence, not `Origin` or CORS. A reconnect mints and consumes a new ticket.

### Room boundary

Only the server derives internal rooms:

| Internal room | Authorization |
|---|---|
| `user:{userId}` | joined after handshake only for that exact resolved principal; carries privacy-safe recipient notifications/revocation |
| `conversation:{conversationId}` | explicit typed join; current participant record, parent state, block/restriction and projection checks |
| `admin:{scope}:{resourceId}` | dedicated admin boundary, scoped internal role/action/target, step-up when required, reason and audited access; no implicit join-all |

Clients send `{resourceType, resourceId}`, never a room name. A ticket authenticates only the connection attempt. Room membership is rechecked for every sensitive command and removed on logout, session/device revocation, suspension, block where applicable, participant removal, resource restriction, security-version change, or admin-role loss.

### First-slice command controls

| Command | Required decision | Mutation/delivery rule |
|---|---|---|
| `room.join.v1` / `room.leave.v1` | principal and current resource participation | no domain mutation; joins capped at 30/min/user+device+socket and probing is monitored |
| `message.send.v1` | participant, active conversation/version, content/contact/attachment/risk policy | `clientEventId`, idempotency and `RL-CHAT`; commit message/outbox before acknowledgement/emit |
| `message.read.v1` | participant; referenced message belongs to authorized parent | monotonic persisted read position; coalesced/rate limited; not inferred from delivery |
| `typing.set.v1` | participant and active conversation | ephemeral, eight-second TTL, 30/min/user+conversation; no durable truth |
| `delivery.ack.v1` | durable event was addressed to this user/session | transport evidence only; never marks read/accepted/paid/completed |
| `notification.read.v1` | exact recipient owner | same idempotent application service as HTTP and `RL-USER-MUTATION` |

Every client command uses a strict schema, maximum size, client event ID, actor/resource derivation, current policy, and safe acknowledgement. A rejected, stale, unauthorized, malformed, or rate-limited command performs no partial transition and does not notify the target.

### Persistence, acknowledgement, and offline recovery

Durable aggregate, idempotency result, audit record, and outbox record commit before a server event emits. Delivery is at least once; clients deduplicate by durable `eventId` and order per aggregate `version`. There is no global event order.

The command acknowledgement reports accepted/replayed commit identity only. Server-event delivery acknowledgement is separate; message read is a distinct participant command. A gap, reconnect, stale version, background interval, or missed event recovers through cursor-based HTTP and current authorization. Push through FCM/APNs is deferred.

Limiter counters and replay protection do not reset across reconnects/sockets. The initial chat maximum is 20 weighted content events/minute and 120/hour per user+conversation, combined with device/socket/network/global dimensions; read/delivery traffic is coalesced and separately bounded.

## Connection and room contract

1. A client obtains a short-lived, single-purpose socket ticket through an authenticated and rate-limited HTTP route. Cookie-authenticated browser requests are also origin/CSRF checked.
2. The server verifies ticket signature, nonce, audience, expiry, client type, internal user status, device/session revocation, and applicable risk restriction. Browser handshakes require an exact allowlisted `Origin`; native clients use a device-bound bearer/session plus ticket and may not spoof browser origin.
3. The client requests a typed resource room. The server loads the resource by opaque ID and derives actor identity, role, ownership, participation, eligibility, visibility, block/restriction state, and minimum DTO. It never trusts payload `userId`, role, bidder identity, room name, listing owner, or participant list.
4. Conversation and workspace rooms require current participation. Private-offer rooms require the listing seller or offer author. Auction command rooms require seller ownership or bidder eligibility; public auction update subscriptions expose only the approved aggregate/masked DTO.
5. Membership is revalidated for every sensitive command, on policy/version changes, and periodically. Logout, suspension, block, participant removal, auction void, or permission revocation removes rooms or disconnects promptly on every node.
6. Production uses `wss://` only. Horizontal nodes share session/revocation, room authorization, limiter counters, server clock source, auction ordering, and outbox truth. Reconnect never resets authorization, rates, sequence, or idempotency.

Room names and acknowledgement payloads are non-enumerating. A denial never reveals whether another user's private offer, workspace, link, evidence item, or bidder identity exists.

## Event contract

Every client command has a versioned strict schema, maximum bytes/items, client event ID, idempotency key, expected aggregate version, authorization/state rule, rate class, safe acknowledgement, audit category, and actor-specific DTO. Unknown events or fields fail. Server-derived identity and server time replace client claims. Durable state commits atomically before an outbox emits realtime/push/email notifications.

| Event family | Required rule |
|---|---|
| message send/edit/delete | participant, conversation state, content/contact policy, rate, idempotent client event ID |
| typing/presence/read | participant, coarse/minimum data, short TTL, anti-spam, no hidden-user leakage |
| private offer submit/revise/counter/accept/reject/withdraw | exact buyer/seller role, listing and offer state, expected version, ownership/participation, expiry by server time, idempotency, rate, audit; acceptance creates at most one external deal workspace and no checkout/payment/shipment effect |
| auction schedule/open/bid/extend/close/accept/decline/cancel/void | seller or eligible bidder authority, material-term lock, server time, atomic monotonic sequence, minimum increment/reserve privacy, anti-sniping transaction, expected version, idempotency, abuse/risk policy, audit |
| auction update | approved watchers only; masked bidder reference, amount and server timestamp/sequence where policy permits; never contact data, reserve status before allowed disclosure, or payment demand |
| workspace propose/revise/acknowledge/close/archive/reopen/report | current participant, exact communication state/version, block/report rules, conflict-safe transition, idempotency, immutable audit/reference ID |
| schedule/link/acknowledgement action | current participant, entry ownership/role, expected entry/link version, strict amount/currency/date/link schema, prior-acknowledgement invalidation on material change, no payment-provider or ledger side effect |
| document/evidence action | parent participant or scoped case operator, purpose, issuer/truth class, scan/governance/retention state, private delivery |
| Services requirement/checkpoint/deliverable/revision/call | current engagement participant, allowed communication lifecycle, version/idempotency; meeting token/details minimized; **managed engagements:** completion follows delivery accept/auto-accept/dispute states; **external-artifact workspaces only:** `participant_reported_complete` |
| admin/support monitor | dedicated host, role, case/scope, reason, minimum DTO, step-up where required; no implicit join-all; every sensitive access audited |

Every bid is a **non-binding external proposal**. No event or acknowledgement may say `amount due to JNBK`, create an auction invoice, enforce payment, or expose a winner as owing JNBK.

## Auction ordering and anti-sniping

- The authoritative bid command executes in one server-side transaction or equivalent compare-and-set over auction ID, lifecycle/version, end time, current eligible amount, and next monotonic sequence.
- `receivedAt`, eligibility, minimum allowed amount, increment, and whether the anti-sniping window was entered use server truth. Client timestamps are display hints only.
- Concurrent eligible bids are ordered by committed sequence; a losing race receives the refreshed minimum/sequence without bidder identity. Duplicate idempotency keys return the original result.
- An accepted bid writes at most one seller decision and at most one external deal workspace. Close/accept/decline/cancel/void races have one allowed outcome.
- Anti-sniping extension is a bounded, policy-configured transaction. Notifications use the new server end time. Extensions cannot exceed the configured count or maximum total extension.
- Bid withdrawal is allowed only under the specified policy/state; it never rewrites history or silently promotes a payment obligation. Seller cancellation after a bid and moderator voiding require reason, notification, and immutable audit.

## Attachments, links, and notifications

Attachment upload is purpose-bound to actor and parent. Delivery reloads the authorized parent and verifies participation/case scope, issuer/truth classification, clean/allowed scan, retention/hold state, and safe response headers. It emits only short-lived governed URLs or proxied content. Guessing an upload ID never grants access.

External payment links follow the [private link policy](../03-features/shared/external-payment-link-policy.md). Realtime carries a structured link reference and visible normalized hostname, not an auto-navigation command, fetched page content, QR-derived secret, or card data. Link changes create a new version and never emit payment confirmation.

Realtime, push, and email notifications are recipient-derived and privacy-minimized:

- private offer amount/terms go only to its buyer and seller; public or unrelated users receive nothing;
- auction subscribers receive lifecycle and masked bid updates only; bidder contact/identity and private reserve details remain hidden;
- schedule/link/acknowledgement previews use generic copy such as “External payment information updated” when lock-screen disclosure could expose amount, recipient, hostname, evidence, or dispute;
- report, block, moderation, evidence, and precise meeting/location previews reveal no sensitive content;
- every durable notification points to a server-authorized resource and stale notifications do not grant access.

## Content, abuse, and truth boundary

Sanitize reviewed rich text, reject active content, enforce the Contact Information Policy gate, scan attachments, cap mentions/links/recipients, and provide mute/block/report. Reports snapshot only policy-approved content with purpose-limited, audited access. A block suppresses new direct interaction according to domain policy but preserves authorized reporting/appeal access and does not erase immutable audit history.

External payment-link, handle, location, and delivery widgets are participant-authored communication. Enforce bounded schemas, safe schemes, canonicalization, visible destination host, phishing/lookalike/redirect/obfuscation/private-network defenses, per-user/resource/host rates, PII minimization, interstitial warning, and report controls.

Every external schedule, link, and payment acknowledgement must display:

> External payment information supplied by participants.<br>
> JNBK did not process or independently verify this payment.

Realtime never emits `paid`, `captured`, `funded`, `shipped`, `delivered`, `refunded`, `payout`, `escrow`, `protected`, or unqualified `completed` truth for a peer deal or engagement. Historical managed-order/payment/payout/refund/shipment event families are removed or rejected and regression-tested against re-registration.

## Web/mobile parity

Web and native clients consume the same event schemas, server versions, ordering, authorization, rates, disclaimers, and masked DTOs. Mobile background/offline queues may retry only with the original idempotency key and expected version; a stale retry receives the same conflict/denial as web. Push payloads and mobile caches are not durable truth and are cleared on logout, revocation, or participant removal under the retention policy.

## Required adversarial tests

Test forged/expired/replayed ticket; missing/null/foreign browser origin; native origin spoof; non-`wss://` transport; revocation after connect; guessed/arbitrary/cross-user room; stale membership; actor/role/bidder spoof; reserve/hidden-minimum leakage; schema smuggling; oversized/compressed payload; duplicate/reordered/stale offer, bid, schedule, link, acknowledgement, close, and accept events; parallel bid ordering and exact ties; client-clock/end-time manipulation; anti-sniping boundary/max-extension races; accept/decline/cancel/void race; nonparticipant auction command; masked identity inference; reconnect/multi-socket/distributed rate evasion; horizontal-node split brain; link homograph/redirect/private-network/obfuscation and QR abuse; card-data submission; attachment parent/ID swap; scan bypass; notification preview/recipient leakage; missing disclaimer; external report rendered as platform truth; historical managed-event registration; admin join from public host; mobile offline/background replay; and audit/outbox failure.
