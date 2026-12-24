---
title: "Upload Contract"
status: "P3.2D GOVERNED ORCHESTRATION — CODE PROVEN — RUNTIME DISABLED"
owner: "Media Platform / Security / Domain Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-09-01"
---

# Upload contract

## P3.2D governed Service-media orchestration (2026-08-31)

P3.2D composes the closed Service-media authorities in this exact order:

```text
MALWARE_SCAN
→ MEDIA_INTEGRITY
→ IMAGE_SAFETY
→ CONTENT_MODERATION
→ APPROVAL
→ DERIVATIVES
```

Approval requires four distinct, ordered, current `SAFE` decisions bound to
one source, policy, root-version, and governance-epoch lineage; the three
downstream work records must also be `SUCCEEDED`, and seal v3 must bind every
normalized evidence digest. Malware-clean or inspection-safe evidence alone
cannot authorize approval or derivatives.

| Contract | P3.2D behavior |
| --- | --- |
| Production authority | Missing image-safety or content-moderation authority returns `AUTHORITY_UNAVAILABLE` before enqueue/claim, consuming no attempt and making no source, provider, image, or storage call |
| Worker protocol | v2 has disjoint `INSPECTION_ONLY` and `DERIVATIVES_ONLY` jobs; inspection cannot emit derivative bytes, and derivative work requires four-SAFE plus approval |
| Root coexistence | Ordinary uploads remain strict v6; only the hard-disabled internal system path may CAS-upgrade an eligible pre-claim `service_media` root to strict v7, without synthesizing missing lineage |
| Malware successor | One required transaction records `SCANNING → SCAN_CLEAN` at the accepted-decision version/epoch, then an audited `SCAN_CLEAN → MODERATION_PENDING` version-only link and `MEDIA_INTEGRITY` enqueue; the work binds the second root version and unchanged epoch |
| Durable work | Existing `upload_governance_work` v1 is Mongo/session-backed and uses exact work/root/source/policy/provider/claim/lease CAS under branded `SYSTEM_WORKER` authority, never owner impersonation |
| Lease and retry | Five-minute malware/governance leases, ten-minute derivative leases, no heartbeat, pre-call operation budget plus 30-second margin, and immutable-origin 1m/5m/15m/1h/6h due slots with at most five issued claims |
| Partial derivatives | Exact private 480/960/1600 R2 results stage independently on work v1; production retries regenerate every slot and repeat immutable R2 readback/reconciliation before refreshing an exact same-object proof, while partial sets remain private and non-authoritative |
| Final commit | All three production targets require fresh process-local R2 proof brands (or isolated `TEST_FAKE` authority), then target-set v2, work success, root `FINALIZED`, and audits commit atomically; no partial root finalization is valid |
| Audit | A strict `upload_governance_work` audit variant is appended in existing `audit_events`, with system/null actor, canonical source-event replay digest, and no lease owner, raw IDs, object key, provider payload, bytes, URL, credential, or stack |

Blocked dependency recovery accepts only the closed stage/mode failure table and
the exact replayed root pair. Intervening hold apply/clear versions are admitted
only through a contiguous pair of parsed root audits with unchanged governance
epoch, state, source, and owner; unaudited root drift cannot mint a retry.

This is a code-level, injected/fake-Mongo proof only. Production resolvers stay
hard-null; no route, scheduler, queue, public binding, public URL, delivery
authority, live provider/R2/Mongo access, collection/index change, or index
application is introduced. Physical replica-set, selected-account, packaging,
and fault proof remains P3.4.

## P3.2C provider/storage adapters (2026-08-31)

P3.2C defines concrete server-only Cloudmersive malware and R2 adapter contracts with closed
production authority tuples and normalized failure mapping. P3.2D composes them only through the
hard-disabled internal boundary described above. Browser/mobile DTOs must not surface provider,
storage, key, digest, or credential facts.

