---
title: "MongoDB v2 Migration Strategy"
status: "G3 CONTRACT - OWNER REVIEW"
owner: "Data / Architecture / Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# MongoDB v2 migration strategy

## Current gate

G3 is documentation only. It performs no MongoDB connection, collection/index
creation, validator change, schema/data backfill, cleanup or production
mutation. This strategy authorizes no migration by itself.

The later migration system implements the canonical
[Database v2](database-v2.md), [Index plan v2](index-plan-v2.md) and
[repository pattern](repository-pattern.md). Identity migration follows the
[Auth0 and internal identity contract](../04-contracts/auth-identity-contract.md).

## Environment targets

Only secret `mongodb+srv://` URIs are accepted.

| Environment | Deployment | Database | Migration readiness |
|---|---|---|---|
| Development | `cluster0` | `jnbk_v2_dev` | target named; credentials/host remain secret |
| Test | `cluster0` | `jnbk_v2_test` | owner-locked; separate least-privilege user; live recon deferred |
| Production | `JNBKmarketplace` | `jnbk_v2_prod` | target named; every mutation needs a later approved window |

The migration runner validates the selected environment and URI database name
against a non-secret allowlist before any write. It refuses an empty,
admin/test/default database name, a non-SRV URI, environment mismatch or a
production target without an explicit production change token.

Each environment uses a separate time-bounded least-privilege migration user.
The application runtime user cannot create/drop indexes, validators or
collections and cannot run migrations. Credentials are never shared across
environments or printed in logs/evidence.

## One canonical migration contract

There is one ordered, immutable migration manifest for all environments. A
migration is identified by:

```text
sequence
stable migrationId
manifestVersion
description
kind = schema | index | additive_data | encryption | cleanup | cutover
preconditions
forward operation
postconditions and reconciliation queries
rollback/forward-fix procedure
risk class
expected collection/index scope
owner/reviewer approvals required
artifact/source digest
```

After a migration is applied in any environment, its ID/content digest is
immutable. A correction is a new migration. Environment-specific scripts or
manual shell commands that change field meaning, uniqueness or indexes are
forbidden.

Execution evidence is written to the deployment/release evidence store and a
sanitized append-only `audit_events` record with machine actor, migration ID,
artifact digest, environment/database code, result, counts/digests and server
time. It never includes a URI, username, secret, raw PII or sampled document.
This uses the existing collection catalog; no uncontracted migration collection
is introduced.

### Singleton, receipt and checkpoint authority

The approved release control plane is the authoritative migration coordinator.
Before a runner obtains any write credential, it atomically acquires a
singleton lock keyed by environment+database, records runner/release identity
and bounded lease, and prevents a second run. Lease renewal/loss is fail-closed;
the runner stops between bounded operations. Exact control-plane product and
credentials are release configuration, not invented in G3.

The target database provides an independent durable receipt:

- an applied migration appends `audit_events` with
  `eventClass:"schema_migration"`, `sourceSystem:"jnbk_migration"` and a unique
  keyed `sourceEventDigest` of migration ID+artifact digest;
- the receipt uses `retentionClass:"migration_control"` and has no
  `purgeAfter` for the database lifetime; it contains no PII or secret;
- duplicate ID with the same artifact/postconditions is an idempotent success;
  a different artifact digest is a hard stop;
- each additive-data batch commits target writes and its append-only checkpoint
  receipt in the same MongoDB transaction, keyed by migration ID+source
  interval+transform digest; and
- after crash/unknown result, the runner checks the exact target
  postconditions/receipt before retrying. Index/validator operations that
  cannot share a transaction are intrinsically named/idempotent and reconcile
  actual metadata before appending the receipt.

The external release evidence is supplemental; the manifest plus target
receipt prevents replay after control-plane history rotation. A lock alone
never marks a migration applied.

## Migration classes

