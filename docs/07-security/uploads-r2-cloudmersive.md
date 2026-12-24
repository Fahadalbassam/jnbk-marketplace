---
title: "Uploads, R2, and Cloudmersive Security"
status: "P3.2D GOVERNED ORCHESTRATION — RUNTIME DISABLED — SECURITY REVIEW"
owner: "Security / Media Platform"
applies_to: "shared"
canonical: true
last_reviewed: "2026-09-01"
---

# Uploads, R2, and Cloudmersive

## P3.2D governed-media security boundary (2026-08-31)

P3.2D enforces `MALWARE_SCAN → MEDIA_INTEGRITY → IMAGE_SAFETY →
CONTENT_MODERATION → APPROVAL → DERIVATIVES`. Approval requires four distinct,
ordered, current `SAFE` decisions, three successful downstream work records,
one coherent source/policy/root-version/governance-epoch lineage, and seal v3.
No malware or inspection result alone grants derivative, finalization,
delivery, or publication authority.

| Threat | P3.2D control |
| --- | --- |
| Missing or hybrid production authority | Provider codes must classify to one coherent production bundle; missing image-safety or moderation returns `AUTHORITY_UNAVAILABLE` before enqueue/claim, with zero attempt and zero source/provider/image/storage calls |
| Owner impersonation | Durable methods require a runtime-branded `SYSTEM_WORKER` transaction context with stable command identity and no owner actor field |
| Stale/late result | Exact root/work/source/policy/provider/attempt/lease/principal/digest CAS is repeated after I/O; mismatch is an audit-only discard and cannot mutate newer truth or consume a retry |
| Collapsed or invented lineage | Malware SAFE records separate decision and integrity-queue root links in one transaction; decision epoch advances once, the queue link advances version only, and unknown-commit recovery requires both root audits plus the work audit |
| Lease overrun | Five-minute malware/governance and ten-minute derivative leases have no heartbeat; every expensive call requires its full hard budget plus a 30-second commit margin |
| Retry amplification | One immutable schedule origin permits only 1m/5m/15m/1h/6h claim slots and no sixth call; transaction retries and stale results do not increment the count |
| Premature derivative generation | Worker protocol v2 separates `INSPECTION_ONLY` from `DERIVATIVES_ONLY`; derivative mode requires four-SAFE approval and cannot be produced by inspection |
| Partial or ambiguous R2 write | 480/960/1600 targets use create-only immutable identity and exact readback proof; exact existing/ambiguous writes may reconcile, conflicts never overwrite/delete, and partial targets stay private on work v1 |
| Restart forgery | Persisted production target records and public digests are inert; restart re-reads the source, regenerates all slots, and repeats immutable R2 byte/readback reconciliation to mint fresh process-local brands before an exact same-object monotonic proof refresh; audit facts never authorize storage |
| Split finalization | All three freshly R2-proven production targets (or isolated test-fake authorities), target-set v2, root `FINALIZED`, work success, and audits commit in one short transaction |
| Audit leakage/replay | The strict work-audit variant stays in `audit_events`, binds every allowed fact to a canonical source-event digest, and excludes lease owner, raw attempt/lease IDs, object keys, filenames, payloads, image bytes/metadata, private URLs, credentials, and stacks |
| Recovery forgery | Dependency revalidation accepts only the closed stage/mode failure code and an exact replayed pair; intervening hold drift requires contiguous parsed apply/clear root audits with unchanged epoch/state/source/owner |

Strict v6/v7 coexistence prevents invented history. Ordinary upload writers
remain v6; only the hard-disabled internal path may CAS-upgrade an untouched,
eligible pre-claim `service_media` root to v7. A v6 root with an existing claim
or decision cannot enter P3.2D governance without separately authorized P3.4
migration proof. Work v1, decision v5, seal v3, the existing collections, and
existing indexes are reused; no index is applied.

All P3.2D proofs use injected provider, source, image, storage, clock, UUID,
transaction, and failure boundaries. Production resolvers remain hard-null.
No live Cloudmersive, R2, or Mongo call; HMAC export; route; callback; worker
scheduler; queue; public URL; `PUBLIC_BINDING`; delivery authority; or runtime
activation is introduced. Physical replica-set, index, selected-account,
Linux packaging, and fault proof remains P3.4.

## P3.2C inert adapters (2026-08-31)

P3.2C adds server-only `SERVICE_MEDIA_*` configuration, a concrete Cloudmersive malware adapter, and
R2 private-source / immutable-derivative adapters proved with injected fake transports only.
`resolveServiceMediaProviderStorageAdapters` remains hard `null`. Legacy coarse `R2_*` and
`CLOUDMERSIVE_*` env keys are ignored as non-authority by the broad application loader and rejected
by the focused P3.2C loader. Image-safety production authority stays deferred. No route, worker,
callback, or public delivery surface is activated.

The normative state, DTO, purpose, size/type, idempotency, delivery, and retention boundary is the [upload contract](../04-contracts/upload-contract.md); component sequencing is the [upload pipeline](../06-engineering/upload-pipeline-v2.md).