An upload is a governed record, not an R2 object. Object existence, a successful PUT, a client MIME type, an image preview, or a Cloudmersive “clean” result alone never makes content safe, authorized, public, or deliverable.

Every upload is bound at creation to:

- immutable internal owner;
- allowed purpose;
- authorized parent resource and relationship;
- initial visibility class;
- expected bytes, declared type, and SHA-256 checksum;
- policy version and retention class;
- opaque server-generated upload ID and object identity.

The client never chooses a bucket, raw key, owner, scanner decision, moderation state, public status, or parent after initiation.

## Purpose registry and initial hard maxima

These are launch-candidate security maxima; a domain may lower them. Increasing a limit or adding a format requires security, scanner, rendering, storage, and abuse review.

| Purpose              | Accepted initial formats | Maximum per file/count   | Delivery class         | Additional decision                                                      |
| -------------------- | ------------------------ | ------------------------ | ---------------------- | ------------------------------------------------------------------------ |
| `avatar`             | decoded JPEG, PNG, WebP  | 5 MiB; one active        | public derivative only | malware scan, image decode/re-encode, moderation; no biometric inference |
| `listing_media`      | decoded JPEG, PNG, WebP  | 15 MiB; 10 per listing   | public derivative      | owner/capability, scan, image safety/moderation, listing state           |
| `service_media`      | decoded JPEG, PNG, WebP  | 15 MiB; 10 per service   | public derivative      | owner/capability, scan, image safety/moderation, service state           |
| `message_attachment` | JPEG, PNG, WebP, PDF     | 25 MiB; 5 per message    | private                | conversation participation, scan, content/contact policy                 |
| `reference_document` | PDF, DOCX, XLSX          | 25 MiB; domain count cap | private/participant    | parent participation, scan, forced safe download/viewer policy           |
| `report_evidence`    | JPEG, PNG, WebP, PDF     | 25 MiB; case policy cap  | restricted             | reporter/case binding, scan, evidence access/audit/legal hold            |
| `identity_evidence`  | JPEG, PNG, WebP, PDF     | 10 MiB; workflow cap     | restricted             | purpose-specific identity workflow, scan, strongest access/redaction     |

SVG, HTML, XML with active content, scripts/executables, archives, password-protected/encrypted documents, disk images, and unregistered formats are rejected. Extension and client MIME are hints; magic bytes, structural parsing, decode, decompression limits, and scanner policy decide.

## State machine

```text
INTENT_CREATED
  -> OBJECT_RECEIVED
  -> QUARANTINED
  -> SCAN_PENDING
  -> SCANNING
  -> SCAN_CLEAN
  -> MODERATION_PENDING   (when the purpose requires it)
  -> APPROVED
  -> FINALIZED

SCANNING -> SCAN_ERROR -> SCAN_PENDING (bounded server retry)
any pre-final state -> REJECTED
any retained state -> DELETION_PENDING -> DELETED
```

`SCAN_CLEAN` is not deliverable. `FINALIZED` is deliverable only when the upload has an active authorized parent reference, the current purpose/visibility policy permits delivery, retention/hold state permits it, and the request is authorized again.

Transitions are compare-and-set on upload ID, current state, object version/checksum, attempt, and upload `version`. Duplicate valid transitions return the original result. Out-of-order, wrong-object, wrong-attempt, or conflicting decisions fail and audit.

P3A1.3 implements expired `SCANNING` lease reclaim as one exact
upload/version/attempt/lease CAS. It marks the same attempt `ERROR` and does not
invent a retry deadline. A later approved retry moves through `SCAN_PENDING`;
each new scan start mints a fresh attempt and lease for the same immutable
upload/source lineage. Retry count, delay, backoff, and worker scheduling remain
deferred P3A3 policy and are not active production authority.

## Planned HTTP commands

