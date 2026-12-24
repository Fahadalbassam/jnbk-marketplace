---
title: "Upload Pipeline v2"
status: "P3.2D GOVERNED ORCHESTRATION — CODE PROVEN — RUNTIME DISABLED"
owner: "Media Platform / Engineering / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-09-01"
---

# Upload pipeline v2

## P3.2D orchestration and persistence boundary (2026-08-31)

The internal coordinator preserves one non-skippable sequence:
`MALWARE_SCAN → MEDIA_INTEGRITY → IMAGE_SAFETY → CONTENT_MODERATION → APPROVAL
→ DERIVATIVES`. Four ordered, lineage-current `SAFE` decisions, three
successful downstream work records, and seal v3 are required before derivative
generation. In production, either missing safety authority returns
`AUTHORITY_UNAVAILABLE` before claim and before all source/provider/image/R2
I/O.

The executable flow is deliberately split into short database transactions and
outside-transaction work:

1. A branded `SYSTEM_WORKER` transaction reads a coherent root/work snapshot,
   applies exact CAS, issues one bounded claim, and appends sanitized audit.
2. Source reads, provider calls, Sharp child work, HMAC/key authorization, and
   R2 operations occur only after the transaction closes and only when the
   remaining lease exceeds the full operation budget plus 30 seconds.
3. A short result transaction re-reads and CAS-matches every root, work, source,
   policy, provider, attempt, lease, principal, expiry, and digest fence.
   Mismatch produces audit-only stale discard and cannot consume a newer slot.
   Malware `SAFE` uses two root links inside that transaction: the decision
   commits `SCAN_CLEAN` at `N+1/E+1`, then integrity scheduling commits
   `MODERATION_PENDING` at `N+2/E+1`; its work and enqueue audit bind the latter
   pair, while the decision remains bound to the former.
4. Image worker protocol v2 runs either `INSPECTION_ONLY` or
   `DERIVATIVES_ONLY`; the former emits normalized facts and no derivative
   bytes, while the latter is unreachable before four-SAFE approval.
5. Each exact 480/960/1600 create-only R2 proof is staged privately with a
   work-only CAS. Existing exact or ambiguous-but-proven writes are reconciled;
   conflicts fail closed, and partial success remains private for re-entry.
   On a production retry or restart, durable target manifests are inert: the
   coordinator re-reads the source, regenerates every slot, and repeats the
   immutable R2 readback/reconciliation path before replacing only an exact
   same-object proof with a monotonic fresh proof.
6. Finalization requires all three fresh process-local production R2 brands
   (or the isolated `TEST_FAKE` authority), then atomically commits target-set
   v2, root `FINALIZED`, work `SUCCEEDED`, staged-target disposition, and
   audit. Storage/HMAC work never occurs in this final transaction.

Work v1 is now Mongo/session-backed; it retains the immutable source/policy
origin, bounded claim history, exact lease lineage, retry state, and at most
three staged targets. Malware and ordinary governance leases are five minutes,
the derivative lease is ten minutes, and there is no renewal/heartbeat. Claims
are due from one immutable origin at 1m/5m/15m/1h/6h, maximum five; failed CAS,
stale results, and database callback retries do not consume another attempt.
Dependency-block revalidation replays accepted-decision links plus only exact
operator or contiguous hold-root audit links. Hold transitions advance root
version without advancing governance epoch; arbitrary current-pair drift is
never accepted as recovery authority.

Root schemas coexist behind a fail-closed gate. Existing writers stay on v6.
Only the disabled internal P3.2D path may CAS-upgrade an eligible pre-claim
`service_media` root with a current source and empty legacy target set to v7.
It creates no synthetic attempt, decision, seal, or evidence history. Work v1,
decision v5, seal v3, existing collections, and existing indexes are reused.

Governance-work events use the strict work variant in existing `audit_events`.
Each insert and unknown-commit replay lookup is session-bound and binds
`(sourceSystem, sourceEventDigest)` plus stable command identity. Runtime
composition remains hard-null: tests inject fakes and open no real provider,
R2, Mongo, route, scheduler, queue, or public-delivery surface. Physical
transaction/index/runtime proof remains P3.4.

## P3.2C adapter seam (2026-08-31)

P3.2C implements inert Cloudmersive malware and R2 source/derivative adapters behind
`resolveServiceMediaProviderStorageAdapters`, which always returns `null`. Adapters accept injected
fake HTTP/S3 transports in unit tests only. Conditional `PutObject` with `IfNoneMatch: "*"` plus
HEAD / If-Match GET / local SHA-256 / final HEAD is the immutable derivative proof path. The
hard-disabled P3.2D boundary now consumes these interfaces; P3.2C itself does not schedule work or
persist evidence.

