---
title: "Upload and Media Domain Foundation — P3A1.3"
status: "P3A1.3 TRANSACTIONAL AUTHORITY — RUNTIME DISABLED — INDEPENDENT REVIEW"
owner: "Media Platform / Security / Domain Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-24"
---

# Upload and media domain foundation — P3A1.3

P3A1.3 closes the upload authority boundary and transactional lifecycle on top
of the P3A1, P3A1.1, and P3A1.2 foundations. It is a server-side contract and
persistence phase. It does not activate upload transport, storage, scanning,
delivery, profile avatars, listing or Service/Gig media, or any production
purpose.

The normative product and security context remains in the
[upload contract](../04-contracts/upload-contract.md),
[upload pipeline](upload-pipeline-v2.md), and
[R2/Cloudmersive boundary](../07-security/uploads-r2-cloudmersive.md). This
document records the implemented P3A1.3 authority architecture and the exact
runtime-disabled posture.

## Runtime posture

The ten finite purpose codes remain defined for future compatibility:

`avatar`, `listing_media`, `service_media`, `message_attachment`,
`client_brief_attachment`, `reference_document`, `service_delivery`,
`report_evidence`, `identity_evidence`, and
`provider_credential_evidence`.

Production purpose and retention registries are empty.
`RUNTIME_ENABLED_UPLOAD_PURPOSES` is empty, evidence-retention TTL authority is
inactive, and every production resolver or provider adapter returns `null` or
`false`. Missing, malformed, stale, or inconsistent authority fails closed.

P3A1.3 performs no R2 call, Cloudmersive call, database migration, index
application, environment mutation, signed-URL issuance, route activation, or
live provider operation.

## Production authority boundary

The safe upload barrel exposes the coordinator, finite command and result
contracts, owner-safe DTO helpers, client-input parsing, parent vocabulary,
and lifecycle vocabulary. It does not expose:

- a mutable or constructible upload repository;
- a root, decision, audit, reference, hold, receipt, scan, or delivery minter;
- raw persistence insert/update functions;
- an injectable clock or injectable production authority; or
- test factories.

The upload repository class and all evidence collections are module-private.
The coordinator is the only production mutation surface. The raw decision,
audit, reference, hold, and deletion-receipt repository modules intentionally
export no insertion API. Production seams live in the server-only runtime
boundary and remain inactive; direct unit tests replace that boundary at the
module level rather than passing authority or time through a command.

External callers may provide only bounded intent metadata and finite command
identifiers/version preconditions. They cannot provide an approved policy,
retention decision, resolved parent, owner, server time, scan lease, accepted
decision order, governance seal, target set, requester proof, cleanup result,
audit actor/action/resource, or deletion receipt.

## Repository-owned root

Intent creation constructs schema-v5 roots inside the repository. The initial
root has a server-generated lowercase UUIDv4, the authenticated owner and live
parent binding, immutable purpose/exposure/policy/retention facts, normalized
client metadata, server-owned intent expiry, zeroed governance, reference and
hold aggregates, and exact empty-set digests.

The initial root has no source manifest, scan attempt, decision, governance
seal, finalized target, deletion receipt, deletion timestamp, purge deadline,
or purge-eligibility time.
Caller-shaped roots and pre-populated source, target, seal, reference, hold,
retention, or terminal state are not command inputs and cannot be persisted.

## Canonical authority digests

Security digests use a strict, domain-separated canonical serializer. It
rejects unsupported types, unsafe integers, undefined values, symbols,
accessors, sparse or decorated arrays, prototype-bearing objects, prototype
pollution, and non-finite values. Object keys use deterministic binary order,
not locale ordering. Each authority family has a fixed schema and domain tag;
callers cannot override either.

Dedicated digests cover intent and lifecycle commands, source binding,
decision append, approval, finalization, reference/hold commands, deletion
plans and receipts, parent authority, policies, evidence retention, manifests,
target sets, governance seals, active aggregate sets, audit events, and opaque
delivery facts. A digest from one domain is not valid in another.