| Command                             | Authorization and rate                                                                         | Idempotency/state                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `POST /api/v1/uploads/intents`      | principal, purpose capability, parent owner/participant, parent state, quota/risk; `RL-UPLOAD` | requires idempotency key; creates one immutable intent                                    |
| `POST /api/v1/uploads/:id/complete` | intent owner, same parent, live intent; `RL-UPLOAD`                                            | verifies exact R2 object version, bytes/checksum and moves to quarantine once             |
| `GET /api/v1/uploads/:id`           | owner, authorized parent participant, or scoped case operator                                  | safe status projection only                                                               |
| `POST /api/v1/uploads/:id/delivery` | current parent owner/participant/admin purpose plus `FINALIZED` governance                     | short-lived response; rate/audit by sensitivity                                           |
| `DELETE /api/v1/uploads/:id`        | owner where policy allows or scoped retention/admin action                                     | idempotent request; legal hold and referenced-resource policy override immediate deletion |

These paths are contract reservations, not activated routes during G3.

`RL-UPLOAD` initially permits at most 10 file intents/hour/user, with separate purpose byte/day, active-intent/concurrent-transfer, parent, checksum, device/network, and storage/scanner global budgets. Security/Operations may lower these maxima. A rate or quota denial occurs before issuing R2 authorization or calling a provider.

## Direct upload

- R2 quarantine storage is private with public ACL disabled.
- The server issues a method/key/size/type-constrained upload authorization lasting at most five minutes.
- It permits one object write and no list/read/delete/copy or arbitrary key access.
- Required checksum and content-length constraints are signed where supported and always verified server-side at completion.
- The server performs an authenticated metadata/HEAD check; it does not trust a client completion claim.
- A missing, changed, multipart-inconsistent, oversized, or checksum-mismatched object is rejected and never scanned/delivered.
- An object written without a matching live intent remains an inaccessible orphan for cleanup.

## Scan, moderation, and finalization

Cloudmersive interaction is server/worker-only. The adapter binds upload ID, exact object version/checksum, scan attempt, scanner version, and policy version. Timeouts, errors, ambiguous responses, unavailable provider, or unsupported content remain blocked in quarantine.

Public images require safe decode/re-encode and the applicable moderation decision after malware scan. Private documents may require content moderation by purpose but never skip malware/structure checks. A manual override requires scoped role, current policy, reason, step-up for sensitive evidence, immutable audit, and an allowed transition; it cannot casually relabel known malware.

Finalization copies or promotes only the exact approved object to a server-controlled finalized key, records its immutable version/checksum, creates approved derivatives, removes unsafe metadata where required, and updates the governed record. Failure is retryable by the server with the same idempotency identity; it never exposes a half-finalized object.

## Avatar and face policy

- An avatar is user-selected public profile media, not proof of identity.
- Do not run face recognition, face matching, emotion/demographic inference, or create biometric templates.
- Image moderation may detect prohibited/safety content only under an approved, disclosed policy.
- Strip EXIF/location/device metadata from public derivatives.
- A user cannot set another user's avatar or reuse `identity_evidence` as an avatar without a new purpose-bound upload and policy-approved transformation.
- Default/fallback avatars remain available when media is pending, rejected, or removed.

## Delivery

- Private delivery is through an authorized application route or a signed URL lasting at most 60 seconds, bound to exact finalized object version, safe filename/disposition, and purpose; sensitive classes prefer proxied delivery.
- Authorization reloads the current parent and relationship. Possession of `uploadId`, a previous message, or a stale signed URL is insufficient.
- Use safe `Content-Type`, `X-Content-Type-Options: nosniff`, cache controls, and attachment/sandbox behavior appropriate to the format.
- Never expose raw bucket/key names in DTOs, logs, analytics, or client-visible errors.
- Public URLs/CDN objects exist only for approved public-purpose derivatives. Original/quarantine/identity/evidence/message documents remain private.
- Revocation, participant removal, rejected moderation, expiry, or deletion invalidates new delivery immediately; cache purge follows the retention procedure.

## Retention, legal hold, and deletion

Exact class durations remain blocked by `OD-019`; activation requires a versioned retention value for every purpose. Missing retention configuration fails closed for new collection/release.