This plan implements the governed [upload contract](../04-contracts/upload-contract.md) over private Cloudflare R2 quarantine/finalized namespaces and a server-side Cloudmersive adapter. It performs no object, provider, schema, or data mutation during G3.

## Components

| Component                  | Responsibility                                                                              | Forbidden responsibility                                                |
| -------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| upload route adapter       | authenticate, strict DTO, invoke upload service, serialize safe DTO                         | constructing keys, trusting client completion, calling scanner directly |
| upload application service | parent authorization, purpose/quota/risk/rate, state/CAS/idempotency                        | public delivery before governance                                       |
| upload repository          | governed record, versioned transitions, leases, reference and retention state               | returning unrestricted persistence models                               |
| R2 adapter                 | narrow signed PUT/GET, exact metadata/version/checksum, private copy/delete                 | deciding safety/authorization                                           |
| scan worker                | claim quarantined work, fetch exact bytes/version, invoke scanner adapter, normalize result | auto-approving errors or client-selected objects                        |
| Cloudmersive adapter       | server credential, bounded request/response, timeout/retry/correlation, normalized decision | returning raw provider payload to user/general logs                     |
| moderation worker/operator | purpose policy and reviewed decision                                                        | bypassing malware result or changing owner/purpose                      |
| finalizer                  | exact approved object promotion/derivatives/metadata stripping                              | making originals/evidence public                                        |
| delivery service           | reload parent authorization/governance, proxy or narrow signed URL                          | treating upload ID/object existence as authority                        |
| retention worker           | policy/hold-aware delete and proof                                                          | broad/unscoped deletion                                                 |

## Storage layout

Use environment-separated R2 credentials and namespaces/buckets so development, test, and production cannot address one another. Raw keys are server-generated and internal. A conceptual layout is:

```text
quarantine/<environment>/<uploadId>/<random-object-version>
finalized/private/<environment>/<uploadId>/<approved-version>
finalized/public-derivatives/<environment>/<uploadId>/<derivative-version>
```

This is an internal pattern, not a client contract. Do not encode email, phone, user-supplied filename, listing title, or other PII in a key. R2 public access is disabled for quarantine/private originals. Public delivery uses only approved derivatives through a controlled hostname/cache policy.

## Governed record minimum

The upload repository needs:

- opaque upload ID, version, state;
- immutable owner user ID, purpose, parent type/ID, initial visibility;
- safe display filename, declared/detected type, expected/observed byte size, SHA-256;
- internal quarantine/final object key + provider object version, encrypted/protected from DTO/log projection;
- intent expiry, state timestamps, attempt/lease data;
- scanner provider/version, normalized result class, result digest/correlation, scan policy version;
- moderation policy/version/decision and restricted reviewer evidence;
- derivative manifests/checksums;
- reference status/count or explicit parent reference;
- retention class/version, expiry, deletion state, legal-hold reference;
- idempotency/correlation/request IDs and audit links.

Field/index details join the canonical database and index plans. State writes use expected version/current-state predicates.

## End-to-end sequence

### 1. Create intent

The service resolves principal, parent, capability, ownership/participation, parent state, purpose policy, count/byte quota, entitlement where applicable, risk, and `RL-UPLOAD`. It validates `UploadIntentRequestV1`, creates an immutable governed record idempotently, generates the quarantine key, and issues a one-write authorization lasting no more than five minutes.

### 2. Upload direct to quarantine

The client writes only the signed object. R2 confirms storage, not safety. The object remains private and unavailable. An expired/failed intent requires a new intent; the client cannot extend or retarget it.

### 3. Complete and verify

The authenticated owner submits completion. The server reloads parent authorization and intent, obtains exact R2 metadata/object version, verifies size/checksum/content constraints, and atomically records `OBJECT_RECEIVED` then `QUARANTINED`. A durable outbox event schedules scanning. Orphan/mismatched objects remain unavailable and are queued for cleanup.

### 4. Scan

A worker leases a `SCAN_PENDING` record, transitions to `SCANNING`, retrieves the exact quarantined object under a server credential, and invokes Cloudmersive with bounded bytes/time and correlation. It validates the response, stores normalized evidence/digest, and emits `upload.scan_completed`.

