---
title: "Socket.IO Runtime Contract"
status: "P5C2A LOCAL WEB FOUNDATION IMPLEMENTED — PRODUCTION VERIFICATION REQUIRED"
owner: "Realtime / Platform / Operations"
applies_to: "server"
canonical: true
last_reviewed: "2026-09-11"
---

# Socket.IO runtime

The locked production path is Cloudflare → VPS → Docker → nginx → the Next.js custom `server.ts` → Socket.IO and application services. P5C2A implements and physically proves the local web foundation. Production ingress, rollout and native mobile remain separate release gates; this phase deploys nothing.

## P5C2A/P5C2B implementation and operational limits

`npm run dev` and `npm start` execute root `server.ts` through production
dependency `tsx`. `npm run build` retains the ordinary Next production build.
The Node entry creates one HTTP server, installs an owner bridge, prepares
Next with that HTTP server, then attaches one Socket.IO server before listen.
Next Node instrumentation registers the server-only application runtime only
when this owner exists. Build and HTTP-only tooling do not initialize realtime
or Mongo. API routes resolve the bridge; they never instantiate a second
transport. Root `proxy.ts` remains the sole Auth0-first request boundary,
with an exact Socket.IO locale bypass; no `middleware.ts` exists.

Socket.IO/server and browser client are pinned to 4.8.3; the strict text decoder
uses pinned parser 4.2.7. WebSocket-only transport, disabled compression,
16,384-byte cap and the 25/20-second heartbeat envelope match this contract.
Binary packets, arbitrary namespaces, duplicate security headers, unknown
query keys, URL credentials, duplicate/prototype JSON keys and invalid typed
commands are denied. The root namespace rejects authentication.

Startup verifies seven existing canonical replay/rate/outbox indexes without
creating or migrating them. Missing/drifted indexes prevent readiness.
Ticket signing uses a dedicated HMAC-derived purpose and configured secret.
Rotation in this single-process phase means a controlled secret replacement
and process restart: old tickets are invalid, clients mint fresh ones. No
overlapping key ring or rolling cross-node rotation is implemented. Its
operational rotation/reconnect rehearsal remains a production release gate.

The sole dispatcher claims at most eight rows per batch, schedules the next
batch one second after completion and never overlaps its own work. PREQ CAS
leases, eight-attempt retry and OD-048 eligibility remain authoritative.
It reconstructs each joined recipient's projection from current source/audit,
account/session/securityVersion and participant state, then checks the lease
again immediately before emit. It never broadcasts private content to a whole
room without recipient checks. `sent` means local dispatch attempt completed;
it does not mean delivered, seen or read. Offline state comes from HTTP.

Resource bounds are 1,000 active sockets, eight per user, 64 concurrent initial
handshake checks, 16 conversation rooms per socket, one active command per
socket, one separate handler per ephemeral kind/socket and 1,000 tracked in-flight
handlers globally. Presence renewal is independent of a pending durable ACK.
Presence stop can also proceed while typing authorization is in flight; it
clears both contributions, and late typing cannot recreate a removed lease.
A non-writable transport
is disconnected instead of accumulating application payloads for a slow
consumer. Parser, persistent probe limits and client recovery budgets provide
additional bounds; these tests are not a production load/soak certification.

P5C2B calls the existing HTTP message/read applications from the socket adapter.
Both consume the same Mongo chat limits; socket mutation guards also mirror the
browser guard's generic dimensions and charge its global bucket once. Dedicated
command and ephemeral counters remain persistent even when the development
generic-limiter toggle is off. Dependency failure denies before the application.
The ordinary client selects HTTP before emit for oversized valid messages,
uses nonbuffered commands and preserves exact identity through uncertain retry.

Typing/presence occupy process memory only: at most 1,000 connection leases and
2,048 dirty actor/conversation subjects. One nonoverlapping scheduler runs a
second after the last pass, processes at most 64 dirty subjects and bounds
authority reads to 256 with a soft one-second deadline between subjects. Current
two-party participation and eight tabs/user bound per-subject work. Each source
and recipient is reauthorized; aggregate state is recomputed after awaits so a
leave/stop cannot revive a removed lease. Changed kinds use volatile emission.
If a first packet makes a connection nonwritable, the next kind is recomputed
on the next pass, never stored as a replay payload. Client expiry independently
clears stale hints. The same in-flight revocation limitation below applies.

