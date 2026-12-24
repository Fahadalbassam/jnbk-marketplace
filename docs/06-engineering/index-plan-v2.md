---
title: "MongoDB Index Plan v2"
status: "P3A1.3 MANIFEST DOCUMENTED — NOT APPLIED"
owner: "Data / Architecture / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-24"
---

# MongoDB index plan v2

## G5.1 implementation note

The canonical manifest is encoded in `lib/db/index-manifest.ts` with a pure
read-only planner in `lib/db/index-planner.ts`. The planner may classify
indexes as satisfied, missing, different, unexpected, or
`unsafe-change-requires-review`, but exposes **no** `createIndex`, `dropIndex`,
or automatic apply command. GitHub-hosted CI is disabled; index contract tests
run locally via `npm run check:db-contract`.

## Purpose and safety

This is the canonical logical index manifest. The original 37-collection
catalog remains recorded in
[Database v2](database-v2.md#exact-collection-catalog-37); later phase rows are
recorded here when their repository contracts are added. It is documentation
only: this phase does not connect to MongoDB, create/drop/rebuild an index, run
`collMod`, alter validation, explain production queries, or mutate data.

Development (`cluster0` / `jnbk_v2_dev`), test (`cluster0` / `jnbk_v2_test`)
and production (`JNBKmarketplace` / `jnbk_v2_prod`) use the
same versioned index manifest. Only the `mongodb+srv://` secret URI and
environment-approved operational rollout settings vary. Development and test
share the `cluster0` deployment name but use separate database names and
separate least-privilege runtime users.

## Index conventions

- MongoDB's mandatory unique `_id_` index exists on every collection and is not
  repeated in the manifest table.
- All IDs and enum codes use simple/binary collation. A case-insensitive public
  value stores a canonical normalized digest/key and indexes that key; it does
  not rely on an implicit collection collation.
- Index names are stable and explicitly declared. A changed key/options
  combination is a new manifest migration, not a silent name reuse.
- `uq_` means unique; `ix_` means query/sort; `ttl_` means cleanup TTL.
- Partial unique indexes use the stated filter. Application validation remains
  mandatory because a unique index is not authorization.
- Unless a collection row states a stricter eligibility key, TTL uses
  `{ purgeAfter: 1 }`, `expireAfterSeconds: 0`. Upload roots use the separately
  armed `purgeEligibleAt` key described below. Access denial occurs
  synchronously in application logic; TTL is asynchronous cleanup only.
- A document under legal hold has no active `purgeAfter`. TTL is never used on
  immutable evidence before its retention/hold decision.
- Query indexes put exact equality boundaries (owner, participant, parent,
  state) before range/sort keys. Repositories must not remove authorization
  predicates to obtain a faster plan.
- User-supplied sort fields are allowlisted to named index-backed orders.
- Atlas Search/vector indexes, if later required for public discovery, need a
  separate privacy, analyzer, cost and rollout contract. They are not invented
  here.

## Canonical index manifest

Key documents are shown in MongoDB order. `partial(...)` means
`partialFilterExpression`; `TTL(0)` means `expireAfterSeconds: 0`.

|   # | Collection                     | Required indexes beyond `_id_`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --: | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `users`                        | `ix_users_email_digest` `{canonicalEmailDigest:1,status:1}` partial(`{canonicalEmailDigest:{$type:"string"}}`), non-unique and restricted to controlled conflict/recovery lookup; `ix_users_phone_digest` `{canonicalPhoneDigest:1,status:1}` partial(`{canonicalPhoneDigest:{$type:"string"}}`), same rule; `ix_users_status_updated` `{status:1,updatedAt:-1,_id:1}`; `ix_users_deletion` `{deletionState:1,purgeAfter:1}`                                                                                                                                                                                                                                                                                                                                                                       |
|   2 | `identity_links`               | `uq_identity_links_principal_lifetime` `{issuer:1,subject:1}` unique across all statuses; `ix_identity_links_user_status` `{userId:1,status:1,linkedAt:-1}`; `ix_identity_links_connection_status` `{connection:1,status:1,lastSeenAt:-1}`; `ix_identity_links_revoked` `{status:1,revokedAt:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
|   3 | `profiles`                     | `uq_profiles_retained_handle` `{publicHandleKey:1}` unique partial(`{publicHandleKey:{$type:"string"}}`); `uq_profiles_user` `{userId:1}` unique; `ix_profiles_public_discovery` `{state:1,profileType:1,updatedAt:-1,_id:1}`; `ix_profiles_purge` `{deletionState:1,purgeAfter:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
|   4 | `sessions`                     | `uq_sessions_token_digest` `{tokenDigest:1}` unique; `ix_sessions_user_status_expiry` `{userId:1,status:1,absoluteExpiresAt:1}`; `ix_sessions_family_status` `{rotationFamilyId:1,status:1,issuedAt:-1}`; `uq_sessions_predecessor_successor` `{predecessorId:1}` unique partial(`{predecessorId:{$type:"string"}}`); `ttl_sessions_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                                                                                                                                                                                                                                                                                                 |
|   5 | `mobile_device_sessions`       | `uq_mobile_active_installation` `{userId:1,installationId:1}` unique partial(`{status:"active"}`); `ix_mobile_provider_session_family` `{providerSessionFamilyRefDigest:1,status:1}` partial(`{providerSessionFamilyRefDigest:{$type:"string"}}`); `ix_mobile_user_status_expiry` `{userId:1,status:1,absoluteExpiresAt:1}`; `ix_mobile_device_key` `{deviceKeyRef:1,status:1}`; `ttl_mobile_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                                                                                                                                                                                                                                        |
|   6 | `capability_grants`            | `ix_capability_user_effective` `{userId:1,capabilityCode:1,scopeType:1,scopeId:1,status:1,effectiveFrom:1,effectiveUntil:1}`; `uq_capability_active_source` `{userId:1,capabilityCode:1,scopeType:1,scopeId:1,sourceType:1,sourceId:1}` unique partial(`{status:"active"}`); `ix_capability_expiry` `{status:1,effectiveUntil:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
|   7 | `role_assignments`             | `ix_roles_user_effective` `{userId:1,roleCode:1,scopeType:1,scopeId:1,status:1,effectiveFrom:1,effectiveUntil:1}`; `uq_roles_active_assignment` `{userId:1,roleCode:1,scopeType:1,scopeId:1}` unique partial(`{status:"active"}`); `ix_roles_expiry` `{status:1,effectiveUntil:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
|   8 | `listings`                     | M2B1 `ix_listings_public_published` `{schemaVersion:1,lifecycleState:1,moderationState:1,deletionState:1,"taxonomyRelease.status":1,publishedAt:-1,_id:1}` partial on schema v1, `PUBLISHED`, `APPROVED`, active/non-deleted, BSON Date publication time, and published taxonomy release; non-unique, non-sparse, non-TTL                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
|   9 | `services`                     | `ix_services_owner_state_updated` `{ownerUserId:1,state:1,updatedAt:-1,_id:1}`; `ix_services_public_category_sort` `{state:1,categoryCode:1,publishedAt:-1,_id:1}`; `ix_services_public_delivery_sort` `{state:1,deliveryMode:1,publishedAt:-1,_id:1}`; `uq_services_owner_create_key` `{ownerUserId:1,createIdempotencyKeyDigest:1}` unique                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|  10 | `provider_profiles`            | `uq_provider_profiles_user` `{userId:1}` unique; `ix_provider_profiles_public_category` `{state:1,categoryCodes:1,updatedAt:-1,_id:1}`; `ix_provider_profiles_review_queue` `{state:1,reviewPriority:-1,submittedAt:1,_id:1}`; `ix_provider_profiles_tier_internal` `{verificationTier:1,state:1,updatedAt:-1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
|  11 | `saved_resources`              | `uq_saved_active_target` `{ownerUserId:1,resourceType:1,resourceId:1}` unique partial(`{state:"active"}`); `ix_saved_owner_created` `{ownerUserId:1,state:1,createdAt:-1,_id:1}`; `ix_saved_target` `{resourceType:1,resourceId:1,state:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
|  12 | `conversations`                | `ix_conversations_context_state` `{contextType:1,contextId:1,state:1,updatedAt:-1}`; `ix_conversations_updated` `{state:1,updatedAt:-1,_id:1}`; `uq_conversations_context_participants_epoch` `{contextType:1,contextId:1,participantSetHash:1,epoch:1}` unique partial(`{contextId:{$type:"string"}}`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
|  13 | `conversation_participants`    | `uq_conversation_participant` `{conversationId:1,userId:1}` unique; `ix_participants_user_inbox` `{userId:1,status:1,lastActivityAt:-1,conversationId:1}`; `ix_participants_conversation_status` `{conversationId:1,status:1,userId:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
|  14 | `messages`                     | `uq_messages_conversation_sequence` `{conversationId:1,sequence:1}` unique; `ix_messages_conversation_created` `{conversationId:1,createdAt:-1,_id:1}`; `uq_messages_sender_command` `{conversationId:1,senderUserId:1,idempotencyKeyDigest:1}` unique; `ix_messages_sender_created` `{senderUserId:1,createdAt:-1}`; `ix_messages_purge` `{deletionState:1,purgeAfter:1}`                                                                                                                                                                                                                                                                                                                                                                                                                         |
|  15 | `external_workspaces`          | `uq_workspaces_source_revision` `{sourceType:1,sourceId:1,acceptedRevision:1}` unique; `ix_workspaces_participant_state` `{participantUserIds:1,lifecycleState:1,updatedAt:-1,_id:1}` multikey; `ix_workspaces_context_state` `{workspaceType:1,lifecycleState:1,updatedAt:-1}`; `ix_workspaces_restrictions` `{restrictionStates:1,updatedAt:-1}` multikey                                                                                                                                                                                                                                                                                                                                                                                                                                        |
|  16 | `offers`                       | `ix_offers_listing_state_created` `{listingId:1,state:1,createdAt:-1,_id:1}`; `ix_offers_offeror_state` `{offerorUserId:1,state:1,updatedAt:-1,_id:1}`; `ix_offers_listing_owner_state` `{listingOwnerUserId:1,state:1,updatedAt:-1,_id:1}`; `uq_offers_actor_command` `{listingId:1,offerorUserId:1,idempotencyKeyDigest:1}` unique                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
|  17 | `bids`                         | `ix_bids_listing_state_amount` `{listingId:1,state:1,amountMinor:-1,createdAt:1,_id:1}`; `ix_bids_bidder_state` `{bidderUserId:1,state:1,updatedAt:-1,_id:1}`; `uq_bids_actor_command` `{listingId:1,bidderUserId:1,idempotencyKeyDigest:1}` unique; `ix_bids_expiry` `{state:1,expiresAt:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
|  18 | `proposals`                    | `ix_proposals_context_state` `{serviceId:1,inquiryId:1,state:1,updatedAt:-1,_id:1}`; `ix_proposals_provider_state` `{providerUserId:1,state:1,updatedAt:-1,_id:1}`; `ix_proposals_client_state` `{clientUserId:1,state:1,updatedAt:-1,_id:1}`; `uq_proposals_actor_command` `{serviceId:1,clientUserId:1,providerUserId:1,idempotencyKeyDigest:1}` unique                                                                                                                                                                                                                                                                                                                                                                                                                                          |
|  19 | `payment_schedules`            | `uq_schedules_workspace_version` `{workspaceId:1,scheduleVersion:1}` unique; `ix_schedules_workspace_state` `{workspaceId:1,state:1,updatedAt:-1}`; `uq_schedules_author_command` `{workspaceId:1,authorUserId:1,idempotencyKeyDigest:1}` unique                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
|  20 | `participant_acknowledgements` | `uq_ack_exact_statement` `{workspaceId:1,epoch:1,termsVersion:1,participantUserId:1,statementCode:1}` unique; `ix_ack_workspace_version` `{workspaceId:1,epoch:1,termsVersion:1,createdAt:1}`; `ix_ack_participant_created` `{participantUserId:1,createdAt:-1}`; `uq_ack_actor_command` `{workspaceId:1,participantUserId:1,idempotencyKeyDigest:1}` unique                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|  21 | `reference_documents`          | `ix_reference_parent_purpose_state` `{parentType:1,parentId:1,purposeCode:1,state:1,createdAt:-1,_id:1}`; `ix_reference_owner_created` `{ownerUserId:1,createdAt:-1,_id:1}`; `uq_reference_upload_purpose` `{uploadId:1,purposeCode:1}` unique; `ttl_reference_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
|  22 | `notifications`                | `ix_notifications_recipient_inbox` `{recipientUserId:1,state:1,createdAt:-1,_id:1}` partial(`{recipientUserId:{$type:"string"}}`); `uq_notifications_event_consumer` `{sourceEventId:1,consumerCode:1,recipientKey:1,channel:1}` unique; `ix_notifications_delivery` `{deliveryState:1,nextAttemptAt:1,claimExpiresAt:1,createdAt:1}`; `ttl_notifications_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                                                                                                                                                                                                                                                                           |
|  23 | `uploads`                      | `uq_uploads_bucket_object` `{"sourceManifest.bucketCode":1,"sourceManifest.objectKey":1}` unique partial on both nested string fields; `ix_uploads_owner_state` `{ownerUserId:1,state:1,createdAt:-1,_id:1}`; `ix_uploads_scan_lease_reclaim` `{"currentScanAttempt.leaseExpiresAt":1,_id:1}` partial on `SCANNING`, active/non-deleted roots with an `ACTIVE` attempt and BSON-date lease expiry; `uq_uploads_actor_intent` `{ownerUserId:1,purposeCode:1,intentIdempotencyKeyDigest:1}` unique; `ttl_uploads_purge_eligible` `{purgeEligibleAt:1}` TTL(0) partial only on a complete `DELETED`/`deleted` root with BSON-date `deletedAt`, `purgeAfter`, and separately armed `purgeEligibleAt`, string receipt ID/digest, and zero active references/holds.                                                                                                                                                  |
|  24 | `upload_decisions`             | `uq_upload_decisions_upload_order` `{uploadId:1,acceptedOrder:1}` unique; `uq_upload_decisions_idempotency` `{uploadId:1,idempotencyKeyDigest:1}` unique; `uq_upload_decisions_attempt` `{uploadId:1,decisionType:1,scanAttemptId:1,scanLeaseId:1}` unique partial on malware decisions with string attempt/lease IDs; `uq_upload_decisions_provider_event` `{providerCode:1,providerEventDigest:1}` unique partial on string event digests.                                                                                                                                                                                                                                                                                                         |
| 24a | `upload_deletion_receipts`     | `uq_upload_deletion_receipts_operation` `{uploadId:1,deletionOperationId:1}` unique; `ix_upload_deletion_receipts_upload_completed` `{uploadId:1,completedAt:-1}`; `uq_upload_deletion_receipts_idempotency` `{uploadId:1,idempotencyKeyDigest:1}` unique. No TTL: receipt/evidence retention is separate from root purge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 24b | `upload_references`            | `ix_upload_references_upload_state` `{uploadId:1,state:1,_id:1}`; `uq_upload_references_attach_idempotency` `{uploadId:1,"attachCommand.idempotencyKeyDigest":1}` unique; `uq_upload_references_detach_idempotency` `{uploadId:1,"detachCommand.idempotencyKeyDigest":1}` unique partial on a string detach digest. No TTL.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 24c | `upload_holds`                 | `ix_upload_holds_upload_state` `{uploadId:1,state:1,_id:1}`; `uq_upload_holds_apply_idempotency` `{uploadId:1,"applyCommand.idempotencyKeyDigest":1}` unique; `uq_upload_holds_clear_idempotency` `{uploadId:1,"clearCommand.idempotencyKeyDigest":1}` unique partial on a string clear digest. No TTL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
|  25 | `reports`                      | `ix_reports_reporter_state` `{reporterUserId:1,state:1,createdAt:-1,_id:1}`; `ix_reports_target_state` `{targetType:1,targetId:1,state:1,createdAt:-1,_id:1}`; `ix_reports_triage_queue` `{state:1,priority:-1,createdAt:1,_id:1}`; `uq_reports_reporter_command` `{reporterUserId:1,targetType:1,targetId:1,idempotencyKeyDigest:1}` unique                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|  26 | `moderation_cases`             | `ix_cases_queue` `{state:1,priority:-1,updatedAt:1,_id:1}`; `ix_cases_assignee_state` `{assigneeUserId:1,state:1,updatedAt:-1,_id:1}`; `ix_cases_target` `{targetType:1,targetId:1,state:1}`; `ix_cases_review` `{"legalHold.active":1,reviewAt:1}`; command replay receipts use `uq_audit_source_event`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
|  27 | `audit_events`                 | `ix_audit_request_time` `{requestId:1,createdAt:1}`; `ix_audit_correlation_time` `{correlationId:1,createdAt:1}`; `ix_audit_actor_time` `{actorId:1,createdAt:-1,_id:1}`; `ix_audit_target_time` `{targetType:1,targetId:1,createdAt:-1}`; `ix_audit_action_time` `{actionCode:1,createdAt:-1}`; `uq_audit_source_event` `{sourceSystem:1,sourceEventDigest:1}` unique partial(`{sourceEventDigest:{$type:"string"}}`); `ttl_audit_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                                                                                                                                                                                                  |
|  28 | `rate_limit_state`             | `uq_rate_counter_bucket` `{policyCode:1,subjectDigest:1,windowStart:1,scopeDigest:1}` unique partial(`{entryType:"counter"}`); `ix_rate_exhausted` `{policyCode:1,state:1,windowEnd:1}` partial(`{entryType:"counter"}`); `uq_rate_replay_key` `{namespace:1,keyDigest:1}` unique partial(`{entryType:"replay"}`); `ix_rate_replay_expiry` `{namespace:1,state:1,expiresAt:1}` partial(`{entryType:"replay"}`); `ttl_rate_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                                                                                                                                                                                                           |
|  29 | `feature_definitions`          | `uq_features_code` `{code:1}` unique; `ix_features_state_type` `{state:1,type:1,code:1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
|  30 | `feature_flags`                | `uq_flags_scope` `{featureCode:1,environment:1,scopeType:1,scopeId:1}` unique; `ix_flags_effective` `{environment:1,state:1,effectiveFrom:1,effectiveUntil:1}`; `ix_flags_updated` `{environment:1,updatedAt:-1}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
|  31 | `account_security_events`      | `ix_security_user_time` `{userId:1,createdAt:-1,_id:1}` partial(`{userId:{$type:"string"}}`); `ix_security_type_time` `{eventType:1,createdAt:-1}`; `ix_security_request` `{requestId:1,createdAt:1}`; `ix_security_provider_correlation` `{providerCode:1,providerCorrelationDigest:1}` partial(`{providerCorrelationDigest:{$type:"string"}}`); `ix_security_session_family` `{sessionFamilyId:1,createdAt:-1}` partial(`{sessionFamilyId:{$type:"string"}}`); `uq_security_source_event` `{sourceSystem:1,sourceEventDigest:1}` unique partial(`{sourceEventDigest:{$type:"string"}}`); `ttl_security_purge` `{purgeAfter:1}` TTL(0)                                                                                                                                                            |
|  32 | `plan_definitions`             | `uq_plan_definitions_code` `{code:1}` unique; `ix_plan_definitions_state` `{state:1,updatedAt:-1}`; all remain unused while deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
|  33 | `plan_versions`                | `uq_plan_versions_number` `{planId:1,versionNumber:1}` unique; `ix_plan_versions_plan_created` `{planId:1,createdAt:-1}`; `ix_plan_versions_state` `{state:1,createdAt:-1}`; all remain unused while deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
|  34 | `subscriptions`                | `ix_subscriptions_subject_status` `{subjectType:1,subjectId:1,status:1,updatedAt:-1}`; `uq_subscriptions_provider_id` `{billingProvider:1,providerSubscriptionIdDigest:1}` unique partial(`{providerSubscriptionIdDigest:{$type:"string"}}`); `ix_subscriptions_renewal` `{status:1,renewalAt:1}`; all remain unused while deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
|  35 | `entitlement_grants`           | `ix_entitlements_subject_feature` `{subjectType:1,subjectId:1,featureCode:1,status:1,effectiveFrom:1,effectiveUntil:1}`; `uq_entitlements_source` `{subjectType:1,subjectId:1,featureCode:1,sourceType:1,sourceId:1}` unique; all remain unused while deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
|  36 | `usage_counters`               | `uq_usage_period` `{subjectType:1,subjectId:1,featureCode:1,scopeType:1,scopeId:1,periodStart:1,periodEnd:1}` unique; `ix_usage_period_end` `{periodEnd:1}`; all remain unused while deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
|  37 | `billing_events`               | `uq_billing_provider_event` `{billingProvider:1,providerEventIdDigest:1}` unique; `ix_billing_status_created` `{status:1,createdAt:1}`; `ix_billing_subscription_created` `{subscriptionId:1,createdAt:-1}`; all remain unused while deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Unique-constraint semantics

### Identity

`uq_identity_links_principal_lifetime` is the hard race and reassignment
barrier for the identity
contract. On duplicate key, the command re-reads the exact
`issuer + subject`. It may return an existing idempotent result only when the
immutable link points to the same intended `userId` and request digest;
otherwise it fails and emits a security event. A same-user relink is an audited
status/epoch CAS on this document, never a new insert. It never searches
email/phone.

Contact-digest indexes on `users` are deliberately non-unique. A zero, one or
many contact match never creates a principal or selects an account. These
indexes are available only to a controlled conflict/recovery policy; ordinary
login/linking never queries them.

### Participation and child resources

`uq_conversation_participant` prevents duplicate membership, but every read and
write still filters for `status:"active"` and current parent state. Message,
schedule, acknowledgement, document and upload IDs are never queried as
authorization by themselves.

### Idempotency

Unique command indexes bind a digest of the client key to actor and parent.
The document also stores the normalized request digest. Duplicate key handling:

1. load by the full unique command scope;
2. constant-time compare the stored request digest;
3. return the original result if equal;
4. otherwise return `IDEMPOTENCY_CONFLICT`; and
5. never repeat side effects.

Expired idempotency evidence is purged only after the maximum retry/side-effect
window and any audit/hold requirement.

## Query-shape register

Before implementation, each repository method registers:

- collection and named index;
- exact equality authorization boundary;
- filter, sort and cursor tuple;
- maximum page size and projection;
- expected cardinality/selectivity;
- whether it can become multikey;
- privacy classification; and
- acceptable explain-plan evidence in development/test.

Critical shapes include exact identity resolution, session token digest,
current grants/roles, owner discovery management, participant inbox,
conversation message cursor, workspace participant list, moderation queue,
notification inbox/outbox delivery claim, scan queue and checksum verification,
rate bucket increment and atomic one-time socket-ticket replay consume.

Cursor pagination uses the full stable sort tuple, including `_id` as the final
tiebreaker. Offset/skip pagination is not used for unbounded user-facing lists.

## Rollout procedure for a later authorized pass

1. Verify branch/artifact, environment, `mongodb+srv://` URI database name and
   least-privilege migration principal without printing secrets.
2. Load the versioned canonical schema/index manifest.
3. Read current index metadata and produce a redacted diff. Never drop an
   unknown index automatically.
4. Validate duplicate candidates and unsupported field types with read-only,
   count-only queries. A uniqueness conflict stops the migration; no
   auto-deduplication.
5. Create/rebuild one reviewed index at a time with Atlas capacity, replication
   lag and application latency monitoring. Use hidden-index validation only if
   supported and approved for the target Atlas version/tier.
6. Explain registered query shapes in development, then test, using sanitized
   representative data. Production explain/rollout requires a separate
   operational window.
7. Record manifest version, index name/options/result, actor, environment and
   timing in migration evidence.
8. Roll back application usage before considering index removal. Dropping an
   index is a separate destructive approval.

Live Atlas reconciliation remains deferred; therefore no automatic index
application exists in G5.1, and no test or production index mutation is
authorized by this documentation pass.

## Validation gates

- Every one of the 37 proposed collections appears exactly once in this
  manifest.
- All active identity, ownership, participation, state, idempotency, queue and
  TTL query shapes have a named index.
- Deferred monetization indexes may be prepared only in an authorized migration;
  their presence must not enable repository writes or billing behavior.
- No index implies public visibility or authorization.
- No TTL index acts on held data or replaces synchronous expiry.
- No production index operation is part of G3.

Index documentation is not runtime proof. Actual index metadata, query plans,
duplicate scans, latency and rollback behavior require later evidence.

## T2B2 Service Gig supersession note (2026-08-03)

The G3 `services` row above names legacy indexes
`ix_services_owner_state_updated`, `ix_services_public_category_sort` and
`ix_services_public_delivery_sort`. Those names were **planned only** in the
historical G3 manifest; there is no evidence they were applied to a shared
environment. T2B2 replaces them with the authoritative Service Gig index set
encoded in `lib/db/index-manifest.ts` at manifest version `t2b2-v1-0`
(`INDEX_MANIFEST_VERSION`). Any future shared-environment rollout must treat
the T2B2 manifest as the apply authority and run an explicit index-plan diff;
this note does not authorize production index deletion or application.

## M2B1 Listing supersession note (2026-08-11)

Manifest version `m2b1-v1-0` replaces the four historical Listing definitions
with the single unfiltered newest-public shape above. The removed definitions
used stale `state`, `categoryCode`, and `locationCode` fields, or required a
create-idempotency digest for a create command that M2B1 does not implement.
They are not retained as runtime authority.

The M2B1 repository records `ix_listings_public_published` as its expected
performance index but does not issue a MongoDB hint because this milestone has
no runtime index-readiness proof or reviewed apply path. The query remains
correct, bounded to at most 51 returned structural candidates, and potentially
slower until the index is applied through a separately authorized operational
change. Documents examined and blocking-sort work can remain collection-scale
without that runtime index proof. No
Atlas metadata was inspected, no index was created or dropped, and manifest
presence is not runtime proof. Category/condition indexes remain deferred with
their public query dimensions.

## OTO-R1.1 provider-binding privacy closeout (2026-08-15)

Manifest version `oto-r1-1-binding-privacy-v1-0` defines four indexes for
`address_provider_bindings`: one schema-v2 partial unique current-resolution
identity, one owner/address lookup, one status/policy-expiry lookup, and one
`status + precisePiiPurgeAfter + _id` retention lookup. None indexes the short
address, National Address fields, coordinates, provider response body, token,
ciphertext, IV, or authentication tag. This source-only change does not apply
an index or mutate Atlas; exact development application and one controlled
sandbox proof are deferred to the separately authorized OTO-R2A run.

## P2 provider-agreement authority note (2026-08-23)

At the P2 closeout, `INDEX_MANIFEST_VERSION` was
`p2-provider-agreement-authority-v1`. It added five manifest definitions for
the append-only Provider Agreement version and acceptance authorities:

- unique agreement-key/version authority and current published/effective
  lookup on `provider_agreement_versions`;
- unique acceptance identity and owner/candidate/version uniqueness; and
- exact owner/candidate/version/hash lookup on
  `provider_agreement_acceptances`.

Manifest presence is not a migration or runtime database proof. No index
operation, collection creation, document seed, or Atlas mutation was performed
for P2. A later owner-authorized operational run must apply and verify these
definitions against the approved development target before any live content is
registered.

## P3A1 upload governance foundation (2026-08-23)

The current `INDEX_MANIFEST_VERSION` is
`p3a1.1-upload-governance-authority-hardening-v1`. The upload storage tuple
uniqueness index is partial on both bound fields because P3A1 intents have no
storage binding until a later transport phase. The upload purge TTL is also
partial: only rows with `state:"DELETED"`, `deletionState:"deleted"`, a
deletion timestamp, a deletion proof, inactive hold, detached/unreferenced
reference state, and BSON-date `purgeAfter` are eligible. Active, held,
pending, rejected, and expired roots therefore cannot disappear before an
explicit deletion proof. Decision history is ordered by
`acceptedUploadVersion`. No index operation, collection creation, document
seed, or Atlas mutation was performed for P3A1.1.

## P3A1.2 exact-authority successor (2026-08-23)

`INDEX_MANIFEST_VERSION` is now
`p3a1.2-upload-exact-authority-v1`. The existing upload storage tuple index
continues to use a partial nested `sourceManifest.bucketCode` /
`sourceManifest.objectKey` predicate, and the upload purge TTL remains
root-only and fail-closed on deleted state, deletion receipt proof, inactive
hold, detached/unreferenced reference, and due `purgeAfter`.

P3A1.2 adds only definitions consumed by the exact-authority repositories:

- unique `(uploadId, acceptedOrder)` and unique
  `(uploadId, idempotencyKeyDigest)` decision constraints;
- the built-in unique deletion receipt `_id` plus unique
  `(uploadId, deletionOperationId)` append constraints; and
- `(uploadId, completedAt)` lookup for exact durable receipt reads.

The `upload_deletion_receipts` collection is registered in the security /
governance category. Manifest presence is not runtime proof: no index was
created, dropped, applied, or reconciled against Atlas, and no MongoDB data
was mutated in P3A1.2.

## P3A1.3 transactional-authority successor (2026-08-24)

`INDEX_MANIFEST_VERSION` is now
`p3a1.3-upload-transactional-authority-v2`. The final upload rows above match
the exact repository field paths and current query consumers. Stale P3A1.2
claims for root `bucketCode`/`objectKey`, `idempotencyKeyDigest`, checksum,
parent-purpose, and scan-queue indexes are not carried forward when no final
P3A1.3 repository query consumes them.

P3A1.3 retains the partial nested source tuple and defines:

- exact intent replay on
  `(ownerUserId, purposeCode, intentIdempotencyKeyDigest)`;
- bounded discovery of expired active scan leases on
  `(currentScanAttempt.leaseExpiresAt, _id)`; this is a non-TTL worker-recovery
  index and the repository performs the exact attempt/lease/version CAS;
- unique decision accepted order, command idempotency, malware attempt/lease,
  and provider event identity;
- deletion receipt operation and idempotency uniqueness plus completed-time
  lookup;
- durable reference upload/state lookup and attach/detach idempotency; and
- durable hold upload/state lookup and apply/clear idempotency.

Only the root has TTL authority, and deletion completion does not arm it.
Deletion records `purgeAfter` while leaving `purgeEligibleAt` null. After that
deadline, a separate transactional coordinator reloads and strictly verifies
the exact deletion receipt, source/target lineage, current retention authority,
zero reference/hold aggregates, and the final authority fence. Its root CAS and
mandatory audit atomically set `purgeEligibleAt` to repository server time.

The TTL key is `purgeEligibleAt`, and its partial predicate requires `DELETED`
state, deleted retention state, BSON-date deletion, purge, and eligibility
fields, string receipt ID/digest, and zero active references and holds.
Decisions, audit events, receipts, references, and holds do not inherit that
TTL because evidence retention is separate from root purge.

Safe rollout is explicit: if any environment has the earlier
`ttl_uploads_purge` definition on `{purgeAfter:1}`, disable/drop that old index
before creating the new `ttl_uploads_purge_eligible` definition on
`{purgeEligibleAt:1}`. A temporary period with no upload-root TTL is the safe
failure mode; the two definitions must never coexist as active cleanup
authority. This source-only phase did not perform either operation.

No index was created, dropped, applied, verified against Atlas, or otherwise
reconciled in P3A1.3. No collection or document was mutated.

## SVC01A2 unsafe-command idempotency purge (manifest only)

SVC01A2 adds `ttl_unsafe_command_idempotency_purge` on
`unsafe_command_idempotency` to the manifest in uncommitted code. The definition
is documented and tooling-registered only; **INDEX_APPLIED: NO**.
`A2_RUNTIME_ACTIVATION` for initial beneficiary `NONE -> VERIFIED` create remains
`BLOCKED_PENDING_INDEX_VERIFY` until separately authorized inventory/apply/verify.
Runtime inventory/verification of the existing settlement-beneficiary indexes
remains deferred; publication readiness (A3) and beneficiary
replacement/supersession (SVC01B) also remain deferred.

## P5D managed custom-offer indexes

The manifest adds managed-domain unique offer series/revision and checkout
offer/revision indexes, bounded conversation/client history indexes and four
partial TTL indexes on retention.purgeAfter for offers, checkout_sessions,
audit_events and unsafe_command_idempotency. TTL filters require the managed
domain and legalHold=false. The existing actor/operation/key command index
remains the shared idempotency constraint. Legacy `uq_offers_actor_command`
becomes partial on string listingId so managed rows cannot collide on missing
legacy fields. Production must inventory and safely replace that existing
index before activation; createIndex alone cannot change an existing filter.
Only owned disposable indexes were applied here. See
[managed offers](../04-contracts/managed-service-offers.md).