Timeout, invalid/ambiguous response, provider outage, or worker crash produces
`SCAN_ERROR` or an expired lease; it never produces clean. P3A1.3 reclaims an
expired active lease through one exact CAS and marks that same attempt `ERROR`.
A later scan start uses a fresh attempt and lease bound to the same immutable
upload/source lineage. Maximum attempts, retry delay/backoff/jitter, exhaustion
alerts, and worker scheduling require an approved P3A3 policy and are not
active in this foundation.

### 5. Decode/moderate

Registered images are decoded under pixel/dimension/decompression limits and re-encoded. Public media strips EXIF and requires the appropriate moderation policy. Avatar moderation performs no face recognition or biometric inference. Restricted evidence follows its purpose policy and never becomes a public-media candidate.

### 6. Finalize

After all required decisions are `APPROVED`, the finalizer copies/promotes the exact object version to a server-generated private final location, produces registered public derivatives where allowed, verifies final checksums, records the manifest, and atomically transitions to `FINALIZED`. Partial derivatives remain unreferenced and are cleaned/retried idempotently.

### 7. Attach reference

The parent domain service verifies upload owner/purpose/parent/state again and atomically adds the authorized reference. An upload cannot be rebound to a different message, listing, service, report, identity workflow, or visibility by changing a request field.

For P3.3 Service drafts, the parent-domain application reads only persisted
governance truth. It requires reference schema v3 and exact production
four-SAFE, current seal-v3, source generation, and complete 480/960/1600 target
set authority. Attach/detach/reorder use the caller's required Mongo session;
Service CAS, reference/root CAS, ordered-set audit digests, audit writes, and
Service idempotency completion commit atomically. Detach remains available for
owned stale, held, or rejected media and never deletes bytes. Reorder changes
only order authority and preserves attachment-time governance evidence.

GET/readiness performs no repair, scheduling, provider call, R2 operation, or
image work. Test-fake governance authority is rejected by the production path.
Active v2 references are reported unavailable/not-ready rather than omitted or
promoted. Public binding, signed delivery, and publication readiness remain P4.

### 8. Deliver

The delivery service loads the governed upload through its current authorized parent, confirms `FINALIZED`, active reference, allowed purpose/visibility, retention/hold state, and safe headers. It returns/proxies the approved bytes or creates a maximum-60-second exact-object signed URL. Every restricted evidence delivery is audited.

### 9. Retain/delete

Workers evaluate the versioned retention policy and legal hold, mark `DELETION_PENDING`, remove derivatives/final/quarantine objects, invalidate caches/URLs, prove absence/reconcile failures, and mark `DELETED`. Exact durations remain blocked by `OD-019`; missing configuration prevents activation.

### 10. Migrate legacy files only through governance

Legacy files are inventoried by read-only source reference during planning. A later approved migration resolves owner/purpose/parent/visibility/retention/hold, fetches exact bytes into quarantine, computes the v2 checksum, applies current scanning/decoding/moderation/metadata policies, and finalizes only approved content. The migration uses an idempotent source-reference mapping and produces rollback/audit evidence. It never treats a legacy URL/object/reference as clean or public by default. No legacy object work occurs in G3.

## Failure matrix

| Failure                                   | State/result                               | Retry owner                                                              | Safety property                           |
| ----------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------------- |
| signed PUT expires                        | intent remains/ends unusable               | client requests new intent                                               | cannot broaden old authorization          |
| object absent or metadata mismatch        | no completion; safe rejection/expiry       | client only after correction/new intent                                  | no scan/delivery                          |
| R2 metadata/read outage                   | remain quarantined/pending                 | server bounded retry                                                     | no clean inference                        |
| Cloudmersive timeout/error/invalid schema | `SCAN_ERROR`                               | deferred P3A3 retry/alert policy; no active automatic schedule in P3A1.3 | fail closed                               |
| worker crash/lease expiry                 | state reclaimed through CAS                | worker                                                                   | one logical transition despite duplicates |
| malware/prohibited type/content           | `REJECTED`                                 | no automatic client retry of same object                                 | no finalization/delivery                  |
| moderation backlog                        | `MODERATION_PENDING`                       | worker/operator                                                          | private and unavailable publicly          |
| final copy/derivative failure             | approved but not `FINALIZED`               | finalizer with same idempotency identity                                 | no half-final delivery                    |
| parent removed/participant revoked        | delivery/reference denied                  | domain workflow                                                          | stale link cannot grant access            |
| deletion object failure                   | remain `DELETION_PENDING`, alert/reconcile | retention worker                                                         | never claim deletion proof prematurely    |

## Provider boundary