## Source and target lineage

The source manifest is immutable after trusted binding. It records the exact
provider/object tuple, version, SHA-256, actual size, detected MIME type,
binding policy, server binding time, and manifest digest. The client-declared
MIME, size, and optional checksum remain non-authoritative evidence.

Finalization accepts only a complete trusted target set bound to the current
source digest and current root authority. A finite role matrix enforces:

| Role                | Variant ceiling         | Bucket              | Relationship ceiling |
| ------------------- | ----------------------- | ------------------- | -------------------- |
| `PRIVATE_FINAL`     | `PRIMARY`               | `private_finalized` | `IDENTITY_PRIVATE`   |
| `PUBLIC_DERIVATIVE` | finite derivative roles | `public_derivative` | transformed only     |

`THUMBNAIL` requires `THUMBNAIL_DERIVATIVE`; other public variants require a
sanitized, rasterized, or transcoded derivative. A public target cannot be an
identity copy. Purpose policy still supplies a stricter role/variant and
relationship ceiling, so a private or restricted purpose cannot acquire a
public role.

The role-keyed set rejects duplicate role/variant entries and binds every
target's exact bucket, key, object version, checksum, size, MIME, source
digest, relationship, transform policy/version/parameters, and manifest
digest. Finalization persists the whole set in one root CAS. It does not
replace or mutate the source manifest.

## Scan and governance lifecycle

The finite lifecycle uses version-preconditioned transitions and a canonical
server clock. Scan scheduling creates a private attempt and lease bound to the
current upload, source manifest, scan policy/provider, root version,
governance epoch, start time, lease expiry, and maximum lease duration.
An expired lease is reclaimed only through an exact owner/version/attempt/lease
command, live approval authority, repository server time, a final authority
fence, and a complete root CAS. Reclaim marks the same attempt `ERROR` and the
root `SCAN_ERROR`; it does not invent a retry deadline, decision, or policy.
Returning to `SCAN_PENDING` and starting again creates a fresh attempt and
lease. The discovery index is non-TTL, so MongoDB never performs this lifecycle
transition on the repository's behalf. Retry count, delay, and scheduler policy
remain deferred P3A3 authority; P3A1.3 activates none of them.
Decision acceptance reloads the active attempt, trusted directive, complete
repository-owned history, live parent/policy/retention authority, and a fresh
clock immediately before mutation. Wrong, expired, superseded, old-object, or
old-lifecycle results fail closed.

The repository assigns decision identity, accepted order, and resulting
governance epoch. The decision collection is append-only. Exact command replay
returns the original decision and order; changed replay conflicts.

Pre-approval evaluation is reachable from `SCAN_CLEAN` and reads only durable
decision history. Approval creates a seal over the current governance epoch,
accepted-order watermark, effective decision set, source digest, policy facts,
and the accepted provider-event and attempt/lease identity. The schema-v2 seal
is immutable evidence. Later accepted evidence marks it `STALE`. Finalization
and delivery require `CURRENT`; reapproval creates a new current seal. A
decision cannot be appended after finalization or another terminal lifecycle
state.

## Durable references and holds

`upload_references` stores versioned attach/detach truth for each upload.
Every mutation advances `referenceEpoch`, recomputes the active count and
canonical active-set digest, updates the root, and writes mandatory audit in
one transaction. Multiple active references are represented independently;
detaching one does not detach another.

Delivery requires the exact current `ACTIVE` eligible reference identified by
the command. It must match upload, owner, purpose, parent resource and version,
reference type, reference ID/version, root epoch/set digest, and resolved
requester/mode eligibility. `DETACHED`, unreferenced, malformed, unavailable,
or aggregate-inconsistent truth denies delivery. Any attach or detach after
authorization invalidates the earlier authorization. Deletion requires zero
active references.