An R2 object existing is not evidence that it belongs to an authorized actor/parent, matches the intent, is malware-free, passed content policy, is safe to render, may be public, or remains deliverable. Each of those decisions is independently recorded and rechecked.

## State machine

```text
INTENT_CREATED
  → OBJECT_RECEIVED
  → QUARANTINED
  → SCAN_PENDING
  → SCANNING
  → SCAN_CLEAN
  → MODERATION_PENDING (when required)
  → APPROVED
  → FINALIZED

SCANNING → SCAN_ERROR → SCAN_PENDING (bounded server retry)
any pre-final state → REJECTED
any retained state → DELETION_PENDING → DELETED
```

Only `FINALIZED` content with an authorized active reference may be delivered. `SCAN_CLEAN` alone is not deliverable. Missing records, pending/error/rejected scans, policy mismatch, expired references, unavailable governance dependencies, object version/checksum mismatch, or absent retention configuration fail closed. Public avatars/listing/service images require approved public-purpose derivatives and moderation; identity/report evidence and message documents never become public.

Every transition is compare-and-set over upload ID, current state/version, exact R2 object version/checksum, attempt, and policy version where applicable. Duplicate matching work returns the original safe result; conflicting or out-of-order work denies and audits.

## Threat/control matrix

| Threat                                      | Mandatory control                                                                                                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arbitrary object/key overwrite              | opaque server key; private environment-scoped R2 namespace; one-key/one-write signed authorization; no client list/read/delete/copy                                                    |
| owner/parent/purpose rebinding              | immutable intent fields; authorize current parent on intent, completion, reference, and every delivery                                                                                 |
| MIME/polyglot/active-content bypass         | extension/client MIME treated as hints; magic/structure/decode checks; registered formats only; reject SVG/HTML/scripts/archives/encrypted documents                                   |
| oversized/decompression resource exhaustion | signed/verified content length, stream caps, pixel/page/depth/decompression limits, concurrency/byte quotas and `RL-UPLOAD`                                                            |
| forged/replayed scanner decision            | server-only adapter; upload+object version+checksum+attempt+policy binding; strict result schema; idempotency/replay record                                                            |
| scanner outage interpreted as clean         | timeout/error/ambiguous result remains quarantined; P3A1.3 reclaims only an exact expired active lease, while retry count/backoff/alert policy remains a deferred P3A3 activation gate |
| unsafe public promotion                     | malware clean plus purpose moderation and safe image decode/re-encode; strip EXIF; finalize exact approved bytes/derivatives only                                                      |
| private delivery/IDOR                       | reload authorized parent and governance; maximum-60-second exact-object signed URL or controlled proxy; safe headers/cache                                                             |
| stale access after participant removal      | current relationship check at delivery; invalidate future URLs/cache and mobile projection                                                                                             |
| deletion or legal-hold error                | versioned retention, scoped hold precedence, `DELETION_PENDING`, derivative/cache reconciliation and proof before `DELETED`                                                            |

## R2 boundary

- Development, test, and production use separate least-privilege credentials and storage namespaces. Cross-environment object access is forbidden.
- Quarantine/private originals have no public ACL or enumerable client namespace.
- Object keys contain no email, phone, user filename, listing title, or other PII and never appear in client DTOs/general logs.
- Upload authorizations expire within five minutes and bind method, one generated key, byte/type/checksum constraints where supported.
- Public delivery uses only approved derivatives through a controlled delivery hostname/cache policy. Originals, message documents, identity evidence, and report evidence remain private.

## Cloudmersive boundary

Cloudmersive is called only by a server worker using a least-privilege credential, explicit HTTPS destination, bounded request/response bytes, connect/read/total timeouts, unsafe-redirect denial, strict schema, correlation ID, and bounded retry/circuit policy. Raw results, credentials, and file content are excluded from client responses and general logs.

A normalized scan result is valid only for the exact upload ID, immutable purpose, R2 object version/checksum, scan attempt, scanner version, and policy version. Provider availability/configuration and sandbox proof are separate activation gates. No Cloudmersive call or configuration mutation occurs during G3.

## Avatar and face safety

An avatar is presentation, not identity proof. Public derivatives strip EXIF/location/device metadata. The pipeline performs no face recognition, face matching, emotion/demographic inference, or biometric-template creation. Safety moderation may operate only under an approved disclosed policy. `identity_evidence` can never be relabeled as an avatar without a new purpose-bound governed workflow.

## Legacy-file isolation

Legacy files are unverified inputs. Existing URLs, public ACLs, database references, or historical scanner flags do not meet v2 governance. Until an approved migration binds current owner/purpose/parent/retention, recomputes exact checksum/type/size, reruns current scan/moderation/transformation, and records an approved v2 reference, the file remains unavailable through v2 or isolated behind an explicitly reviewed read-only legacy control. G3 performs no legacy copy, scan, ACL change, or object mutation.

## Initiation and storage