| Class | Default policy | Rollback posture |
|---|---|---|
| New collection/validator | additive; validator begins at reviewed compatibility level | stop new writes; keep empty/additive collection until separate removal approval |
| New index | duplicate/type preflight; capacity-aware build; no automatic drops | route application away; index removal is separate destructive approval |
| Additive field/backfill | old readers tolerate absence; new readers support old/new during bounded window | stop writer/backfill; revert read preference or forward-fix |
| Rename/retype | expand -> dual-read -> verified backfill -> switch -> later contract | switch reads back while old field remains; destructive contraction later |
| Encryption/key rotation | versioned ciphertext; bounded dual-key read; no plaintext staging | retain old key/version until reconciliation and approved retirement |
| Cleanup/deletion | final separate phase after retention, dependency and hold proof | prefer recoverable quarantine; irreversible purge requires backup/restore proof and explicit approval |
| Cutover | feature/route flag, health and reconciliation gates | disable new path, restore prior reader/writer within compatibility window |

Production rollback favors forward-compatible application rollback and
forward-fix. A migration must not promise reversal when data deletion or
external side effects make it impossible.

## Required sequence

### Phase 0 - Read-only inventory

- Confirm branch/release artifact and expected source digest.
- Validate non-secret environment target; never print the URI.
- Inventory collections, validators, indexes, approximate counts, schema
  versions and legacy source provenance with read-only least privilege.
- Inventory supported Atlas/driver transaction, index and encryption
  capabilities.
- Record unknown fields/types and duplicate candidates using counts/digests,
  not raw PII.

**Stop if:** target/environment is ambiguous, test deployment is absent,
credentials are broader than approved, production differs materially from the
reviewed inventory, or read-only evidence would expose secrets/PII.

### Phase 1 - Canonical schema/index preparation

- Generate the exact 37-collection validator/index plan from one manifest.
- Separate the 31 active core/security proposals from the six deferred
  monetization collections.
- Preflight every unique index for duplicates and unexpected types.
- Verify legal-hold/retention fields before any TTL index can act.
- Plan index capacity and rollback order.

The six deferred collections may be structurally prepared only if the approved
migration explicitly includes them. Their repositories/feature flags remain
inactive and reject writes. Structural preparation does not approve
subscriptions, billing or entitlements.

**Stop if:** any duplicate would require guessing an owner/identity,
auto-merging by email, deleting records, or weakening uniqueness.

### Phase 2 - Development application

- Apply the manifest to `cluster0` / `jnbk_v2_dev` using the development
  migration principal.
- Create only additive collections, validators and indexes.
- Run repository contract, index query-shape, transaction, encryption,
  projection, CAS/idempotency, transactional outbox, socket-ticket atomic
  replay, immutable upload binding/scan, TTL/hold and negative authorization
  tests.
- Re-run fixtures only through opaque sandbox-run cleanup inside the declared
  `jnbk_v2_dev` database, after environment verification, count preview and
  exact generated-ID allowlisting; never drop or broadly clear the database.
- Capture sanitized manifest/index/count/reconciliation evidence.

**Rollback point:** disable the new code path and retain additive structures
for inspection. Do not drop them merely to make the test green.

### Phase 3 - Test application

Blocked until the owner supplies the test Atlas deployment name/host via the
approved secret/configuration process. It must not be inferred from `cluster0`
or production.

Once supplied:

- apply the identical manifest to `jnbk_v2_test`;
- use separate test migration/runtime users;
- run integration, concurrency, adversarial auth/IDOR, web/mobile contract,
  migration replay and rollback drills;
- use only `OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE` aliases in committed
  fixtures/docs; actual values remain in ignored local config;
- tag generated records with opaque sandbox run IDs; preview and allowlist
  exact IDs for cleanup; and
- prove cleanup never selects production and respects security evidence/hold.

**Rollback point:** disable the test feature/cutover flag, revoke test sessions,
and retain sanitized evidence. No broad database drop is implied.