Quarantined, abandoned, rejected, scan-error, finalized, referenced, derivative, backup, and cache classes each have a cleanup job and observable proof. A legal hold pauses deletion only for the exact governed record/purpose and never broadens product access. Deletion removes originals and derivatives, invalidates delivery, clears unauthorized mobile/cache copies on sync, and preserves only minimum non-content audit evidence permitted by policy.

## Legacy-file handling

Legacy object existence, URL reachability, filename, legacy database reference, or prior public use does not satisfy the v2 contract. A legacy file is `UNVERIFIED_LEGACY` until a separately approved, idempotent migration:

1. inventories provenance/read-only source reference without copying in G3;
2. resolves an internal owner, exact purpose, authorized parent, visibility, retention class, and legal-hold state;
3. obtains and verifies exact bytes, size, detected type, checksum, and safe filename;
4. runs the current malware, decode, moderation, metadata-stripping, and governance policies;
5. writes a v2 governed record and finalized derivative/reference only after approval;
6. records source-to-v2 mapping, policy versions, audit evidence, rollback, and deletion responsibility.

Files that cannot satisfy every step remain unavailable to v2 clients or use an explicitly isolated read-only legacy process approved by Security and Legal; they are never silently grandfathered as safe. No legacy file is copied, rescanned, exposed, or mutated during G3.

## Idempotency and failure

- Intent creation, completion, scan request/result, moderation decision, finalization, reference attach/detach, and deletion each have a scoped idempotency identity.
- The canonical request/result digest includes upload ID, purpose, parent, object version/checksum, attempt, and policy version where applicable.
- Retrying with the same identity returns the original safe result; a changed digest conflicts.
- Storage/scanner/moderation outages do not auto-approve or make a pending object public.
- Client retries never directly invoke Cloudmersive or advance governance state.

See [upload pipeline](../06-engineering/upload-pipeline-v2.md) and [uploads/R2/Cloudmersive security](../07-security/uploads-r2-cloudmersive.md).

## P3.1 — Service media private upload foundation

P3.1 versions the `service_media` purpose for private source completion only. Runtime remains disabled in production composition; approved policy definitions exist while `RUNTIME_ENABLED_UPLOAD_PURPOSES` stays empty.

### P3.3 pre-publication Service-media binding

An active Service-media `PARENT_BINDING` uses upload-reference schema v3. In
addition to the v2 subject, order, governance epoch, and attach command, it
captures immutable attachment-time `sourceManifestDigest`,
`governanceSealDigest`, and `targetSetDigest`; reorder records a separate
`lastOrderCommand` and never rewrites those attachment facts. Active v2
references fail closed for readiness and remain detachable; migration is
deferred to P3.4.

Attach, detach, reorder, the Service ordered IDs, upload-root reference CAS,
sanitized audits, and Service command-idempotency completion are one Mongo
transaction. Zero through ten images are allowed. Readiness revalidates current
persisted production four-SAFE, seal-v3, and exact 480/960/1600 target authority
without invoking governance, storage, or image work. It creates neither
`PUBLIC_BINDING` nor `PUBLICATION_READY`.

| Contract                | P3.1 value                                                                                                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accepted declarations   | JPEG, PNG, WebP MIME allowlist; extension and client MIME remain hints until authoritative P3.2 decode proof                                                                |
| Per-source maximum      | 15 MiB                                                                                                                                                                      |
| Structural limits       | 4096 px max edge, 20 MP decoded pixels, reject animated/multi-frame until P3.2 decode proof                                                                                 |
| Active quota            | 10 references and 150 MiB active source bytes per Service                                                                                                                   |
| Parent authority        | stable generation 1 from immutable Service creation identity; not `Service.version`                                                                                         |
| Object identity         | server-generated opaque key; clients never choose bucket/key                                                                                                                |
| Transfer                | fake in-memory capability only; owner DTO exposes method/URL/headers/expiry/maxBytes only                                                                                   |
| HTTP routes             | `POST /api/v1/uploads/intents`, `POST /api/v1/uploads/:id/complete`, `GET /api/v1/uploads/:id` reserved and fail `FEATURE_UNAVAILABLE` before writes in default composition |
| Transaction participant | caller-session attach/detach authority only; no Service route wiring                                                                                                        |