Current authority is checked on every room command and recipient projection.
A sequential passive sweep is scheduled 15 seconds after the preceding sweep
finishes; database latency and connection/room count add to that interval.
Revocation therefore suppresses subsequent delivery when the fresh authority
read observes it; no zero-latency or atomic revocation-versus-network-send
guarantee is claimed. Events already handed to the network cannot be recalled.
There is no distributed revocation fan-out in the one-process topology.

Drain blocks new tickets/connections, stops claims and timer scheduling, waits
up to 20 seconds for dispatch/sweep/room handlers, closes Socket.IO/HTTP, then
Next and Mongo. The executable signal handler has a 25-second process deadline.
Interrupted claims remain recoverable under PREQ leases. The physical proof
can disable only the automatic dispatcher timer through an in-process option
restricted to `dev` plus `APP_ENV=test`; it uses the exact handlers, runtime,
Mongo replay, HTTP authority and server entry with no authentication override.

Next development request, Server Function argument and browser-to-terminal
logging are disabled to avoid logging private attachment URLs or payloads.
Errors exposed by the transport are generic; ticket/body/cookie logging is
prohibited. Metrics below remain the target operational inventory, not a claim
that a production observability/exporter system was added in this phase.

`PRODUCTION_RUNTIME_VERIFICATION_REQUIRED`: committed material defines the
Cloudflare/nginx/Docker topology, but no production nginx/Docker artifact or
live upgrade test was available. Confirm HTTP/1.1 upgrade forwarding, trusted
ingress overwrite/marker, exact public host/TLS, edge timeout, single process,
production `tsx` availability, indexes, restart/drain and rollback before
deployment. Multi-process fan-out, native mobile, adaptive risk tightening,
load/soak and operational key rotation are still release work. This local
implementation does not relax those gates or claim production readiness.

## Ownership

`server.ts` exclusively owns:

- the Node HTTP server;
- the prepared Next.js request handler;
- one Socket.IO server instance and `/v1` namespace;
- trusted proxy/host/origin normalization passed into connection context;
- ticket-authentication middleware;
- connection lifecycle and versioned event-handler registration;
- graceful readiness/drain/shutdown.

Next.js route modules do not instantiate Socket.IO, retain global room truth, or emit directly. Application services commit domain state and outbox records; a realtime adapter emits approved projections after commit.

## Runtime composition

```text
Cloudflare TLS/edge controls
  -> nginx trusted reverse proxy
    -> Node HTTP server in server.ts
      -> Next.js HTTP/API handler
      -> Socket.IO /socket.io, namespace /v1
         -> ticket middleware
         -> room/event authorization
         -> shared application services
         -> durable event/outbox adapter
```

Only explicitly configured Cloudflare/nginx hops may set trusted forwarding headers. The application rejects unknown host/scheme/forwarded chains. The web-origin allowlist is exact scheme + host + port; substring/suffix guessing and wildcard credentials are forbidden.

## Launch topology

The initial safe topology is one active application container/process owning Socket.IO. WebSocket-only transport avoids long-polling stickiness. nginx routes `/socket.io` upgrades to that process with HTTP/1.1 upgrade headers and an idle timeout longer than the heartbeat envelope.

Multiple active Socket.IO processes are a separate scale-out gate. Before enabling them, prove:

- a supported shared Socket.IO adapter/fan-out mechanism;
- shared atomic one-time ticket consumption and rate counters;
- shared session/device revocation and policy-version propagation;
- single durable outbox ownership/deduplication;
- room revocation across nodes;
- reconnect/rolling-deploy behavior under node loss.

The canonical MongoDB `rate_limit_state` persistence contract may namespace hashed ticket nonces/replay keys with TTL and atomic consume; it must not store raw tickets. A scale-out adapter choice and any operational collection/index must join the canonical database/index/migration contract before activation.

## Server settings

Initial maximum settings:

| Setting | Contract |
|---|---|
| namespace | `/v1` |
| path | `/socket.io` |
| transports | WebSocket only at launch |
| maximum decoded buffer | 16 KiB |
| compression | disabled initially to reduce compression-bomb/cross-context risk |
| `pingInterval` | 25 seconds |
| `pingTimeout` | 20 seconds |
| connection ticket | audience `jnbk.socket.v1`, 60-second TTL, one-time atomic consume |
| event schemas | strict; `.v1` registry only |
| CORS/origin | exact configured browser origins; no wildcard credentials |

Changing these settings requires compatibility, load, proxy, abuse, and mobile evidence.