### Phase 4 - Identity foundation

For new v2 authentication:

1. create server-generated immutable internal `userId`;
2. create one exact `identity_links` mapping from cryptographically validated
   Auth0 issuer+subject;
3. create minimal `users` and `profiles` state;
4. enforce the lifetime unique issuer+subject principal index; and
5. create sessions only after the exact mapping resolves.

For a legacy account considered for migration:

- derive a candidate only from authoritative, validated provenance;
- query exact issuer+subject across active/historical links and applicable
  enforcement tombstones; only a never-seen principal may auto-provision;
- never auto-link from matching email, phone, name or Auth0 metadata;
- require an explicit verified reconciliation/linking workflow when exact
  issuer+subject evidence is unavailable;
- place ambiguous candidates in a restricted reconciliation report/case with
  opaque references;
- do not create two active mappings or rewrite a link's `userId`;
- enforce lifetime unique issuer+subject so a revoked/superseded principal
  cannot be inserted for another internal user; and
- preserve deletion/enforcement tombstones as distinct purposes.

A user/profile/link partial write never authenticates. Use a verified
transaction or a recoverable provisioning state whose readiness query excludes
the partial account.

### Phase 5 - Domain additive backfill

Backfill only fields/collections needed by an approved v2 slice:

- deterministic source selection with immutable `legacyRef`;
- bounded batches ordered by stable legacy key;
- checkpoint by opaque source key and migration ID;
- expected version/source digest prevents overwriting concurrent v2 changes;
- retry-safe upsert with normalized request/source digest;
- before/after counts, category totals, relationship/orphan checks and sampled
  **masked** verification; and
- quarantine/reconciliation for invalid or ambiguous rows rather than
  coercion.

Backfill never treats historical peer checkout/payment/shipping/refund/payout
records as active v2 state. If retention is required, they remain in an
explicit historical read-only boundary with provenance. No peer ledger,
managed order or provider-confirmed payment/shipment state is created.

`payment_schedules` accept only participant-authored external reference terms
from new approved workflows; they are not backfilled as payment truth.

### Phase 6 - Shadow read and reconciliation

- New readers may compare old/new results in development/test using sanitized
  digests and counters.
- Shadow comparison never exposes a broader projection or makes an external
  provider call.
- Differences classify as expected transform, source-quality defect, migration
  defect or contract conflict.
- Contract conflicts stop cutover; a report is not silently resolved by
  changing data.
- Shadow writes to production are forbidden unless separately designed,
  idempotent, approved and reversible.

### Phase 7 - Production readiness and canary

Before any production write:

- development and test evidence passed on the same manifest digest;
- backup/restore point and restore drill evidence are current;
- Atlas capacity, index build impact, replication lag, alerts and on-call are
  ready;
- the exact least-privilege production migration credential is time-bounded;
- application release can read the current and expanded schema;
- rollback/forward-fix commands and stop thresholds are reviewed;
- product/security/privacy/legal retention gates are satisfied; and
- an owner-approved production change window exists.

Apply one reviewed migration/batch, reconcile, observe and continue only below
defined error/latency/replication thresholds. Production never becomes the
first execution environment.

Exact governed-data retention durations remain open under
`OD-019`;
no migration sets production purge dates for those classes before the required
Saudi legal and owner approval.

### Phase 8 - Cutover

- Enable reads for a small allowlisted slice/cohort.
- Keep prior compatible reads available during the bounded rollback window.
- Enable new writes only after read parity, authorization and idempotency proof.
- Monitor identity mapping errors, authorization denials, duplicate keys,
  write conflicts, transaction retries, queue lag and redacted business
  reconciliation.
- Expand only with an explicit checkpoint.

Rollback disables the new route/feature, preserves new additive records and
uses the prior compatible reader. It does not delete production data.

### Phase 9 - Contraction (separate approval)