Incomplete intents do not consume an active quota slot. The P3.1 fake completion harness binds observed magic-signature MIME, byte length, SHA-256, immutable fake-object version, and replay authority inside the governed upload record. It never produces `SAFE`, `FINALIZED`, public, or deliverable authority; authoritative bounded decode and image governance remain P3.2 gates.

## P3.2A — Governance contracts and work authority

P3.2A adds server-internal governance-work authority (`SYSTEM_WORKER` / `service-media-governance-worker-v1`), bounded normalized evidence on decision v5, seal v3 evidence binding, root v6 retention event clocks, and exact service-media derivative target-set v2 (`THUMBNAIL=480`, `PREVIEW=960`, `PRIMARY=1600` WebP only).

| Contract | P3.2A value |
| --- | --- |
| Work collection | `upload_governance_work` strict v1 (`_id === workId`) |
| Retry schedule | 1m / 5m / 15m / 1h / 6h; max 5 processing attempts |
| Lease/CAS | `(principalCode, leaseOwnerId, leaseId)` tuple + work/root/source/policy fences |
| Evidence | Typed inline normalized evidence only; no raw provider bodies |
| Derivatives | Exact three-target completeness; per-variant transform-authority digest required |
| Fake boundary | `TEST_FAKE` provider/storage markers only; runtime disabled |

`DERIVATIVES_READY` does not imply `PUBLICATION_READY`. No `PUBLIC_BINDING` is created in P3.2A.

## P3.2B — Authoritative image inspection and derivative engine

P3.2B adds server-internal actual-byte JPEG/PNG/WebP inspection, bounded Sharp 0.35.4 one-job child processing, frozen `service-media-derivatives-v1` WebP generation for exact logical slots `480/960/1600`, and local immutable proof only. Runtime remains disabled; no R2, Cloudmersive, scheduler, or public delivery.

| Contract | P3.2B value |
| --- | --- |
| Authoritative format | actual validated bytes only; client filename/extension/Content-Type are non-authoritative after transfer |
| Source limits | 15 MiB max bytes; 4096 px max oriented edge; 20,000,000 decoded pixels; reject animation/multi-frame |
| Inspection engine | `service-media-sharp-inspection-v1` with bounded one-job child protocol and native fingerprint binding |
| Derivative engine | `service-media-sharp-derivatives-v1`; WebP quality 82; no upscaling; metadata stripped; three distinct logical slots mandatory |
| Malware precondition | production decode/transform requires current lineage-matched `MALWARE_SAFE`; inspection success does not imply malware safety |
| Storage proof | local `TEST_FAKE` conditional write/read/hash only; staged/orphan bytes remain non-authoritative |

`IMAGE_INSPECTION_SAFE` does not imply `MALWARE_SAFE`, `DERIVATIVES_READY`, or `PUBLICATION_READY`.

## Required tests

Test absent/foreign parent; capability without ownership; parent/child/upload ID swap; arbitrary bucket/key/path traversal; expired or overbroad signed PUT; extension/MIME/magic/polyglot mismatch; decompression/zip bomb; active SVG/HTML/script; malformed image/document; oversized/multipart/checksum mismatch; orphan object; duplicate/out-of-order completion; forged/replayed/wrong-attempt scan result; scanner outage/timeout/ambiguous clean; pending/error delivery; moderation bypass/override abuse; EXIF leakage/face-inference absence; private/public key mix-up; signed URL expiry/replay/cache leak; filename/header injection; participant removal; legal hold/deletion race; derivative orphan; mobile resume with expired intent; and raw key/provider payload leakage.
