---
title: "MongoDB Repository Pattern"
status: "G5.2A IDENTITY REPOS IMPLEMENTED — OWNER REVIEW"
owner: "Engineering / Data / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# MongoDB repository pattern

## G5.2A implementation note

G5.2A added MongoDB repository adapters for `users` and `identity_links` under
`lib/db/repositories/`, with explicit projections, CAS/version filters, and
injected `Db`/`ClientSession` support. Principal resolution and explicit
provisioning services live in `lib/auth/`. Adapters for the remaining 35
collections remain deferred.

Lifetime uniqueness for `(issuer, subject)` is specified in repository code and
the index manifest (`uq_identity_links_principal_lifetime`). Live database
enforcement remains unproven until that unique index is explicitly applied to
the development database. No Atlas index has been applied in this pass.

## G5.1 implementation note

Foundational repository ports and mutation guard types live in
`lib/db/repositories/repository.types.ts`. Identity read/write port interfaces
are defined, but MongoDB adapters for the 37 collections are intentionally
deferred. Deferred monetization collections remain write-disabled at the
registry boundary. All validation is local-only after owner removal of
GitHub-hosted CI.

## Boundary

Application and domain services do not import MongoDB collections, drivers or
persistence documents directly. They depend on narrow repository/query ports.
The MongoDB adapters implement those ports using the canonical
[database contract](database-v2.md) and [index plan](index-plan-v2.md).

```text
web cookie / mobile bearer / Socket.IO ticket / trusted job
  -> principal or authenticated machine context
  -> application command/query service
  -> server authorization + state + risk + rate decision
  -> narrow repository port
  -> MongoDB adapter
  -> explicit domain result / allowlisted DTO
```

Web and mobile use the same application/domain service beneath their transport
adapters. UI visibility, route possession, a client `userId`, Auth0 metadata or
a document ID is never a repository authorization boundary.

Related contracts:

- [Auth0 and internal identity](../04-contracts/auth-identity-contract.md)
- [Authentication and session security](../07-security/auth-session-security.md)
- [Canonical authorization matrix](../04-contracts/authorization-matrix.md)
- [Authorization and capabilities](../04-contracts/authorization-capabilities.md)
- [Event contracts](../04-contracts/event-contracts.md)
- [Upload contract](../04-contracts/upload-contract.md)
- [Migration strategy](migration-strategy.md)

## Package direction for G4 implementation

The planned single-repository structure has these dependency directions:

```text
app / server.ts / transport adapters
  -> application services
     -> domain policies and repository ports
        <- lib/db MongoDB adapters

lib/auth and lib/security
  -> identity/session/authorization ports
  <- provider and MongoDB adapters
```

Domain code knows opaque IDs, value objects, commands and results. It does not
know `ObjectId`, Mongo filters, collection names, Auth0 SDK objects or raw HTTP
requests. Persistence adapters may use the driver but never return
`PersistenceDocument`.

This document plans source boundaries only. It creates no source or package.

## No generic CRUD repository

A public `findById`, `update(any)` or exported model invites IDOR,
mass-assignment and state-machine bypass. Each port names a business decision
and accepts only allowlisted fields.

Conceptual TypeScript (not application source):

```ts
type Principal = {
  userId: UserId
  sessionRef: SessionRef
  authStrength: AuthStrength
  securityVersion: number
}

interface ListingCommands {
  createDraft(ctx: AuthorizedCommandContext, input: CreateListingDraft): Promise<CreateResult>
  publish(ctx: AuthorizedCommandContext, input: PublishListing): Promise<PublishResult>
  editOwned(ctx: AuthorizedCommandContext, input: EditOwnedListing): Promise<EditResult>
}

interface ConversationQueries {
  getParticipantView(ctx: AuthorizedQueryContext, conversationId: ConversationId): Promise<ConversationDTO | null>
  listParticipantInbox(ctx: AuthorizedQueryContext, cursor?: InboxCursor): Promise<Page<ConversationSummaryDTO>>
}
```

`AuthorizedCommandContext` contains the resolved internal principal, request
and correlation IDs, named rate-policy result, validated idempotency key,
expected aggregate version where applicable, and server time. It does not
contain client-selected roles/capabilities/owner IDs.

## Server decision before persistence

Each protected command evaluates all applicable terms:

```text
valid internal principal or authenticated machine sender
+ current capability/scoped role
+ exact ownership or participation
+ allowed resource state and expected version
+ active rollout/entitlement where relevant
+ risk, account status and step-up
+ named rate-limit result
+ strict input/mass-assignment schema
+ idempotency/replay decision
= allow one bounded repository command, otherwise deny
```

The repository repeats the invariants that can be expressed in the atomic
database filter: owner/participant/parent, current state, `version`,
non-deleted status and no conflicting hold/restriction. This defense in depth
prevents a check-then-write race. Missing, stale or ambiguous facts deny.

The six monetization repositories are compiled/registered as disabled adapters
or absent entirely in the first release. Calls to subscription, entitlement,
usage or billing writes return a stable `FEATURE_INACTIVE`; they never fall
through to a collection. Historical peer checkout/payment/shipping/refund/
payout repositories are not implemented.

## Identity repositories

### Exact principal resolution

The only ordinary resolver query is:

```text
identity_links:
  issuer == validated exact issuer
  subject == validated exact opaque subject
  status == active
projection:
  _id, userId, connection, providerType, credentialMethod, version
limit:
  2, so corruption remains detectable even with expected uniqueness
```

The adapter classifies all exact historical rows. More than one active row,
zero active rows, or an active row whose user is not `enabled` fails closed and
appends a sanitized `account_security_events` record. Provisioning may continue
from zero active only when the all-status query is empty and no enforcement
tombstone matches. Exactly one active link then loads `users` by internal
`userId`. There is no resolver by email, phone, handle or Auth0 metadata.

### Provisioning

`provisionExternalPrincipal` accepts a previously validated provider principal
and a command idempotency key. It:

1. rechecks the allowlisted issuer/connection;
2. checks exact `(issuer, subject)` across all statuses plus applicable
   enforcement tombstone; historical matches require explicit recovery;
3. creates UUIDs server-side;
4. inserts `users`, `profiles`, `identity_links` and required sanitized
   security/audit evidence in one verified transaction;
5. lets the partial unique identity index decide a race;
6. on duplicate key, re-reads the exact principal and returns the original
   result only when the command digest and intended mapping agree; and
7. never queries or merges by email/phone.

If the selected deployment cannot provide the required transaction semantics,
startup/feature readiness fails until a reviewed recoverable provisioning saga
is implemented. A partially provisioned record never creates a principal.

### Linking and unlinking

Link/unlink ports require an internal principal, recent step-up evidence,
validated target principal, expected user security version and idempotency key.
The adapter never changes an existing link's `userId` or inserts a second row
for the same issuer+subject. Unlink transitions the link to revoked. An
explicit same-user relink CASes that document to active with a new epoch only
after recovery/enforcement and step-up checks. Both advance user security
state, revoke affected sessions and record evidence atomically or through an
explicitly recoverable workflow.

## Ownership and participation patterns

### Owner aggregate

An owner mutation uses one conditional update:

```text
filter:
  _id == resourceId
  ownerUserId == principal.userId
  state in command.allowedFromStates
  version == expectedVersion
  deletedAt absent
update:
  only domain-produced allowlisted fields
  set updatedAt = serverTime
  increment version by 1
```

Zero matches is resolved without enumeration:

- if an independently authorized diagnostic read is allowed, distinguish
  `NOT_FOUND`, `FORBIDDEN`, `STATE_CONFLICT` or `VERSION_CONFLICT` internally;
- otherwise return the public non-enumerating error; and
- emit audit/security evidence for suspicious cross-resource attempts.

### Participant aggregate

A conversation/workspace command verifies an active
`conversation_participants` row or exact workspace participant using the
internal `userId`, then performs the parent-state/version and child insert/
update in one transaction where consistency spans documents. A child ID alone
is never loaded and mutated.

Examples:

- list messages only after current conversation membership is loaded;
- send a message by transactionally checking active membership and
  conversation restrictions, allocating the next sequence, inserting the
  message and durable notification/audit evidence;
- change a payment schedule only through the authorized external workspace,
  exact participant and workspace version; and
- deliver a reference document only after parent participation, scan-approved
  state, purpose and expiry checks.

Admin access uses separate, scoped, audited ports. It is not a boolean bypass
parameter on an owner repository.

## Query and projection pattern

Queries are named by audience and carry their boundary in the filter:

| Query class | Required filter | Projection |
|---|---|---|
| public discovery | exact published/active state, non-deleted, visibility policy | `PublicListingDTO`, `PublicServiceDTO`, `PublicProviderDTO` allowlists |
| owner self-service | `ownerUserId == principal.userId` | owner fields excluding secrets/internal risk |
| participant | active membership/participant plus parent state/restrictions | participant DTO with private child-parent binding |
| account self | `_id == principal.userId` | safe self/contact/session/device projections |
| scoped admin | current assignment, scope and purpose; target constraint | named case/operations DTO, access audited |
| security | separately authorized security role/purpose | minimized security projection; access audited |

Repository mappers reject unknown stored enum/schema versions rather than
silently coercing them. Newly added persistence fields are absent from DTOs
until explicitly allowlisted. Sensitive value objects (contact, provider IDs,
message/evidence content) decrypt only inside the narrow mapper/use case that
requires them.

Cursor queries use an authenticated/validated opaque cursor containing the
named sort tuple and `_id` tiebreaker. Page sizes and sort modes are
allowlisted. Unbounded list, arbitrary sort and raw aggregation endpoints are
forbidden.

## Validation and mass-assignment prevention

Transport schemas parse only DTO fields and discard nothing silently: unknown
fields reject the request. Domain constructors normalize and validate value
objects. The adapter receives a domain patch, not the request body.

Never pass these client-controlled values to a general `$set`:

- `_id`, owner/participant/actor IDs;
- state, role, capability, entitlement or verification fields;
- moderation/security/legal-hold fields;
- version, timestamps, provider state or scan decision;
- object key, token/session digest or encryption metadata; or
- audit/idempotency result.

Mongo operators and dotted keys from clients are rejected before persistence.

## CAS, atomicity and transactions

Every mutable aggregate uses expected `version`. State transitions match both
current state and version, update server timestamps and increment once.
Blind last-write-wins mutation is prohibited.

Use a MongoDB transaction when one command must atomically maintain multiple
documents, including:

- first identity provisioning;
- link/unlink plus security-version/session effects;
- conversation membership plus initial conversation;
- message sequence/message plus durable notification/audit receipt;
- accepted offer/bid/proposal plus exactly one external workspace;
- upload finalization plus reference-document state; and
- moderation decision plus resource restriction/audit evidence.

Transactions require the selected Atlas deployment, driver settings, read/write
concerns and retry behavior to be verified. A transient-transaction retry
reuses the same command/idempotency key. Unknown commit result is resolved by
reading the receipt/result; it does not blindly repeat side effects.

External provider calls are not held open inside a database transaction. Use a
durable state/notification record, call the provider outside the transaction
with an idempotency/correlation key, and reconcile the result through another
idempotent command.

## Transactional notification/outbox pattern

`notifications` is the canonical durable delivery outbox for user,
internal-worker and approved-provider consumers, including privacy-safe
Socket.IO delivery and upload-scan work. A dispatching mutation commits the
aggregate/message, required audit/command receipt and one
source-event+consumer/recipient+channel row in the same transaction. Machine
rows have no user inbox/read projection. The worker never emits from
uncommitted in-memory state.

The outbox row contains an allowlisted versioned payload or authorized resource
pointer, not an unrestricted domain document. It excludes message/evidence
content unless the specific event DTO safely requires it, full contact data,
external payment URLs, object credentials, session secrets and socket tickets.

Worker behavior:

1. select `pending`/`retry` by the named delivery index;
2. acquire a bounded claim with conditional `version`, state and expired/no
   lease;
3. emit/send using recipient/source event/channel as its idempotency identity;
4. conditionally mark `sent`, or record sanitized failure and `nextAttemptAt`;
5. release/recover an expired claim without duplicating the domain mutation;
   and
6. let clients recover authoritative missed state through cursor/API reads.

The unique recipient+source event+channel index makes retries converge. An emit
acknowledgement is delivery telemetry, not proof that a user read content or
that an external deal/payment/shipment event occurred.

### Conversation realtime delivery claims