- Authenticated actor, capability/purpose, parent ownership/participation, quota, rate, and risk gates precede upload initiation.
- Server assigns opaque upload ID/object key and immutable purpose/owner/parent metadata. Client filenames are display metadata only.
- Enforce byte limits, counts, declared type, extension, magic signature, structure/decompression limits, image decoding/re-encoding where approved, and checksum.
- Store in private quarantine R2 namespace with no public ACL. Client cannot choose bucket/key or convert private purpose to public.
- Direct upload credentials/URLs are short-lived, narrow to one key/size/type, and do not grant read/list/delete.

## Scan and governance

Cloudmersive requests/results are tied to upload ID/checksum and authenticated. Callback/worker routes use high-entropy rotating secrets or provider verification, size limits, replay/deduplication, and allowed state transitions. A scanner timeout/error remains blocked and enters retry/manual handling; a kill switch cannot silently auto-approve production content.

Governance records scanner versions/results, policy version, decision/reason, attempts, timestamps, and reviewer override. Overrides require scoped role, reason, step-up for sensitive content, audit, and cannot relabel known malware as safe without an approved exceptional process.

Expired-lease reclaim is a repository transition, not a TTL deletion or a
provider decision. It binds the current attempt and lease, changes only
`SCANNING/ACTIVE` to `SCAN_ERROR/ERROR`, and records mandatory audit. A future
retry uses a fresh attempt and lease for the same immutable source. No maximum
retry count, delay, backoff, or automatic worker policy is active in P3A1.3.

## Delivery

- App route or short-lived signed URL after current owner/participant/admin-purpose and governance checks.
- Bind to exact object/version, purpose, disposition/filename, expiry, and where practical viewer/session. Never expose raw bucket keys.
- Set safe `Content-Type`, `nosniff`, CSP/sandbox or attachment disposition for untrusted formats, and cache rules that prevent cross-user reuse.
- Chat attachments, deliverables, requirements, dispute evidence, verification, and admin snapshots each use their parent authorization. Possessing `uploadId` is insufficient.

## Retention and deletion

Unreferenced/quarantined/rejected content has a short cleanup schedule. Referenced content follows domain policy; dispute/identity evidence follows `OD-019`, legal holds, and audit. Deletion removes derivatives and invalidates delivery while preserving minimum audit metadata. Backups and CDN caches follow the same retention intent.

## P3.1 — Service media private upload foundation

P3.1 keeps all production upload runtime flags false and uses a fake transfer store only. Security properties proven in code:

- approved `service_media` policy remains valid while runtime inactive;
- default HTTP routes return `FEATURE_UNAVAILABLE` before Mongo writes or transfer issuance;
- server-owned object keys are non-enumerable and absent from owner DTOs, errors, and audit projections tested in P3.1;
- fake transfer URLs use the `fake-r2://` test scheme and never expose bucket names, credentials, or durable key truth;
- browser mutations use the existing origin/CSRF guard while Authorization-bearing requests use the mobile bearer/device-session guard;
- parent authority is exact Service/owner-bound and rejects cross-Service attachment in the transaction participant;
- active-source quota is enforced at reference time; incomplete intents do not consume slots;
- no Cloudmersive adapter, callback route, public ACL, worker principal, or real R2 credential path is introduced.

Physical R2, scanner, derivative-quality, and governance-evidence duration proof remain later activation gates.

## P3.2A — Governance contracts and work authority

P3.2A proves governance-work lease/CAS, stale-result fencing, normalized evidence boundaries, and `TEST_FAKE` storage proofs only. No Cloudmersive call, R2 adapter, Sharp execution, worker process, callback route, or public delivery is introduced. Governance evidence uses class `service-media-governance-evidence-v1` and is not erased by source-byte deletion eligibility alone.

## P3.2B — Authoritative image inspection and derivative engine

P3.2B proves on the current development host only:

- direct `sharp@0.35.4` with bounded loader surface (`JpegBuffer`, `PngBuffer`, `WebpBuffer` only);
- actual-byte format authority and strict source limits before decode;
- one-job child protocol with framed stdin/stdout bounds and timeout kill;
- frozen WebP derivative policy for exact `480/960/1600` logical slots with per-variant transform authority;
- local immutable conditional-write proof without real object storage;
- malware-safe precondition preserved for production inspection/derivative authority;
- staged/orphan derivative bytes remain non-authoritative when durable finalization fails.

No Cloudmersive invocation, real R2 credential path, Mongo mutation, index apply, scheduler, callback route, or public delivery is introduced. Linux/Docker native compatibility is requirement-defined and runtime-proof deferred.

## Tests

Upload without auth/parent ownership; key/path traversal; MIME/extension/polyglot mismatch; oversized/decompression bomb; SVG/HTML/script; duplicate checksum/context confusion; forged/replayed/out-of-order callback; scanner outage; pending/error delivery; upload ID/parent swap; signed URL replay/expiry; private bucket ACL; cache leakage; admin override abuse; orphan cleanup race; retention/legal hold; malicious filename/header injection; and log/DTO object-key leakage.