Cloudmersive credentials are server-only and least privilege. Configure explicit HTTPS host/port, connect/read/total timeout, response byte/schema caps, no unsafe redirects, bounded retries, circuit/degraded-state behavior, credential rotation, provider correlation, and redacted logs. Store only normalized decision evidence needed for governance/audit/diagnostics under retention policy.

Cloudmersive configuration or sandbox proof does not activate upload delivery. No Cloudmersive call occurs in G3.

## Observability

Metrics: intents, completion/mismatch/orphans, bytes by safe purpose class, queue/lease age, scan latency/result/error/retry, moderation age/outcome, finalization latency/errors, delivery authorization denials, signed URL issue, deletion age/failures, R2/Cloudmersive availability, and rejected format/size classes. Use low-cardinality labels.

Correlated logs/audit include request ID, internal actor where permitted, upload ID in restricted logs, purpose, parent type, transition/from-to, result class, policy/scanner version, provider correlation ID, and sanitized reason. Never log raw PII, filenames where sensitive, object keys, URLs, credentials, file bytes, raw provider payloads, or evidence content.

## Implementation passes

1. schemas/DTOs/state transition tests and in-memory adapter fixtures;
2. upload repository/idempotency/CAS/outbox;
3. private R2 intent/completion adapter in isolated test environment;
4. scan worker and mocked Cloudmersive contract;
5. approved sandbox proof without production data;
6. moderation/image transformation;
7. finalization/reference/delivery;
8. retention/hold/deletion reconciliation;
9. web/mobile, abuse, negative-security, outage, and rollback closure.

Each pass has a kill switch that leaves content less available, never auto-approved.

## P3.1 — Service media private upload foundation

P3.1 adds the minimum `service_media` policy, stable parent authority, fake transfer boundary, and source-bind persistence without activating production runtime, R2, Cloudmersive, workers, or publication.

| Component                        | P3.1 responsibility                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `policy`                         | `service_media` JPEG/PNG/WebP declaration allowlist, 15 MiB source cap, deferred 4096/20 MP decode contract, 10-reference/150 MiB quota |
| `service-media-parent-authority` | generation-1 digest from Service creation identity                                                                                      |
| `object-key` / `transfer`        | server-owned locator minting and fake PUT capability with owner-safe projection                                                         |
| upload routes                    | strict JSON, browser-CSRF/mobile-bearer separation, idempotency, bounded errors; default `FEATURE_UNAVAILABLE`                          |
| transaction participant          | quota/parent-checked reference delta inside caller Mongo session; no nested coordinator transaction                                     |
| repository                       | source bind CAS, reference attach authority, audit mandatory                                                                            |

No index apply, purge worker, derivative transform, scanner call, or public delivery occurs in P3.1. Later passes reuse the same governed record and fake harness proofs before physical R2 activation.

## P3.2A — Governance contracts and work authority

P3.2A introduces `upload_governance_work` with server-internal lease/CAS, five-attempt retry scheduling, normalized evidence contracts, and exact `480/960/1600` WebP derivative target-set v2 validation. Runtime remains disabled; four governance-work indexes are declared reserved/inactive only.

## P3.2B — Authoritative image inspection and derivative engine

P3.2B adds bounded actual-byte container classification, a one-job Sharp child for inspection and derivative generation, frozen production transform policy digests bound to native fingerprint, and local immutable derivative proof. Components remain server-internal and runtime-disabled:

| Component | P3.2B responsibility |
| --- | --- |
| `image-container` | authoritative JPEG/PNG/WebP byte parser and resource limits before child spawn |
| `image-inspection` | malware-preconditioned inspection orchestration and normalized evidence |
| `image-worker-entry.mjs` | one bounded inspect/derive job; no network; terminates after one job |
| `derivative-engine` | local staged WebP proofs and target-set v2 commit candidate construction |
| `transfer` | binds observed bytes via container classification; declared MIME non-authoritative after issue |
| `manifest` | production target-manifest v2 construction and validation helpers |

No orchestrator, R2 adapter, Cloudmersive call, public URL, or publication activation occurs in P3.2B.

## Acceptance

No route activates until purpose/format/size/count/retention policy exists; parent authorization and rate tests pass; quarantine is private; object/version/checksum binding is proven; scanner failures remain blocked; moderation/public derivative rules pass; delivery reloads authorization; legal-hold/deletion behavior is observable; raw keys/provider payloads are absent from DTO/logs; and rollback leaves existing governed content safe.

See [upload security](../07-security/uploads-r2-cloudmersive.md).