The conversation realtime consumer's bounded implementation uses a 30-second
lease, version/state/owner/token CAS, and at most eight claims including crashed
attempts. Retry delay is `min(60 seconds, 1 second * 2^(attemptCount - 1))`.
Claim selection recovers expired leases; a crash on attempt eight terminalizes
without a ninth claim. Success/retry/terminal outcome cannot be recorded by a
stale or wrong lease or a different worker ID. Opaque result correlation records
the completed attempt without embedding transport data. Only this
consumer/channel/record type and approved policy version are selected.
One malformed, exhausted or retention-expired row can be terminalized per claim
call, without changing source or purge/hold metadata. Callers must schedule
bounded work; these repository primitives start no worker loop or provider call.
Dispatch authority ends synchronously 30 days after source creation, even when
an existing direct row hold has suppressed `purgeAfter`; TTL timing grants no
delivery authority. Retention, technical delivery success and domain read truth
remain separate.
An in-flight claim crossing retention expiry is immediately ineligible for
dispatch or successful completion; terminal repair follows lease expiry, bounded
by 30 seconds. Unsupported consumer/policy rows and corruption outside the
delivery index's typed date predicates are not claimed or rewritten by this
consumer. Their investigation remains an operations responsibility.

## Idempotency receipt pattern

Creates store actor-scoped command-key and request digests on the created
resource under a unique index. Naturally unique operations use their semantic
tuple (for example participant acknowledgement). Sensitive/multi-document
commands also append an `audit_events` receipt with:

```text
sourceSystem = "jnbk_command"
sourceEventDigest = keyed digest(actor + command scope + idempotency key)
requestDigest
resultCode
resultRefs
createdAt
```

The receipt and state transition commit together. Reuse with the same request
digest returns the original safe result; a different digest returns
`IDEMPOTENCY_CONFLICT`. Receipts retain at least the maximum client retry,
notification/provider retry and dispute window, subject to policy/hold.

`audit_events` never stores the raw key, request body, message, external URL,
token or unrestricted PII. High-volume harmless operations may use a bounded
aggregate receipt when the collection-specific contract and unique index give
equivalent replay safety.

## Session and token repositories

- Look up a web session only by keyed token digest.
- Compare secret-derived digests in constant time at the application boundary.
- Rotate with predecessor status/version and unique successor constraint.
- Require a mobile Auth0 bearer plus a current device-session mapping derived
  from an authoritative non-secret provider session/token-family reference to
  resolve to the same internal `userId` and security version.
- Never accept/store/hash a raw Auth0 refresh token. Detect provider
  refresh-family reuse only through an authenticated provider event and
  non-secret family reference, then revoke the mapped device session.
- Detect web-session predecessor reuse and revoke the whole JNBK rotation
  family.
- Enforce idle/absolute expiry and user `securityVersion` synchronously; TTL is
  later cleanup.
- Self-service device/session lists use safe summaries only.
- Cookies, access/refresh tokens and PKCE material never become document fields
  or query/log values.

## Rate-limit repository

Persistent `rate_limit_state` uses one atomic upsert/increment scoped to
`policyCode + keyed subject digest + window + scope digest`. It caps counts,
sets exhausted state and returns remaining/retry metadata without revealing the
raw email, phone, IP or identity. The unique bucket index resolves first-hit
races.

A MongoDB-persistent bucket is used only where the rate-limit architecture
chooses persistence; this contract does not require every request to write
MongoDB. Security revocation/callback processing cannot be left unsafe merely
because a user-facing bucket is exhausted.

The same collection, under `entryType:"replay"` and namespace
`socket_ticket`, stores only a keyed digest of each short-lived socket ticket
ID. Issue inserts one unique unconsumed digest. Handshake conditionally matches
the digest, intended audience, expiry and `state:"unconsumed"`, then atomically
sets consumed state/time and increments `version`. Zero matches is invalid,
expired or replayed and fails without distinguishing the cause. A raw
ticket/JWT is never persisted. Logical validity is at most 60 seconds;
`purgeAfter` is no later than two minutes after issue, and asynchronous TTL lag
cannot make a row acceptable. Longer incident evidence uses a separate
sanitized security/audit event.

Namespace `step_up` uses the same one-time CAS pattern for a signed evidence
`jti`, additionally matching the internal user, session/device-session,
`actionFamily`, `securityVersion` and expiry. A scalar session
authentication-strength timestamp is never sufficient.

## Upload repositories

`createUploadIntent` derives and immutably stores owner/uploader, purpose,
parent type/ID, access class, bucket/object key and idempotency digest from the
authorized command. No finalize/edit port accepts replacement ownership,
purpose, parent or object key from a client.

The provider receipt is accepted only for that intent/object and records the
exact object-version identifier, server-verified size/media type, checksum
algorithm/digest and receipt time. State changes match current upload
`state+version`.

