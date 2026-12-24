---
title: "MongoDB Database v2 Contract"
status: "G5.1 SHELL IMPLEMENTED — OWNER REVIEW"
owner: "Data / Architecture / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-29"
---

# MongoDB database v2

## G5.1 implementation note

G5.1 added the server-only `lib/db/` connection shell, typed collection registry,
identifier helpers, repository contract primitives, and index manifest/planner.
No Atlas connection, collection creation, index apply, migration, seed, or data
mutation occurred in this pass. Validation is **local-only**; GitHub-hosted CI
was removed by owner decision and may be restored only through separate owner
authorization.

## Scope and non-mutation rule

This document defines the canonical JNBK v2 MongoDB collection and storage
contract. It does not connect to Atlas, inspect credentials, create a database,
collection or index, run a migration, or read/change data. All such actions
require a later authorized implementation/migration pass.

Companion contracts:

- [Index plan v2](index-plan-v2.md)
- [Repository pattern](repository-pattern.md)
- [Migration strategy](migration-strategy.md)
- [Validated configuration v2](configuration-v2.md)
- [Auth0 and internal identity](../04-contracts/auth-identity-contract.md)
- [Subscriptions and entitlements](../04-contracts/subscriptions-entitlements-contract.md)
- [Domain and integration events](../04-contracts/event-contracts.md)
- [Socket.IO events](../04-contracts/socketio-events.md)
- [Upload contract](../04-contracts/upload-contract.md)

## Environment and deployment contract

Only `mongodb+srv://` connection strings are supported. Non-SRV URI schemes,
embedded credentials in committed files, and a shared cross-environment
database are forbidden.

| Environment | Atlas deployment | Database | Status |
|---|---|---|---|
| Development | `cluster0` | `jnbk_v2_dev` | owner-specified |
| Test | `cluster0` | `jnbk_v2_test` | owner-locked; separate least-privilege runtime user from development |
| Production | `JNBKmarketplace` | `jnbk_v2_prod` | owner-specified |

The application consumes one secret URI shaped like
`mongodb+srv://<least-privilege-user>:<secret>@<deployment-host>/<database>?<reviewed-options>`.
This is a shape, not a real connection string. Deployment display names are
not sufficient to invent an Atlas hostname. The complete URI remains only in
the approved secret store/local ignored configuration and is validated so its
`MONGODB_DB_NAME` matches the declared environment. Live Atlas reconciliation
is deferred; G5.1 performs no connection or index apply.

TLS and certificate/hostname verification remain enabled; insecure certificate
or hostname overrides are forbidden. Critical multi-document commands require
reviewed majority write concern, retry/unknown-commit handling and an
environment-specific `appName` that contains no secret or personal data.
Connection pools are process-bounded and never shared across environment
credentials.

Development, test and production use one canonical versioned schema, index and
migration manifest. Environment variance is limited to connection, scale,
retention values explicitly allowed by policy, provider sandbox state and test
fixtures; field meanings and uniqueness/authorization invariants do not drift.

### Least-privilege users

Each environment has separate, non-reused Atlas database users:

| Principal class | Minimum scope | Prohibited |
|---|---|---|
| application runtime | CRUD only on allowlisted active v2 collections; index read needed for health | user/role administration, schema/index management, cross-database access, Atlas administration |
| migration runner | reviewed migration/index privileges on the one environment/database, enabled only for an approved window | Atlas administration, other databases, indefinite production credential |
| read-only diagnostics | allowlisted collections/projections for named operational purpose | writes, unrestricted PII/security-event access |
| backup/restore service | provider-managed minimum backup/restore scope | application use, interactive queries |

Separate credentials are used per environment and principal class, rotated and
audited. The runtime never receives migration or Atlas-administration
privileges. Actual usernames, passwords, hosts and certificate material do not
belong in this repository.

## Canonical document conventions

- `_id` is a server-generated opaque UUIDv4 represented as a canonical
  lowercase UUID string in MongoDB and DTOs. An imported legacy record keeps a
  separate immutable `legacyRef { source, sourceId, sourceSha? }`; legacy IDs
  never become authorization input.
- `users._id` is the immutable internal `userId`. All JNBK ownership,
  participation and actor references use it, never Auth0 `sub`, email or phone.
- Server UTC timestamps are BSON dates named `createdAt`, `updatedAt` and
  domain-specific `...At`. Client timestamps may be retained only as explicitly
  untrusted display metadata.
- Mutable aggregates contain integer `version >= 1`; writes match `_id`,
  authorization boundary, allowed state and expected `version`, then atomically
  increment it.
- `schemaVersion` identifies document shape. It is independent of aggregate
  `version`.
- Soft deletion uses `deletedAt`, `deletionState` and optional `purgeAfter`.
  TTL is cleanup, never the primary expiry/security decision.
- Legal hold is a scoped overlay:
  `legalHold { active, holdId, authorityCode, reviewAt }`. General projections
  never expose it. Held documents have no active `purgeAfter`.
- Idempotency records/fields bind a high-entropy key to actor, command scope,
  normalized request digest and original result. Reuse with a different digest
  is a conflict.