`upload_holds` similarly stores independent versioned holds. Apply and clear
advance `holdEpoch`, active count, and active-set digest transactionally. Hold
facts come only from trusted system/admin/case authority, and the upload owner
cannot clear a hold. Any active deletion-blocking hold blocks deletion; any
active delivery-blocking hold blocks delivery. Unknown or inconsistent hold
truth fails closed. A hold change invalidates an earlier delivery
authorization.

## Request-bound one-use delivery

Delivery authorization is an opaque, module-private `WeakMap` capability. The
issued object contains no serializable facts. Its hidden digest binds:

- upload, owner, actor, purpose, maximum exposure, effective exposure class,
  and parent type/ID/version/authority;
- root version, immutable source, complete target set, selected target and
  exact role/variant;
- governance epoch and current seal;
- exact active reference ID/version/epoch/set digest;
- hold epoch/set digest and retention-policy digest;
- requester type/identity, delivery mode, request ID, correlation ID; and
- server issuance and expiry milliseconds.

Authorization requires an exact current reference, current seal, no blocking
hold, exact finalized target, live parent/purpose/retention authority, and a
mode-compatible requester. OWNER mode is explicitly bound to the persisted
upload owner. Private modes select only `PRIVATE_FINAL`; public mode selects
only `PUBLIC_DERIVATIVE` through an active `PUBLIC_BINDING` and only when the
purpose maximum exposure permits it.

Consumption burns the capability before any asynchronous check. A failed use
cannot be retried. It rechecks the request/correlation/actor, server expiry,
root/source/target/seal, live runtime authority, decision history, exact
reference, hold truth, requester resolution, and digest. A copied, fabricated,
expired, replayed, cross-upload, cross-owner, stale, or mutated proof fails
closed. A versioned synchronization-only `deliveryFence` root CAS linearizes
successful consumption against concurrent root/reference/hold changes; it
grants no delivery authority and persists no caller-selected fact. The CAS and
finite `upload.delivery.consumed` audit event commit or roll back together.
Caller time is not an input, and resolver output is copied before use.

## Governed deletion and objectless tombstones

Deletion is a two-step coordinator operation. `beginUploadDeletion` permits
only a retention-eligible terminal root with zero active references and zero
active holds. Completion first builds an exact cleanup plan from current root
truth and invokes the trusted cleanup adapter **outside** the Mongo
transaction. Production has no active adapter.

The cleanup result must be an exact closed object and prove every live source
and finalized target outcome plus applicable public-cache and delivery-
reference cleanup. Missing, extra, malformed, mismatched, or syntactic-only
evidence is rejected. The coordinator then starts a transaction, reloads the
exact root, authority, reference/hold truth, eligibility and plan, and commits
the immutable receipt, `DELETED` root/tombstone, and mandatory audit together.
The final authority fence occurs after cleanup evidence validation and before
any receipt/root/audit write. No raw receipt insertion API exists.

An `EXPIRED` or `REJECTED` root that never bound an object may be deleted with
an objectless receipt. It requires an exact no-source proof and explicit
`NOT_APPLICABLE_BY_LIVE_ROOT` cache and delivery-cleanup outcomes. It does not
pretend that an object was deleted. Exact completion replay returns the stored
receipt without a second provider call; a changed command conflicts.

A deleted root requires a receipt ID/digest, deletion timestamp, zero active
references/holds, and a purge deadline, but deletion completion deliberately
leaves `purgeEligibleAt` null. Once the deadline is due, the separate
`markUploadPurgeEligible` transaction strictly reloads the receipt and binds
its result version, cleanup/source/target lineage, aggregate epochs/counts/set
digests, governance, and retention identity. It then revalidates live
authority, applies the final fence, and atomically sets `purgeEligibleAt` to
repository server time with mandatory audit.