`recordUploadDecision` is append-only and contains upload ID, object
version/checksum, scanner/provider, attempt, scan-policy/signature version,
provider correlation digest, verdict, sanitized reason and server time.
Finalization transactionally requires:

- current owner/parent authorization and allowed parent state;
- exact current upload state/version and object receipt;
- a current qualifying scan/moderation decision for the same object
  version/checksum and required policy version;
- idempotency receipt; and
- `reference_documents` state plus audit/outbox evidence where applicable.

Pending, unavailable, failed, stale-policy, checksum-mismatch and rejected
decisions fail closed. Object existence is not approval. Signed delivery loads
the reference through its authorized parent and rechecks approval, expiry,
deletion and legal hold/restriction. Deletion coordinates metadata, object
version and derivatives and never relies on TTL alone.

## Encryption and redaction

Adapters receive encryption and keyed-digest services through ports. Keys come
from the approved secret/KMS boundary, are versioned and are never stored next
to ciphertext. A document records only algorithm/key-version metadata needed
for decryption.

- Deterministic keyed digests support exact lookup/uniqueness for normalized
  contact/provider values.
- Reversible ciphertext is stored only where an approved use case needs the
  original value.
- General errors/logs expose opaque IDs and reason codes, not query documents,
  raw filters, driver errors containing values or decrypted fields.
- Key rotation uses a versioned, resumable, audited migration with dual-read
  only for a bounded reviewed interval.

## Deletion and legal hold

Deletion is a named domain command, not a generic repository delete:

1. authorize requester/purpose and load dependencies;
2. evaluate other participants' rights, moderation/security evidence, retention
   and legal hold;
3. remove public access promptly where policy requires;
4. mark deletion state/version and revoke sessions/links/access as applicable;
5. enqueue/record exact eligible children and R2 derivatives;
6. de-identify or purge only eligible fields/documents; and
7. append sanitized evidence and reconciliation result.

A legal hold removes/suppresses `purgeAfter` and restricts access; it does not
grant new access or reactivate content. Broad `deleteMany` by user-supplied or
unverified criteria is prohibited. Test cleanup requires verified environment,
opaque sandbox run ID, preview count and explicit ID allowlist.

## Errors

Adapters translate driver outcomes into a closed error set:

| Persistence outcome | Domain/application result |
|---|---|
| duplicate active principal or semantic key | typed conflict; identity conflicts also security event |
| duplicate idempotency key, same digest | original safe result |
| duplicate idempotency key, different digest | `IDEMPOTENCY_CONFLICT` |
| conditional update matched zero | non-enumerating not-found/forbidden or state/version conflict per authorized context |
| transient transaction/write conflict | bounded retry with same command context |
| unknown commit result | resolve by receipt/result read |
| schema/unknown enum/decryption failure | fail closed, alert with redacted correlation |
| unavailable database | no unsafe fallback or local authorization cache mutation |

Raw MongoDB errors and collection/filter details never cross the transport
boundary.

## Test strategy

Repository contract tests run against an isolated test database using the
canonical schema/index manifest. The test deployment name must be supplied; it
is not inferred from development.

Required tests include:

- lifetime issuer+subject uniqueness and zero/multiple/mismatched fail-closed
  resolution;
- contact collision never auto-links;
- owner/participant/child ID swapping and removed-member access;
- allowed state/version transition, stale CAS and transition race;
- same/different-payload idempotency replay and unknown commit result;
- transaction rollback with no partial notification/audit/business state;
- outbox worker crash/lease expiry/retry with one recipient/source/channel
  result and no emit before commit;
- session/refresh predecessor reuse and synchronous expiry;
- socket-ticket issue, atomic first consume, concurrent replay denial, expiry
  and absence of raw ticket storage;
- cursor stability and projection snapshots without new-field leakage;
- encrypted value round trip and log/driver-error redaction;
- rate bucket concurrent increment;
- upload parent/owner/purpose rebind denial, object-version/checksum mismatch,
  stale/failed scan decision, finalize CAS race and held-object deletion denial;
- deletion dependency, legal hold and TTL eligibility; and
- all six deferred monetization write ports and every historical peer-commerce
  mutation fail closed.

Fixtures use only `OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE` aliases; actual
values remain in ignored local environment configuration. Cleanup is sandbox
run-ID/explicit-ID scoped and never runs against production.

Documentation and adapter unit tests are not proof of production Atlas
privileges, indexes, encryption, transaction semantics or data correctness.