- External provider IDs that require lookup use a keyed deterministic digest
  plus encrypted value where reversal is operationally required. Raw provider
  payloads, secrets and authentication tokens are not general document fields.
- PII marked **restricted/encrypted** requires application-level field
  encryption or an equivalently reviewed encryption boundary plus redacted
  logs. Search uses normalized keyed digests, not plaintext.
- Repository queries select explicit projections. Mongo documents are never
  returned directly through HTTP, Socket.IO, mobile, analytics or logs.

## Collection-count derivation

The G3 proposal contains **37 collections**:

- 30 explicitly named core collections: 7 identity, 15 marketplace and 8
  governance;
- 1 dedicated `account_security_events` collection required by the identity
  contract; and
- 6 existing monetization collections preserved from the canonical
  entitlement contract: `plan_definitions`, `plan_versions`, `subscriptions`,
  `entitlement_grants`, `usage_counters` and `billing_events`.

The last six are structurally reserved, **deferred and inactive**. Their
presence in this contract does not approve plans, prices, subscriptions,
billing, peer payment, or provider activation.

**Registry drift (2026-08-03):** `lib/db/collection-names.ts` now registers
**45** approved collections, including T2B2 additions
`service_publications`, `client_briefs` and `client_brief_submissions`.
This document's historical **37-collection** catalog below remains the G3
baseline until a dedicated catalog refresh lands; the live registry and
`tests/unit/db/collection-registry.test.ts` are authoritative for current
count and names.

## Exact collection catalog (37)