Dropping legacy fields/collections/indexes, removing compatibility reads,
purging source data or retiring encryption keys is a later destructive
program. It requires:

- completed retention and legal-hold review;
- no active/read/rollback dependency;
- archived reconciliation and provenance;
- restorable backup and tested procedure;
- explicit owner/change approval; and
- an honest irreversibility statement.

Contraction is not part of G3 or the first vertical slice.

## Collection initialization posture

The 37 proposals are applied from the manifest, never ad hoc. Initial state:

- active-capable core/security: `users`, `identity_links`, `profiles`,
  `sessions`, `mobile_device_sessions`, `capability_grants`,
  `role_assignments`, 15 marketplace collections, 8 governance collections and
  `account_security_events`;
- deferred/inactive: `plan_definitions`, `plan_versions`, `subscriptions`,
  `entitlement_grants`, `usage_counters`, `billing_events`.

`feature_definitions` and `feature_flags` can describe rollout but cannot
activate deferred monetization by themselves. Activation needs the separate
commercial/security/provider contract and release.

## Batch and reconciliation contract

Every backfill batch declares:

```text
environment + database code
migrationId + artifact digest
collection and bounded source-key interval
expected input count/digest
attempt number
startedAt/completedAt
inserted/updated/skipped/quarantined/conflicted counts
relationship/orphan and state totals
sanitized error categories
next checkpoint
```

No raw contact value, token, message/evidence body, external URL or unrestricted
provider payload appears in migration logs. A resumed batch uses the same
migration/source digest; changed transformation logic is a new migration.

Successful count equality alone is insufficient. Reconciliation verifies:

- unique and foreign-reference invariants;
- owner/participant parent binding;
- enum/state validity;
- source-to-target field digests where safe;
- projection redaction;
- legal-hold and deletion eligibility;
- index presence/options and registered query plans;
- application-level authorization/negative tests;
- transactional notification/outbox commit-before-emit and retry
  reconciliation;
- socket-ticket replay entries contain only keyed digests and consume once; and
- upload object version/checksum, scan-policy decision and parent/hold
  relationships reconcile with governed object storage.

## Test-identity and fixture policy

- Committed artifacts use only aliases `OWNER_TEST_EMAIL` and
  `OWNER_TEST_PHONE`.
- Actual values remain in ignored local environment configuration and are
  masked/digested in output.
- Development/test/provider sandbox only; no production-schema destructive
  testing.
- OTP/email and authentication rate limits stay active.
- Fixtures use an opaque `sandboxRunId`, explicit generated resource IDs and a
  bounded retention timestamp.
- Cleanup verifies deployment/database, previews counts, refuses production,
  and deletes only the exact allowlisted run-owned IDs after dependency/hold
  evaluation.
- Sanitized security/audit evidence follows its own retention and is not
  removed merely to reuse an account.

## Failure and stop conditions

Stop immediately when:

- environment/URI/database or migration artifact is ambiguous;
- an operation needs a broader credential than approved;
- the same migration ID has a different digest;
- duplicate active identities, memberships or semantic keys are found;
- reconciliation would require email auto-linking or ownership guessing;
- index/validator build affects capacity beyond threshold;
- a write bypasses version, idempotency, ownership/participation or audit;
- legal hold/retention cannot be evaluated;
- web and mobile identity/domain results differ;
- a deferred monetization or historical peer-commerce write occurs; or
- rollback/restore evidence is absent.

An interrupted/failed migration is not marked complete. The application remains
on the last compatible path, evidence is preserved, and repair is a new
reviewed forward operation or the documented safe rollback.

## G3 validation statement

As of this contract:

- branch and repository inspection may establish document state only;
- no MongoDB deployment, schema, index, data, user or credential was changed;
- no test deployment was invented;
- no Auth0/provider configuration was changed;
- no test cleanup or provider send/call occurred; and
- no production readiness/runtime proof is claimed.