Successful purge-eligibility commit is the irrevocable linearization point for
cleanup of the already-objectless root tombstone. Later retention-policy
changes are prospective and cannot unarm that tombstone; independently retained
decisions, audit events, references, holds, and receipts remain governed by
their own evidence policy. If a future policy requires post-arming revocation,
that policy must replace TTL with a separately reviewed revalidating delete
worker before activation.

The root TTL is keyed by `purgeEligibleAt`, not `purgeAfter`. Its partial
predicate also requires the complete deleted-root receipt and zero-aggregate
shape, so deletion alone, a malformed tombstone, retention drift, a missing or
substituted receipt, or a live/non-deleted root cannot become TTL eligible.
Evidence collections do not inherit root cleanup.

## Atomic audit and evidence retention

Every persistent upload mutation, including delivery consumption, derives
audit actor, action, resource, before/after
state, root facts, command digest, request and correlation from actual
repository context and records. Callers cannot describe the audit event.
Root, decision/reference/hold/receipt evidence, and required audit commit or
roll back together in the same transaction.

Upload security evidence has a separate exact retention policy. It does not
inherit root purge. P3A1.3 activates no evidence purge authority and defines
no TTL index on upload decisions, deletion receipts, references, or holds.

Audit and evidence records exclude bytes, raw provider bodies, credentials,
signed URLs, unrestricted metadata, and storage keys. Internal actor identity
is preserved in the private audit record; owner projections remain bounded.

## Replay, projections, and failures

Intent, decision, reference, hold, and deletion commands bind exact normalized
facts to command and idempotency digests. Exact replay returns the original
result and does not append contradictory audit. A changed replay returns a
stable idempotency conflict. Root mutation uses version and aggregate CAS
predicates so only one concurrent transition wins.

Owner status and decision-history queries use explicit projections. They omit
owner IDs, source and target manifests, hashes, storage tuples, scanner and
policy internals, retention/hold/reference authority, audit facts, raw reason
codes, and evidence references. Raw persistence and Mongo driver failures map
to the bounded repository error vocabulary.

## Persistence and index contracts

P3A1.3 uses `uploads`, `upload_decisions`, `upload_deletion_receipts`, shared
`audit_events`, and the new durable `upload_references` and `upload_holds`
collections. Strict mappers require exact schema-v5 roots, schema-v4 decisions,
schema-v5 upload audit events, schema-v1 reference/hold documents, and
schema-v2 deletion receipts; they reject unknown fields and do not supply
trusted defaults for legacy/incomplete rows.

The manifest defines only indexes consumed by current repository shapes:

- partial unique source bucket/key binding, owner/state root lookup, non-TTL
  expired scan-lease discovery, exact actor-purpose intent replay, and a
  separately armed complete deleted-root TTL predicate;
- unique decision accepted order, decision idempotency, scan attempt/lease,
  and provider event identity;
- deletion receipt operation/idempotency uniqueness and completed lookup; and
- reference and hold upload/state lookups plus attach/apply and partial
  detach/clear idempotency uniqueness.

The manifest version is
`p3a1.3-upload-transactional-authority-v2`. Any old `ttl_uploads_purge`
definition on `purgeAfter` must be disabled/dropped before the new
`ttl_uploads_purge_eligible` definition is ever applied; a temporary missing
TTL is safe. Manifest presence is documentation, not runtime proof. No index
was created, dropped, applied, or reconciled.

## Deferred runtime phases

The next safe sequence remains:

1. P3A2 — isolated private storage adapter and exact source completion proof;
2. P3A3 — trusted scanning/media-governance adapters and normalized evidence;
3. P3A4 — live parent/reference/requester delivery resolution and transport;
4. P3A5 — separately reviewed Profile Avatar, Listing, Service/Gig, message,
   brief, credential, and delivery-evidence bindings.

No phase may activate a purpose until its size/count, MIME, parent authority,
retention, storage, governance, target, reference, hold, deletion, and delivery
policies and negative-security tests are separately approved. P3A1.3 itself
does not start P3A2 or any later product surface.