The two matrices below are one contract. Every row covers responsibility,
stable IDs, ownership/participants, state, indexes/uniqueness, retention,
PII/encryption, projections, audit, CAS/version, idempotency, deletion and
legal hold. Exact index definitions are in
[Index plan v2](index-plan-v2.md#canonical-index-manifest).

### Responsibility, identity, ownership, state and key constraints

| # | Collection | Responsibility | Stable IDs and ownership/participants | State machine | Key indexes / uniqueness |
|---:|---|---|---|---|---|
| 1 | `users` | Internal account root and enforcement status | `_id=userId`; self is subject; security/admin actors recorded separately | `pending -> enabled -> restricted/suspended -> enabled`; `* -> deletion_pending -> deleted` under policy | non-unique contact-digest lookup for controlled conflict/recovery only; status+updated; no email/subject identity |
| 2 | `identity_links` | Exact Auth0 principal bridge and lifetime anti-reassignment registry | link ID; immutable `userId`; exact `issuer+subject` unique for lifetime | `active -> revoked / superseded`; controlled same-user relink creates a new epoch, never reassignment | lifetime unique issuer+subject; user+status; connection+status |
| 3 | `profiles` | Public and private profile sections | profile ID; unique `userId` owner | `draft -> active <-> restricted -> archived`; deletion overlay | unique user; unique retained public handle; discovery filters |
| 4 | `sessions` | Server-side web session/rotation state | session ID; `userId`; rotation family | `active -> rotated / revoked / expired` | unique token digest; user+status+expiry; family+status; TTL cleanup |
| 5 | `mobile_device_sessions` | Mobile installation/device recognition alongside validated Auth0 bearer | device-session ID; `userId`; installation/device-key ref; authoritative provider session/token-family reference digest | `active -> rotated / revoked / expired` | user+status; unique active user+installation; provider session/family ref; TTL |
| 6 | `capability_grants` | JNBK marketplace capability truth | grant ID; subject `userId`; actor/source refs | `pending -> active -> suspended / revoked / expired` | user+capability+scope+status; unique active grant source; effective interval |
| 7 | `role_assignments` | Scoped admin/operator role truth | assignment ID; subject user; granting/revoking actor | `pending -> active -> suspended / revoked / expired` | user+role+scope+status; partial unique active assignment |
| 8 | `listings` | Shop discovery listing, never managed checkout | listing ID; `ownerUserId` seller | `draft -> published <-> paused -> closed / archived`; moderation `removed` | owner+state+updated; public state+sort; category; unique owner idempotency key |
| 9 | `services` | Services discovery offer | service ID; `ownerUserId` provider | `draft -> published <-> paused -> archived`; moderation `removed` | owner+state+updated; public state/category/sort; owner idempotency |
| 10 | `provider_profiles` | Provider discovery/verification projection | provider-profile ID; unique owner `userId` | `incomplete -> review_pending -> active <-> restricted -> archived` | unique user; public state+category; verification tier (restricted projection) |
| 11 | `saved_resources` | User bookmarks for allowed resource types | saved ID; `ownerUserId`; target type+ID | `active -> deleted`; restore creates/activates by command | partial unique active owner+type+target; owner+created |
| 12 | `conversations` | Conversation aggregate and safe summary | conversation ID; participants held in participant collection; context ref | `active <-> restricted -> archived`; may reopen by policy | context+state; updated sort; participant-set hash/context uniqueness where required |
| 13 | `conversation_participants` | Exact conversation membership/role | participant row ID; `conversationId+userId` | `invited -> active -> left / removed / blocked`; no silent rewrite | unique conversation+user; user+status+updated; conversation+status |
| 14 | `messages` | Durable participant-authored messages | message ID; `conversationId`; `senderUserId` must be active participant | `accepted -> edited / withdrawn / moderated`; history retained per policy | unique conversation sequence; conversation+created; sender idempotency |
| 15 | `external_workspaces` | JNBK communication record for external deals/engagements | workspace ID; exact participant user IDs; source listing/service/proposal revision | contract lifecycle from `draft` through attributed close/archive/reopen epochs | unique source type+source ID+accepted revision; participant+state; version |
| 16 | `offers` | Participant-authored Shop private offer terms | offer ID; listing owner and offeror refs | `draft -> submitted <-> countered -> accepted / declined / withdrawn / expired` | listing+state+created; actor+state; actor idempotency; accepted-source guard |
| 17 | `bids` | Shop external-auction proposal, not payment truth | bid ID; listing owner and bidder refs | `submitted -> superseded / accepted / declined / withdrawn / expired` | listing+state+amount-sort; bidder+listing; bidder idempotency |
| 18 | `proposals` | Services proposal/version terms | proposal ID; service provider and client refs | `draft -> submitted <-> revised -> accepted / declined / withdrawn / expired` | service/context+state; client/provider+state; actor idempotency |
| 19 | `payment_schedules` | Participant-authored external payment reference only | schedule ID; workspace ID; exact participant authors/acknowledgers | `draft -> proposed -> acknowledged / superseded / withdrawn / expired` | workspace+version unique; workspace+state; author idempotency |
| 20 | `participant_acknowledgements` | Immutable explicit statement for exact version/hash | acknowledgement ID; workspace+user participant+statement version | `recorded -> superseded / withdrawn_by_policy`; never edited | unique workspace+epoch+terms version+user+statement; participant+created |
| 21 | `reference_documents` | Governed participant/reference document metadata | document ID; workspace/owner/uploader refs; upload ref | `draft -> pending_scan -> available / rejected -> expired / deleted` | parent+purpose+state; upload unique where one-to-one; owner+created |
| 22 | `notifications` | Durable privacy-safe user notification plus user/internal/provider delivery outbox | row ID; conditional recipient `userId` or allowlisted `consumerCode`+`recipientKey`; actor/target opaque refs | user view `queued -> available -> read / archived`; all delivery `pending -> claimed -> sent / retry / failed` | user inbox; unique source event+consumer/recipient+channel; delivery queue; TTL cleanup |
| 23 | `uploads` | Upload intent, immutable object ownership/purpose and scan/finalization state | upload ID; immutable owner/uploader `userId`, parent and purpose; immutable bucket/object key/version/checksum | `INTENT_CREATED -> OBJECT_RECEIVED -> QUARANTINED -> SCAN_PENDING -> SCANNING -> SCAN_CLEAN -> APPROVED -> FINALIZED`; moderation/error/reject/delete branches follow upload contract | unique bucket+object key; owner+state; parent+purpose; checksum; actor idempotency; expiry |
| 24 | `upload_decisions` | Immutable scan/moderation/finalization decisions | decision ID; upload ID; machine/admin actor | `recorded` immutable; later decision supersedes by reference | upload+created; unique upload+decision type+attempt/provider event |
| 25 | `reports` | User safety/report intake | report ID; reporter user; target typed ref; subject access is restricted | `open -> triaged -> linked_to_case -> closed`; `withdrawn` does not erase evidence | reporter+state; target+state; reporter idempotency; queue priority |
| 26 | `moderation_cases` | Restricted investigation/actions/appeals | case ID; assigned admin/team; typed subjects/participants | `open -> in_review -> actioned -> appealed -> closed / reopened` | queue state+priority; assignee+state; target refs; version |
| 27 | `audit_events` | Immutable sensitive/admin/domain action evidence | event ID; actor and target opaque refs; machine actor allowed | append-only `recorded`; correction is a linked event | request/correlation; actor+time; target+time; action+time |
| 28 | `rate_limit_state` | Persistent atomic abuse bucket and bounded one-time socket-ticket/step-up replay state | bucket/replay ID derived from namespace+policy+keyed subject or token/evidence digest+window | counter `open -> exhausted -> expired`; replay `unconsumed -> consumed -> expired` | unique counter window; unique namespaced replay digest; TTL; no raw destination/ticket/evidence |
| 29 | `feature_definitions` | Stable feature/capability registry | feature ID; immutable unique code; system/admin owner | `draft -> active -> deprecated`; code never reused | unique code; state+type |
| 30 | `feature_flags` | Environment rollout decision, not entitlement | flag ID; feature code; environment; admin actor | `off -> ramp -> on -> paused -> off` with versioned history | unique feature+environment+scope; state+updated |
| 31 | `account_security_events` | Restricted authentication/account security evidence | event ID; target `userId`; actor/session/device/link refs when known | append-only `recorded`; correction is linked event | user+time; type+time; request/provider correlation; session/family |
| 32 | `plan_definitions` | **Deferred/inactive** marketing plan identity | plan ID; immutable code; no active subscriber ownership | repository writes disabled initially; future `draft -> inactive / active / deprecated` needs separate approval | unique code; state |
| 33 | `plan_versions` | **Deferred/inactive** immutable proposed/sold bundle snapshot | version ID; plan ID; version number | repository writes disabled initially; future `draft -> frozen` needs separate approval | unique plan+version; plan+created |
| 34 | `subscriptions` | **Deferred/inactive** future JNBK-owned billing lifecycle only | subscription ID; subject user/org; provider refs restricted | repository writes disabled initially; future state machine separately approved | subject+status; provider ID digest unique when activated |
| 35 | `entitlement_grants` | **Deferred/inactive** future effective feature source | grant ID; subject user/org; feature/source refs | repository writes disabled initially; future active/revoke/expire contract separately approved | subject+feature+state+interval; source uniqueness |
| 36 | `usage_counters` | **Deferred/inactive** future period usage | counter ID; subject+feature+period | repository writes disabled initially; future atomic increments separately approved | unique subject+feature+period+scope |
| 37 | `billing_events` | **Deferred/inactive** future JNBK-owned provider event idempotency; never peer ledger | event ID; machine/provider actor; future subscription ref | repository writes disabled initially; future provider states separately approved | unique provider+provider-event digest; status+created |

### W1-PHONE1 security authority extension

W1-PHONE1 adds two restricted active-security collections without adding a
field or floating verification boolean to `users`:

| Collection | Authority | Required indexes and lifecycle |
| --- | --- | --- |
| `phone_verification_challenges` | one purpose/user/session-or-device-bound OTP attempt authority; encrypted phone and keyed digest; never OTP | unique active owner+purpose including uncertainty states; owner/status and digest/status lookup; synchronous expiry/status/CAS checks; TTL only on `purgeAfter` |
| `phone_verification_evidence` | current/superseded/revoked purpose-bound proof for the exact user and phone digest | unique challenge; unique current owner+purpose; digest/status lookup; TTL only on policy-approved `purgeAfter` |

No legacy boolean is migrated or backfilled. Legacy users require
re-verification when the feature is eventually activated. Index definitions are
manifest-only until an independently authorized database operation applies
them.

### Retention, privacy, projections, audit and mutation controls

`Policy` below abbreviates the independently approved retention schedule.
Exact durations remain open under
`OD-019`
and are not invented here. `purgeAfter` is set only after holds and minimum
evidence requirements are evaluated.

| # | Collection | TTL / retention support | Encrypted / PII and projections | Audit requirement | CAS and idempotency | Deletion / legal hold |
|---:|---|---|---|---|---|---|
| 1 | `users` | no TTL while account exists; staged purge after deletion policy | contact values restricted/encrypted; public/admin/self DTOs distinct | every status/contact/security-version change | `version`; command key for provisioning/status/contact changes | de-identify eligible PII; minimum enforcement tombstone separate; hold wins |
| 2 | `identity_links` | revoked links retained by security policy; optional `purgeAfter` | provider email evidence encrypted; issuer/subject internal-only | create, conflict, last seen risk change, revoke | `version`; link command key; lifetime issuer+subject uniqueness resolves races | revoke, never reassign; retain minimum takeover/evasion evidence under hold/policy |
| 3 | `profiles` | no TTL active; deletion workflow for private/public sections | private contact encrypted; explicit public/self/admin projections | public/privacy-sensitive changes and moderation | `version`; owner command key | remove public view promptly; staged private deletion; hold on evidence only |
| 4 | `sessions` | expiry checked in code; TTL on eligible `purgeAfter` | token digest only; device/IP/UA minimized; self safe-device projection | issue, rotate, reuse, revoke, logout-all | `version`; one successor per predecessor/command | revoke first; cleanup after security retention; held incident rows omit TTL |
| 5 | `mobile_device_sessions` | server expiry plus TTL cleanup | provider session/family reference digest only; no raw refresh token/biometric data; safe self projection | recognize, rotate/reuse event, revoke, replacement | `version`; device recognition/rotation command key | revoke and purge after policy; incident hold scoped |
| 6 | `capability_grants` | effective expiry in code; retained history | no public risk/source detail; self/admin decision projections | grant/suspend/revoke/expire | `version`; source/command idempotency | revoke, do not erase decision history; legal hold supported |
| 7 | `role_assignments` | effective expiry in code; retained privileged history | restricted admin projection | every assignment/change/use where sensitive | `version`; assignment command/source key | revoke; privileged history retained/held by policy |
| 8 | `listings` | archive/purge by content policy, no active TTL | owner contact never public; public/owner/admin DTOs | publish/state/moderation/material edit | `version`; owner create/mutation key | soft-delete/public removal; cases/holds preserve scoped snapshot |
| 9 | `services` | archive/purge by content policy | owner private data excluded from public DTO | publish/state/moderation/material edit | `version`; owner create/mutation key | soft-delete/public removal; held evidence preserved |
| 10 | `provider_profiles` | archive/purge by policy | verification/contact evidence encrypted/restricted; public projection allowlist | verification/state/public material changes | `version`; onboarding/review command key | public removal plus staged PII purge; case hold scoped |
| 11 | `saved_resources` | user deletion/purge; optional TTL for tombstones | private owner-only projection | aggregate audit only unless abuse/security event | `version`; owner+target unique and command key | hard/soft delete when eligible; hold unusual and scoped |
| 12 | `conversations` | communication retention policy; no blind TTL | participant DTO only; safe summary excludes message/contact secrets | membership/state/restriction changes | `version`; context creation/state command key | archive/delete subject to all participants, case and hold |
| 13 | `conversation_participants` | retain membership history with conversation policy | membership restricted to participant/admin purpose | invite/join/leave/remove/block | `version`; conversation+user unique and command key | deactivate, not silently erase; hold preserves membership evidence |
| 14 | `messages` | message retention; eligible content may be purged by job | body/attachments encrypted or protected; participant/admin-safe projections | send/edit/withdraw/moderate metadata, not body in general log | immutable revisions or `version`; sender command key+sequence | redact/purge content when eligible; preserve minimum attribution/hold |
| 15 | `external_workspaces` | workspace/epoch policy; no indefinite default | participant-only; terms/contact/evidence restricted | every lifecycle/terms/participant command | `version`; source accept and command keys | archive/deletion respects both participants, cases and hold |
| 16 | `offers` | expire by server decision; cleanup after interaction policy | terms participant/owner only; public projection none | submit/counter/accept/decline/withdraw | `version`; actor command key | withdraw/expire then policy purge; accepted snapshot/case hold preserved |
| 17 | `bids` | expire by server decision; retention policy | bidder identity/amount visibility allowlisted and masked | submit/supersede/accept/withdraw | `version`; bidder command key | deletion cannot rewrite accepted workspace evidence; hold supported |
| 18 | `proposals` | expire by server decision; interaction retention | participant-only terms; private contact excluded | submit/revise/accept/decline/withdraw | `version`; actor command key | accepted revision retained with workspace; other revisions policy/hold |
| 19 | `payment_schedules` | expiry/state in code; workspace retention | participant-only; external references encrypted/redacted | every version/proposal/ack/supersession | immutable versions plus parent CAS; command key | never transformed into ledger; retain attributed version under hold/policy |
| 20 | `participant_acknowledgements` | retention follows statement/workspace policy | participant projection; no private contact | append/supersede/withdraw-by-policy | append-only; unique statement tuple and command key | no silent edit; deletion balances attribution, policy and hold |
| 21 | `reference_documents` | purpose expiry plus cleanup; object lifecycle coordinated | filenames/content refs private; signed-delivery DTO only | create, scan decision, access grant, expiry/delete | `version`; upload/finalize command key | revoke access/object derivatives; case/hold prevents purge |
| 22 | `notifications` | user-read and delivery-retry retention; TTL only after `purgeAfter` | privacy-safe versioned payload/pointer; conditional user/internal/provider projection; machine rows never in inbox; no raw external URL/contact/evidence | transactional create, claim/delivery/retry/failure | `version`; source event+consumer/recipient+channel unique; claim lease CAS | user deletion or consumer policy purge; underlying domain/audit evidence remains separate |
| 23 | `uploads` | intent/quarantine/final object retention; `purgeAfter` schedules review and fenced `purgeEligibleAt` alone arms root TTL | object key/version/checksum and scan details restricted; signed access projection only | intent, upload receipt, scan, moderation, finalize, access/delete | `version`; immutable binding; actor intent/finalize keys | object+derivatives deleted only after parent/case/hold checks; root tombstone TTL is separately armed after receipt/authority revalidation |
| 24 | `upload_decisions` | security/moderation evidence retention | provider payload minimized/encrypted; scanner/policy/attempt and checksum verdict internal only | decision itself is immutable evidence | append-only; provider event/scan-policy/attempt uniqueness | retain minimum decision; hold prevents purge |
| 25 | `reports` | safety-case retention; no default public TTL | reporter identity/narrative/evidence restricted | create, triage, link, close/withdraw | `version`; reporter command key | withdrawal hides ordinary view, does not erase case evidence; hold |
| 26 | `moderation_cases` | case/appeal retention and review schedule | highly restricted case projection; evidence encrypted | every access/mutation/decision/appeal | `version`; command key; decision revisions | deletion only by approved case policy; legal hold native |
| 27 | `audit_events` | append-only tiered retention; archive/purge by policy | no raw PII/secrets/content; restricted projections | record is the audit evidence | append-only; event/source idempotency | corrections append; hold overrides purge; no user-facing hard delete |
| 28 | `rate_limit_state` | expiry decision in code plus TTL on `purgeAfter` | keyed subject/destination, socket-ticket or step-up `jti` digest; no plaintext PII/credential | threshold/deny/replay anomalies, not every harmless increment | atomic conditional increment or action-bound one-time consume; unique namespaced key | purge after abuse/replay window; longer evidence copied sanitively to audit/security event |
| 29 | `feature_definitions` | retain deprecated definitions | public description allowlist; internal policy fields restricted | create/change/deprecate | `version`; code unique and command key | deprecate, never reuse code; held release evidence retained |
| 30 | `feature_flags` | retain rollout history; current row no TTL | admin/internal config projection; public sees effective outcome only | every rollout/admin change | `version`; command key and unique scope | disable rather than erase; incident/release hold |
| 31 | `account_security_events` | restricted tiered security retention; optional archive/purge | email/phone/IP/device masked/digested; self safe-history vs security projection | append-only event is evidence | append-only; provider/request event dedupe | corrections append; legal/incident hold; no ordinary user hard-delete of minimum evidence |
| 32 | `plan_definitions` | deferred; future retention requires approval | future public catalogue vs internal draft projection | future admin changes only; none active now | future `version`+code/command key; writes fail now | future inactive/deprecate policy required; no active deletion path |
| 33 | `plan_versions` | deferred; future immutable retention requires approval | future public feature snapshot allowlist | future freeze event only if activated | future append/freeze+unique plan version; writes fail now | future immutable-reference/hold policy required |
| 34 | `subscriptions` | deferred; no active data in initial release | future provider/customer IDs encrypted+digested; subject/admin DTO | future lifecycle/provider events; none active now | future `version`+provider/idempotency; writes fail now | no active deletion path; future legal/billing policy required |
| 35 | `entitlement_grants` | deferred; effective expiry if later active | decision DTO omits internal source/risk detail | future grant/revoke/use-sensitive decision | future `version`+source key; writes fail now | future revoke/history/hold policy; no active writes |
| 36 | `usage_counters` | deferred; period retention if activated | no raw activity/content; subject/admin aggregate only | future overrides/reconciliation | future atomic CAS/increment+unique period; writes fail now | future period purge/hold policy required |
| 37 | `billing_events` | deferred; future provider reconciliation retention | payload minimized/redacted/encrypted; internal only | future event/reconcile/exception | append-only provider event uniqueness; ingestion fails now | never peer ledger; future regulatory/hold policy required |

## Identity and security-event separation

`account_security_events` is a dedicated restricted collection because
authentication telemetry has different access patterns and retention from
general business audit. It uses an allowlisted `eventType`, for example
`login_failed`, `mapping_missing`, `mapping_ambiguous`, `identity_linked`,
`session_reuse_detected`, `password_reset_completed`, `recovery_completed` or
`account_restricted`.

`audit_events` records the corresponding sensitive command/result when an
immutable business/admin audit trail is required. A shared `correlationId` may
connect the two, but neither embeds the other and neither contains raw tokens
or unrestricted PII. Duplicate storage of the same sensitive payload is
forbidden.

## Product-model constraints

- `listings`, `offers`, `bids` may support external deal workspaces
  (`APPROVED_EXTERNAL_ARTIFACTS`) in addition to managed Shop checkout.
- `services`, `service_publications`, and managed `service_engagements`
  support `MANAGED_JNBK_COMMERCE` for initial release.
- Legacy `proposals` and external engagement workspaces remain for historical
  or phased flows; not primary funding path for managed Gigs.
- Managed-commerce collections (cart, checkout, payment attempts, orders,
  engagements, refund cases, settlement cases, pending liabilities) are
  planned per product contract.
- No user wallet, stored-value balance, or escrow collection.
- The six monetization collections apply only to a future, separately approved
  JNBK-owned product. Their repositories must reject writes while the feature
  is deferred/inactive.

## Projection boundary

Every collection has named internal and external projections. At minimum:

- `Public*DTO` exposes explicitly published discovery fields only;
- `Self*DTO` exposes the authenticated user's allowlisted private fields;
- `Participant*DTO` is parent-bound and exposes only fields needed by an exact
  current participant;
- `Admin*DTO` requires a scoped role and purpose and still omits secrets;
- `Security*DTO` is separately authorized and audited; and
- `PersistenceDocument` never crosses the repository boundary.

Child resources (`messages`, schedules, acknowledgements, documents, uploads,
offers, bids and proposals) are queried through their authorized parent or with
the parent boundary in the same database filter. A valid child ID alone grants
nothing.

## Transactional notification/outbox invariant

Despite its collection name, `notifications` is the canonical durable outbox
for privacy-safe user, internal-worker and approved-provider delivery,
including Socket.IO pointers and upload-scan commands. A domain mutation that
must dispatch commits, in one MongoDB transaction:

1. the authorized aggregate/message state;
2. its sanitized `audit_events` evidence/command receipt where required; and
3. one `notifications` outbox row per source event, allowlisted consumer or
   user recipient, and channel.

The outbox stores `sourceEventId`, `consumerCode`, conditional recipient key,
channel, payload schema version,
privacy-safe payload or resource pointer, attempt count, `nextAttemptAt`,
claim owner/lease, delivery state and result correlation. It never stores a raw
socket ticket, session secret, unrestricted message body, evidence content,
external payment URL or full private contact value.

Machine rows have no inbox/read lifecycle and cannot be projected to users.
Workers claim with CAS and a bounded lease, deliver, then mark `sent`, `retry`
or terminal `failed`. The unique source event+consumer/recipient+channel index
makes retries idempotent. Socket.IO emit happens only after commit. Clients
recover from disconnect by authorized database cursor/API reads; an emitted
event is a hint, not the sole copy of truth.

## Socket-ticket replay state

Where the realtime contract requires single-use tickets,
`rate_limit_state` stores a replay entry with:

```text
entryType = replay
namespace = "socket_ticket"
policyCode
keyDigest                 # keyed hash of the opaque ticket ID; never ticket/JWT
audience
userId/sessionRef digest as required
state = unconsumed | consumed
expiresAt, consumedAt?, purgeAfter
version
```

Ticket issue inserts one unique digest. Handshake atomically changes
`unconsumed` to `consumed` while checking audience, expiry, session and user
state. Zero matches fails as invalid/expired/replayed without revealing which.
Logical ticket lifetime is at most 60 seconds and `purgeAfter` is no later than
two minutes after issue, matching the Socket.IO contract. Synchronous handshake
logic never waits for TTL; physical TTL cleanup may lag. Any longer incident
evidence is a separately minimized `account_security_events`/`audit_events`
record, not a retained ticket digest.

## Upload persistence invariant

An `uploads` intent immutably binds `ownerUserId`, uploader, `purposeCode`,
`parentType`, `parentId`, `bucketCode`+object key and expected access class. A client
cannot rebind an uploaded object to another owner, purpose or parent; a changed
binding needs a new authorized intent.

The upload receipt adds provider object-version identifier, server-verified
size, media type, checksum algorithm/digest (SHA-256 at launch) and receipt time. Finalization
requires exact object version/checksum, current upload `state+version`, current
parent authorization and a qualifying immutable `upload_decisions` record.
Each scan decision records scanner/provider, attempt, scan-policy/signature
version, provider correlation digest, input object version/checksum, verdict,
sanitized reason and server time. A new scan is a new decision; old evidence is
not edited.

`reference_documents` points to the approved upload and purpose-bound parent.
Object-exists is never treated as safe. Pending, error, stale-policy, checksum
mismatch and rejected scans deny delivery. Retention/legal hold coordinates the
upload, decisions, reference metadata, object version and all derivatives.

## Retention and TTL rules

1. Application logic checks expiry/state synchronously; MongoDB TTL deletion is
   asynchronous cleanup only.
2. Except for the upload-root rule below, the canonical TTL key is `purgeAfter`
   with `expireAfterSeconds: 0`. It is absent or null until the record is
   eligible after policy, dependency and hold evaluation.
3. An upload root records `purgeAfter` as a non-TTL review deadline when exact
   object cleanup and the deletion receipt commit. Only a later transaction
   that revalidates the receipt, lineage, zero reference/hold truth, current
   retention authority, server time, and final authority fence may set
   `purgeEligibleAt`; upload-root TTL is keyed only by that field. Successful
   arming is the irreversible tombstone-cleanup linearization point, and later
   policy changes are prospective. Any future need for post-arm revocation must
   replace TTL with a separately reviewed revalidating delete worker.
4. For ordinary `purgeAfter`-keyed records, legal-hold workers remove/suppress
   that key atomically and audit the hold. Upload holds instead block deletion
   and purge arming before the irreversible eligibility point. Release
   recomputes eligibility; it never restores a stale timestamp.
5. Parent deletion coordinates child documents and R2 objects/derivatives.
   Object deletion is not inferred merely because Mongo metadata expired.
6. Security/audit minimum records may outlive ordinary content but are
   minimized and access-restricted. Indefinite default retention is prohibited.
7. Backups follow a separately approved expiry/restore policy. Logical deletion
   does not claim immediate removal from an immutable backup.

## Validation gates

Before any environment is mutated, the later implementation must prove:

- the URI scheme is `mongodb+srv://`, the environment/database pair is exact
  (`MONGODB_DB_NAME` allowlist), and live Atlas reconciliation remains a
  separately authorized later step (no automatic index apply in G5.1);
- the executing principal has only the reviewed database privileges;
- all 37 collection definitions and indexes come from one versioned manifest;
- deferred collection write paths fail closed;
- unique constraints resolve identity, membership and idempotency races;
- every participant/owner query includes its authorization boundary;
- TTL cannot delete held evidence and application expiry does not wait for TTL;
- encryption/digest/query behavior works without logging plaintext;
- dry-run and reconciliation counts are reviewed before backfill/cutover; and
- production contains no mutation from G3.

This contract is design evidence, not proof of an Atlas deployment, index,
encryption setting, backup or production data state.

## D0 managed-Shop collection boundaries

The following collections extend the G3 catalog for managed physical Shop and W1
account readiness. The `addresses` schema-v2 repository and transactional
application authority are implemented but have no active HTTP/mobile adapter;
other implementation and all index application remain separate authorized
milestones.

| Collection | Responsibility |
|---|---|
| `addresses` | Buyer destination and seller origin addresses; legacy rows remain unversioned-only, while V2 reads/writes require schema 2, exact owner scope, strict resource CAS, independent operational `addressVersion`, application-encrypted PII, transaction-owned exactly-one-default enforcement, lifecycle retention, and same-transaction sanitized audit |
| `address_provider_bindings` | Server-owned OTO short-address resolution evidence bound to exact owner, address version, and location revision; schema v2 protects the short code and complete strict projection in a contextual AES-256-GCM envelope, retains only safe metadata/digest/timeline fields in plaintext, and bounds precise-PII purge to 30 days after expiry or an earlier stale/revoked transition; historical minimized evidence is retained, invalid retention/decryption/digest state fails closed, and stale bindings are never commerce-current |
| `carts` | Persistent server-backed carts |
| `checkout_sessions` | Checkout command/session state with immutable snapshots |
| `orders` | Authoritative Shop orders |
| `order_items` | Immutable order line snapshots |
| `fulfillment_groups` | Seller-origin fulfillment grouping per order |
| `payment_attempts` | NeoLeap/Al Rajhi payment attempt state |
| `payment_events` | Provider payment event idempotency records |
| `payment_receipts` | Backend-confirmed payment receipts |
| `ledger_entries` | Internal reconciliation ledger (not public escrow) |
| `shipping_quote_snapshots` | Immutable OTO quote snapshots at selection |
| `oto_provider_orders` | OTO provider order/shipment state |
| `shipping_events` | Shipment tracking events |
| `refund_cases` | Manual refund case workflow |
| `settlement_cases` | Manual seller settlement workflow |
| `settlement_case_order_lines` | Eligible order lines per settlement case |
| `seller_settlement_beneficiaries` | Encrypted IBAN beneficiary records |
| `notification_preferences` | Owner notification preference document |
| `reconciliation_runs` | Payment/shipping/settlement reconciliation jobs |

W1 implements the dormant V2 `addresses` repository/application authority,
`seller_settlement_beneficiaries`, `notification_preferences`, and provisioning
idempotency evidence as needed. Cart/checkout/order/payment/shipping collections
are documented for W3-W5 implementation. Address route activation, index apply,
and migration apply remain separate milestones.

### SVC01A2 settlement beneficiary status

Initial create `NONE -> VERIFIED` is implemented in uncommitted code with
`OWNER_ATTESTED_STRUCTURAL_V1` and `bankOwnershipVerified=false`.
`A2_RUNTIME_ACTIVATION` is `BLOCKED_PENDING_INDEX_VERIFY`; no live database
mutation or index apply occurred. Publication readiness (A3) and beneficiary
replacement/supersession/change (SVC01B) remain deferred.

## P5D managed custom-offer persistence

Canonical `offers` and `checkout_sessions` use the explicit
`commerceDomain: services_managed` discriminator. Offer revisions, accepted
checkout snapshots, `audit_events` and `unsafe_command_idempotency` records are
strictly parsed and transactionally coupled with real conversation activity.
Provider drafts are excluded from client repository predicates. Current
mutable eligibility rows receive internal CAS `commerceFence` counters; these
are absent from DTOs, legal evidence and hashes. Four separate managed retention
classes use policy version, purgeAfter and legalHold. See
[the managed offer contract](../04-contracts/managed-service-offers.md).
No production database/index mutation or provider activation occurred.

## P5E direct-publication checkout persistence

The same `checkout_sessions`, `audit_events` and `unsafe_command_idempotency`
collections gain a strict schema-2 publication adapter. There is no separate
checkout or intent collection and no fabricated offer/conversation. The shared
transaction engine couples mutable authority fences, immutable selected terms,
session, sanitized audit and retained command result. Existing P5D schema-1
records and hashes remain unchanged and use their original parser.

Managed offer/revision uniqueness is narrowed to rows with a string `offerId`;
new partial uniqueness covers managed publication source + buyer + intent.
Existing owner-read and hold-aware TTL definitions apply to both. The exact
production index replacement/activation and evidence-preserving rollback are
documented in [general checkout](../04-contracts/general-service-checkout.md).
Only disposable replica-set application is part of P5E; no production index or
database changes are authorized by code completion.

## P5F managed requirements persistence

`client_briefs` and `client_brief_submissions` retain exact schema-1 parsers and
hashes. Existing v1 repository methods explicitly filter `schemaVersion: 1`.
New schema-2 methods use owner-scoped predicates and strict independent parsers;
there is no migration or replacement collection. Submissions are insert-only
immutable revisions. The head stores exact checkout binding, frozen normalized
definitions and hash, private answers, current immutable pointer, version and
provisional retention metadata. No commercial snapshot or money is copied.

Existing buyer/create-key and brief/revision/source-version unique indexes are
shared safely across both versions. The only new index is
`uq_client_briefs_managed_checkout_v2`, unique on `binding.checkoutSessionId`
with partial filter `schemaVersion: 2`, marked `reservedInactive: true`.
`ACTIVE_INDEX_MANIFEST` and REL-A readiness requirements remain unchanged.
The exact reserved index is applied only in the owned disposable proof database.

Requirements writes increment a bounded internal `requirementsMutationFence`
outside the existing checkout snapshot and commercial version. Both original
checkout parsers strip and validate this metadata. It serializes requirements
transactions against existing cancellation writers while preserving all P5D/P5E
snapshot bytes, hashes, DTOs and ordinary cancellation semantics. Requirements,
command reference and reference-only audit writes are atomic. No new production
TTL/purge, attachment purpose or retention registry is activated. See
[managed requirements](../04-contracts/managed-service-requirements.md) for
retention/evidence separation and controlled production index activation order.