## Connection lifecycle

1. Accept only the configured path/namespace/transport under TLS at the edge.
2. Normalize trusted connection metadata and assign a request/connection ID.
3. Enforce handshake byte/network limits.
4. Verify and atomically consume the ticket.
5. Reload session/device, internal user, account restriction, and security version.
6. Create immutable connection context; discard raw ticket/credential material.
7. Join the server-derived user room.
8. Register only known v1 handlers, each using strict schema and canonical application policies.
9. Revalidate on sensitive commands and revocation/policy signals.
10. On disconnect, cancel ephemeral presence/typing and release leases; durable state remains in MongoDB.

Raw socket data never chooses a principal, room name, participant list, server timestamp, event version, or sender.

## Persistence and emit

Message/read/notification/domain commands call the same application service as HTTP. The service commits aggregate, idempotency, audit, and outbox state first. An outbox dispatcher:

- leases a record with CAS;
- reloads current recipients/projection when required;
- emits the registered server event with durable event ID/version;
- records channel outcome without rewriting the domain result;
- retries at least-once delivery and tolerates duplicate client receipt.

Typing is ephemeral with an eight-second TTL and may be dropped. It never enters the outbox or changes durable presence/account truth.

## Reconnect and recovery

Socket.IO automatic reconnect may trigger client logic, but every new transport connection obtains a fresh ticket. The server never reuses a consumed ticket or trusts prior room membership. After connection, the client rejoins authorized rooms and uses cursor-based HTTP to close durable event gaps.

Rolling deploys and transient disconnects therefore preserve domain truth while realtime delivery may be delayed/duplicated. Client `delivery.ack.v1` is diagnostic transport evidence only.

## Graceful operations

On shutdown:

1. mark readiness false and stop new connections/ticket issuance to the draining instance;
2. stop claiming new outbox work;
3. allow up to 20 seconds for in-flight authorized commands/acknowledgements;
4. persist/release outbox leases safely;
5. emit a generic reconnect signal where possible and close sockets;
6. close Socket.IO, HTTP, and MongoDB resources in order.

An interrupted command is reconciled by its idempotency key; the client must not assume failure.

## Health and readiness

- Liveness proves the process/event loop is responsive; it does not call providers.
- Readiness requires HTTP handler readiness, MongoDB reachability for authenticated/durable actions, ticket signing/verification key availability, handler registry version, limiter/replay-store safety, and acceptable outbox lag.
- Cloudmersive, Resend, Authentica, FCM/APNs, and other provider availability is not required for basic socket liveness; features depending on an unavailable provider remain disabled/fail closed.

Expose metrics for connections by client/version, handshake outcomes, ticket mint/consume/replay, active rooms/sockets, joins/denials, event counts/bytes/latency/errors, rate denials, outbox lag/retry/dead letters, reconnects, revocation latency, and graceful-drain outcomes. Labels use low-cardinality classifications, never raw user/resource IDs.

## Security logging

Log connection/request ID, internal actor ID after resolution, hashed session/device reference, client type/version, event name/version, target type with restricted internal reference, result/error code, latency/bytes, and sanitized reason. Never log tickets, bearer tokens, cookies, message bodies, raw room names containing identifiers in general logs, contact data, signed URLs, idempotency keys, or event payloads.

## Release gates

- nginx/Cloudflare upgrade, timeout, TLS, host, and trusted-proxy proof;
- browser exact-origin and mobile bearer/device behavior;
- ticket signing rotation and cross-process atomic replay proof;
- room/event registry allowlist and schema size tests;
- message persistence-before-emit and outbox recovery;
- revocation/participant-removal latency;
- distributed rate behavior or explicit single-process enforcement;
- load/soak, memory/backpressure, malformed/compressed traffic, rolling restart, and rollback tests;
- web/mobile reconnect and HTTP gap recovery.

See [Socket.IO events](../04-contracts/socketio-events.md) and [realtime/chat security](../07-security/realtime-chat-security.md).

## P5D offer activity over existing delivery

Managed-offer commands remain HTTP-only. Committed lifecycle changes append
real structured conversation messages whose existing message.created intents
are dispatched automatically through this runtime. HTTP/realtime projection
reauthorizes the exact offer reference and omits unavailable private facts.
There is no offer socket command or extra event family, and typing/presence
never carry commercial terms. OD-048 remains unchanged. See
[managed offers](../04-contracts/managed-service-offers.md).
