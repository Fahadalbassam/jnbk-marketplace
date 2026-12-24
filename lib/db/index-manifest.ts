import "server-only"

import type { CollectionName } from "@/lib/db/collection-names"

export type IndexKeyDirection = 1 | -1

export type IndexKeySpec = Readonly<Record<string, IndexKeyDirection>>

export type IndexDefinition = Readonly<{
  name: string
  collection: CollectionName
  keys: IndexKeySpec
  unique?: boolean
  sparse?: boolean
  expireAfterSeconds?: number
  partialFilterExpression?: Readonly<Record<string, unknown>>
  reservedInactive?: boolean
}>

type IndexInput = IndexDefinition

function index(definition: IndexInput): IndexDefinition {
  return Object.freeze({ ...definition })
}

function partial(
  expression: Record<string, unknown>
): Readonly<Record<string, unknown>> {
  return Object.freeze(expression)
}

export const INDEX_MANIFEST: readonly IndexDefinition[] = Object.freeze([
  index({
    name: "ix_users_email_digest",
    collection: "users",
    keys: { canonicalEmailDigest: 1, status: 1 },
    partialFilterExpression: partial({
      canonicalEmailDigest: { $type: "string" },
    }),
  }),
  index({
    name: "ix_users_phone_digest",
    collection: "users",
    keys: { canonicalPhoneDigest: 1, status: 1 },
    partialFilterExpression: partial({
      canonicalPhoneDigest: { $type: "string" },
    }),
  }),
  index({
    name: "ix_users_status_updated",
    collection: "users",
    keys: { status: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_users_deletion",
    collection: "users",
    keys: { deletionState: 1, purgeAfter: 1 },
  }),
  index({
    name: "uq_identity_links_principal_lifetime",
    collection: "identity_links",
    keys: { issuer: 1, subject: 1 },
    unique: true,
  }),
  index({
    name: "ix_identity_links_user_status",
    collection: "identity_links",
    keys: { userId: 1, status: 1, linkedAt: -1 },
  }),
  index({
    name: "ix_identity_links_connection_status",
    collection: "identity_links",
    keys: { connection: 1, status: 1, lastSeenAt: -1 },
  }),
  index({
    name: "ix_identity_links_revoked",
    collection: "identity_links",
    keys: { status: 1, revokedAt: 1 },
  }),
  index({
    name: "uq_profiles_retained_handle",
    collection: "profiles",
    keys: { publicHandleKey: 1 },
    unique: true,
    partialFilterExpression: partial({ publicHandleKey: { $type: "string" } }),
  }),
  index({
    name: "uq_profiles_user",
    collection: "profiles",
    keys: { userId: 1 },
    unique: true,
  }),
  index({
    name: "ix_profiles_public_discovery",
    collection: "profiles",
    keys: { state: 1, profileType: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_profiles_purge",
    collection: "profiles",
    keys: { deletionState: 1, purgeAfter: 1 },
  }),
  index({
    name: "uq_sessions_token_digest",
    collection: "sessions",
    keys: { tokenDigest: 1 },
    unique: true,
  }),
  index({
    name: "ix_sessions_user_status_expiry",
    collection: "sessions",
    keys: { userId: 1, status: 1, absoluteExpiresAt: 1 },
  }),
  index({
    name: "ix_sessions_family_status",
    collection: "sessions",
    keys: { rotationFamilyId: 1, status: 1, issuedAt: -1 },
  }),
  index({
    name: "uq_sessions_predecessor_successor",
    collection: "sessions",
    keys: { predecessorId: 1 },
    unique: true,
    partialFilterExpression: partial({ predecessorId: { $type: "string" } }),
  }),
  index({
    name: "ttl_sessions_purge",
    collection: "sessions",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_mobile_active_installation",
    collection: "mobile_device_sessions",
    keys: { userId: 1, installationId: 1 },
    unique: true,
    partialFilterExpression: partial({ status: "active" }),
  }),
  index({
    name: "ix_mobile_provider_session_family",
    collection: "mobile_device_sessions",
    keys: { providerSessionFamilyRefDigest: 1, status: 1 },
    partialFilterExpression: partial({
      providerSessionFamilyRefDigest: { $type: "string" },
    }),
  }),
  index({
    name: "ix_mobile_user_status_expiry",
    collection: "mobile_device_sessions",
    keys: { userId: 1, status: 1, absoluteExpiresAt: 1 },
  }),
  index({
    name: "ix_mobile_device_key",
    collection: "mobile_device_sessions",
    keys: { deviceKeyRef: 1, status: 1 },
  }),
  index({
    name: "ttl_mobile_purge",
    collection: "mobile_device_sessions",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "ix_capability_user_effective",
    collection: "capability_grants",
    keys: {
      userId: 1,
      capabilityCode: 1,
      scopeType: 1,
      scopeId: 1,
      status: 1,
      effectiveFrom: 1,
      effectiveUntil: 1,
    },
  }),
  index({
    name: "uq_capability_active_source",
    collection: "capability_grants",
    keys: {
      userId: 1,
      capabilityCode: 1,
      scopeType: 1,
      scopeId: 1,
      sourceType: 1,
      sourceId: 1,
    },
    unique: true,
    partialFilterExpression: partial({ status: "active" }),
  }),
  index({
    name: "ix_capability_expiry",
    collection: "capability_grants",
    keys: { status: 1, effectiveUntil: 1 },
  }),
  index({
    name: "ix_roles_user_effective",
    collection: "role_assignments",
    keys: {
      userId: 1,
      roleCode: 1,
      scopeType: 1,
      scopeId: 1,
      status: 1,
      effectiveFrom: 1,
      effectiveUntil: 1,
    },
  }),
  index({
    name: "uq_roles_active_assignment",
    collection: "role_assignments",
    keys: { userId: 1, roleCode: 1, scopeType: 1, scopeId: 1 },
    unique: true,
    partialFilterExpression: partial({ status: "active" }),
  }),
  index({
    name: "ix_roles_expiry",
    collection: "role_assignments",
    keys: { status: 1, effectiveUntil: 1 },
  }),
  index({
    name: "ix_listings_public_published",
    collection: "listings",
    keys: {
      schemaVersion: 1,
      lifecycleState: 1,
      moderationState: 1,
      deletionState: 1,
      "taxonomyRelease.status": 1,
      publishedAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({
      schemaVersion: 1,
      lifecycleState: "PUBLISHED",
      moderationState: "APPROVED",
      deletionState: "active",
      deletedAt: null,
      publishedAt: { $type: "date" },
      "taxonomyRelease.status": "published",
    }),
  }),
  index({
    name: "uq_services_owner_create_key",
    collection: "services",
    keys: { ownerUserId: 1, createIdempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "ix_services_owner_draft_updated",
    collection: "services",
    keys: { ownerUserId: 1, draftState: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_services_provider_visibility_updated",
    collection: "services",
    keys: {
      providerProfileId: 1,
      visibilityState: 1,
      updatedAt: -1,
      _id: 1,
    },
  }),
  index({
    name: "uq_services_active_publication",
    collection: "services",
    keys: { activePublicationId: 1 },
    unique: true,
    partialFilterExpression: partial({
      activePublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "uq_services_pending_publication",
    collection: "services",
    keys: { pendingPublicationId: 1 },
    unique: true,
    partialFilterExpression: partial({
      pendingPublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "ix_services_public_published",
    collection: "services",
    keys: {
      visibilityState: 1,
      adminSuppressionState: 1,
      activePublishedAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      activePublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "ix_services_public_category_published",
    collection: "services",
    keys: {
      visibilityState: 1,
      adminSuppressionState: 1,
      activeCategoryKey: 1,
      activePublishedAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      activePublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "ix_services_public_skill_published",
    collection: "services",
    keys: {
      visibilityState: 1,
      adminSuppressionState: 1,
      activeSkillIds: 1,
      activePublishedAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      activePublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "ix_services_public_provider_published",
    collection: "services",
    keys: {
      visibilityState: 1,
      adminSuppressionState: 1,
      providerProfileId: 1,
      activePublishedAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      activePublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "ix_services_public_currency_price",
    collection: "services",
    keys: {
      visibilityState: 1,
      adminSuppressionState: 1,
      activeCurrencyCode: 1,
      activeStartingPriceMinor: 1,
      _id: 1,
    },
    partialFilterExpression: partial({
      visibilityState: "ACTIVE",
      adminSuppressionState: "NONE",
      activePublicationId: { $type: "string" },
      activeCurrencyCode: { $type: "string" },
      activeStartingPriceMinor: { $type: "long" },
    }),
  }),
  index({
    name: "ix_services_moderation_pending",
    collection: "services",
    keys: { moderationState: 1, moderationSubmittedAt: 1, _id: 1 },
    partialFilterExpression: partial({
      moderationState: "PENDING",
      pendingPublicationId: { $type: "string" },
    }),
  }),
  index({
    name: "ix_services_purge_review",
    collection: "services",
    keys: { deletionState: 1, purgeAfter: 1, _id: 1 },
  }),
  index({
    name: "uq_service_publications_service_revision",
    collection: "service_publications",
    keys: { serviceId: 1, revision: 1 },
    unique: true,
  }),
  index({
    name: "uq_service_publications_source_version",
    collection: "service_publications",
    keys: { serviceId: 1, sourceDraftVersion: 1 },
    unique: true,
  }),
  index({
    name: "ix_service_publications_service_created",
    collection: "service_publications",
    keys: { serviceId: 1, revision: -1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_service_publications_owner_created",
    collection: "service_publications",
    keys: { ownerUserId: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_service_publications_provider_created",
    collection: "service_publications",
    keys: { providerProfileId: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_service_publications_disposition_submitted",
    collection: "service_publications",
    keys: { dispositionState: 1, submittedAt: 1, _id: 1 },
  }),
  index({
    name: "ix_client_briefs_buyer_state_updated",
    collection: "client_briefs",
    keys: { buyerUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "uq_client_briefs_managed_checkout_v2",
    collection: "client_briefs",
    keys: { "binding.checkoutSessionId": 1 },
    unique: true,
    partialFilterExpression: partial({ schemaVersion: 2 }),
    reservedInactive: true,
  }),
  index({
    name: "ix_client_briefs_service_updated",
    collection: "client_briefs",
    keys: { serviceId: 1, buyerUserId: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "uq_client_briefs_buyer_create_key",
    collection: "client_briefs",
    keys: { buyerUserId: 1, createIdempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "uq_client_briefs_workspace",
    collection: "client_briefs",
    keys: { externalWorkspaceId: 1 },
    unique: true,
    partialFilterExpression: partial({
      externalWorkspaceId: { $type: "string" },
    }),
  }),
  index({
    name: "uq_client_brief_submissions_revision",
    collection: "client_brief_submissions",
    keys: { briefId: 1, revision: 1 },
    unique: true,
  }),
  index({
    name: "uq_client_brief_submissions_source_version",
    collection: "client_brief_submissions",
    keys: { briefId: 1, sourceHeadVersion: 1 },
    unique: true,
  }),
  index({
    name: "ix_client_brief_submissions_publication_created",
    collection: "client_brief_submissions",
    keys: { publicationId: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "uq_provider_profiles_user",
    collection: "provider_profiles",
    keys: { userId: 1 },
    unique: true,
  }),
  index({
    name: "uq_provider_profiles_public_handle",
    collection: "provider_profiles",
    keys: { publicHandle: 1 },
    unique: true,
    partialFilterExpression: partial({
      publicHandle: { $type: "string" },
    }),
  }),
  index({
    name: "ix_provider_profiles_public_category",
    collection: "provider_profiles",
    keys: { state: 1, categoryCodes: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_provider_profiles_review_queue",
    collection: "provider_profiles",
    keys: { state: 1, reviewPriority: -1, submittedAt: 1, _id: 1 },
  }),
  index({
    name: "ix_provider_profiles_tier_internal",
    collection: "provider_profiles",
    keys: { verificationTier: 1, state: 1, updatedAt: -1 },
  }),
  index({
    name: "uq_provider_restrictions_owner",
    collection: "provider_restrictions",
    keys: { ownerUserId: 1 },
    unique: true,
  }),
  index({
    name: "uq_saved_active_target",
    collection: "saved_resources",
    keys: { ownerUserId: 1, resourceType: 1, resourceId: 1 },
    unique: true,
    partialFilterExpression: partial({ state: "active" }),
  }),
  index({
    name: "ix_saved_owner_created",
    collection: "saved_resources",
    keys: { ownerUserId: 1, state: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_saved_target",
    collection: "saved_resources",
    keys: { resourceType: 1, resourceId: 1, state: 1 },
  }),
  index({
    name: "ix_conversations_context_state",
    collection: "conversations",
    keys: { contextType: 1, contextId: 1, state: 1, updatedAt: -1 },
  }),
  index({
    name: "ix_conversations_updated",
    collection: "conversations",
    keys: { state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "uq_conversations_context_participants_epoch",
    collection: "conversations",
    keys: { contextType: 1, contextId: 1, participantSetHash: 1, epoch: 1 },
    unique: true,
    partialFilterExpression: partial({ contextId: { $type: "string" } }),
  }),
  index({
    name: "uq_conversation_participant",
    collection: "conversation_participants",
    keys: { conversationId: 1, userId: 1 },
    unique: true,
  }),
  index({
    name: "ix_participants_user_inbox",
    collection: "conversation_participants",
    keys: { userId: 1, status: 1, lastActivityAt: -1, conversationId: 1 },
  }),
  index({
    name: "ix_participants_conversation_status",
    collection: "conversation_participants",
    keys: { conversationId: 1, status: 1, userId: 1 },
  }),
  index({
    name: "uq_messages_conversation_sequence",
    collection: "messages",
    keys: { conversationId: 1, sequence: 1 },
    unique: true,
  }),
  index({
    name: "ix_messages_conversation_created",
    collection: "messages",
    keys: { conversationId: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "uq_messages_sender_command",
    collection: "messages",
    keys: { conversationId: 1, senderUserId: 1, idempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "ix_messages_sender_created",
    collection: "messages",
    keys: { senderUserId: 1, createdAt: -1 },
  }),
  index({
    name: "ix_messages_purge",
    collection: "messages",
    keys: { deletionState: 1, purgeAfter: 1 },
  }),
  index({
    name: "uq_workspaces_source_revision",
    collection: "external_workspaces",
    keys: { sourceType: 1, sourceId: 1, acceptedRevision: 1 },
    unique: true,
  }),
  index({
    name: "ix_workspaces_participant_state",
    collection: "external_workspaces",
    keys: { participantUserIds: 1, lifecycleState: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_workspaces_context_state",
    collection: "external_workspaces",
    keys: { workspaceType: 1, lifecycleState: 1, updatedAt: -1 },
  }),
  index({
    name: "ix_workspaces_restrictions",
    collection: "external_workspaces",
    keys: { restrictionStates: 1, updatedAt: -1 },
  }),
  index({
    name: "ix_offers_listing_state_created",
    collection: "offers",
    keys: { listingId: 1, state: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_offers_offeror_state",
    collection: "offers",
    keys: { offerorUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_offers_listing_owner_state",
    collection: "offers",
    keys: { listingOwnerUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "uq_offers_actor_command",
    collection: "offers",
    keys: { listingId: 1, offerorUserId: 1, idempotencyKeyDigest: 1 },
    unique: true,
    partialFilterExpression: { listingId: { $type: "string" } },
  }),
  index({
    name: "uq_managed_offer_series_revision",
    collection: "offers",
    keys: { commerceDomain: 1, seriesId: 1, revision: 1 },
    unique: true,
    partialFilterExpression: { commerceDomain: "services_managed" },
  }),
  index({
    name: "ix_managed_offer_conversation_history",
    collection: "offers",
    keys: {
      commerceDomain: 1,
      "binding.conversationId": 1,
      createdAt: -1,
      _id: -1,
    },
    partialFilterExpression: { commerceDomain: "services_managed" },
  }),
  index({
    name: "uq_managed_checkout_offer_revision",
    collection: "checkout_sessions",
    keys: { commerceDomain: 1, offerId: 1, revision: 1 },
    unique: true,
    partialFilterExpression: {
      commerceDomain: "services_managed",
      offerId: { $type: "string" },
    },
  }),
  index({
    name: "uq_managed_checkout_publication_intent",
    collection: "checkout_sessions",
    keys: { commerceDomain: 1, clientUserId: 1, intentId: 1 },
    unique: true,
    partialFilterExpression: {
      commerceDomain: "services_managed",
      sourceKind: "publication",
    },
  }),
  index({
    name: "ix_managed_checkout_client_created",
    collection: "checkout_sessions",
    keys: { commerceDomain: 1, clientUserId: 1, createdAt: -1, _id: -1 },
    partialFilterExpression: { commerceDomain: "services_managed" },
  }),
  index({
    name: "ttl_managed_offers_retention",
    collection: "offers",
    keys: { "retention.purgeAfter": 1 },
    expireAfterSeconds: 0,
    partialFilterExpression: partial({
      commerceDomain: "services_managed",
      "retention.legalHold": false,
    }),
  }),
  index({
    name: "ttl_managed_checkout_sessions_retention",
    collection: "checkout_sessions",
    keys: { "retention.purgeAfter": 1 },
    expireAfterSeconds: 0,
    partialFilterExpression: partial({
      commerceDomain: "services_managed",
      "retention.legalHold": false,
    }),
  }),
  index({
    name: "ttl_managed_audit_events_retention",
    collection: "audit_events",
    keys: { "retention.purgeAfter": 1 },
    expireAfterSeconds: 0,
    partialFilterExpression: partial({
      commerceDomain: "services_managed",
      "retention.legalHold": false,
    }),
  }),
  index({
    name: "ttl_managed_unsafe_command_idempotency_retention",
    collection: "unsafe_command_idempotency",
    keys: { "retention.purgeAfter": 1 },
    expireAfterSeconds: 0,
    partialFilterExpression: partial({
      commerceDomain: "services_managed",
      "retention.legalHold": false,
    }),
  }),
  index({
    name: "ix_bids_listing_state_amount",
    collection: "bids",
    keys: { listingId: 1, state: 1, amountMinor: -1, createdAt: 1, _id: 1 },
  }),
  index({
    name: "ix_bids_bidder_state",
    collection: "bids",
    keys: { bidderUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "uq_bids_actor_command",
    collection: "bids",
    keys: { listingId: 1, bidderUserId: 1, idempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "ix_bids_expiry",
    collection: "bids",
    keys: { state: 1, expiresAt: 1 },
  }),
  index({
    name: "ix_proposals_context_state",
    collection: "proposals",
    keys: { serviceId: 1, inquiryId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_proposals_provider_state",
    collection: "proposals",
    keys: { providerUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_proposals_client_state",
    collection: "proposals",
    keys: { clientUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "uq_proposals_actor_command",
    collection: "proposals",
    keys: {
      serviceId: 1,
      clientUserId: 1,
      providerUserId: 1,
      idempotencyKeyDigest: 1,
    },
    unique: true,
  }),
  index({
    name: "uq_schedules_workspace_version",
    collection: "payment_schedules",
    keys: { workspaceId: 1, scheduleVersion: 1 },
    unique: true,
  }),
  index({
    name: "ix_schedules_workspace_state",
    collection: "payment_schedules",
    keys: { workspaceId: 1, state: 1, updatedAt: -1 },
  }),
  index({
    name: "uq_schedules_author_command",
    collection: "payment_schedules",
    keys: { workspaceId: 1, authorUserId: 1, idempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "uq_ack_exact_statement",
    collection: "participant_acknowledgements",
    keys: {
      workspaceId: 1,
      epoch: 1,
      termsVersion: 1,
      participantUserId: 1,
      statementCode: 1,
    },
    unique: true,
  }),
  index({
    name: "ix_ack_workspace_version",
    collection: "participant_acknowledgements",
    keys: { workspaceId: 1, epoch: 1, termsVersion: 1, createdAt: 1 },
  }),
  index({
    name: "ix_ack_participant_created",
    collection: "participant_acknowledgements",
    keys: { participantUserId: 1, createdAt: -1 },
  }),
  index({
    name: "uq_ack_actor_command",
    collection: "participant_acknowledgements",
    keys: { workspaceId: 1, participantUserId: 1, idempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "ix_reference_parent_purpose_state",
    collection: "reference_documents",
    keys: {
      parentType: 1,
      parentId: 1,
      purposeCode: 1,
      state: 1,
      createdAt: -1,
      _id: 1,
    },
  }),
  index({
    name: "ix_reference_owner_created",
    collection: "reference_documents",
    keys: { ownerUserId: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "uq_reference_upload_purpose",
    collection: "reference_documents",
    keys: { uploadId: 1, purposeCode: 1 },
    unique: true,
  }),
  index({
    name: "ttl_reference_purge",
    collection: "reference_documents",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "ix_notifications_recipient_inbox",
    collection: "notifications",
    keys: { recipientUserId: 1, state: 1, createdAt: -1, _id: 1 },
    partialFilterExpression: partial({ recipientUserId: { $type: "string" } }),
  }),
  index({
    name: "uq_notifications_event_consumer",
    collection: "notifications",
    keys: { sourceEventId: 1, consumerCode: 1, recipientKey: 1, channel: 1 },
    unique: true,
  }),
  index({
    name: "ix_notifications_delivery",
    collection: "notifications",
    keys: {
      deliveryState: 1,
      nextAttemptAt: 1,
      claimExpiresAt: 1,
      createdAt: 1,
    },
  }),
  index({
    name: "ttl_notifications_purge",
    collection: "notifications",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_uploads_bucket_object",
    collection: "uploads",
    keys: { "sourceManifest.bucketCode": 1, "sourceManifest.objectKey": 1 },
    unique: true,
    partialFilterExpression: partial({
      "sourceManifest.bucketCode": { $type: "string" },
      "sourceManifest.objectKey": { $type: "string" },
    }),
  }),
  index({
    name: "ix_uploads_owner_state",
    collection: "uploads",
    keys: { ownerUserId: 1, state: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_uploads_scan_lease_reclaim",
    collection: "uploads",
    keys: { "currentScanAttempt.leaseExpiresAt": 1, _id: 1 },
    partialFilterExpression: partial({
      state: "SCANNING",
      deletionState: "active",
      "currentScanAttempt.status": "ACTIVE",
      "currentScanAttempt.leaseExpiresAt": { $type: "date" },
    }),
  }),
  index({
    name: "uq_uploads_actor_intent",
    collection: "uploads",
    keys: {
      ownerUserId: 1,
      purposeCode: 1,
      intentIdempotencyKeyDigest: 1,
    },
    unique: true,
  }),
  index({
    name: "ttl_uploads_purge_eligible",
    collection: "uploads",
    keys: { purgeEligibleAt: 1 },
    expireAfterSeconds: 0,
    partialFilterExpression: partial({
      state: "DELETED",
      deletionState: "deleted",
      deletedAt: { $type: "date" },
      deletionReceiptId: { $type: "string" },
      deletionReceiptDigest: { $type: "string" },
      purgeAfter: { $type: "date" },
      purgeEligibleAt: { $type: "date" },
      activeReferenceCount: 0,
      activeHoldCount: 0,
    }),
  }),
  index({
    name: "uq_upload_decisions_upload_order",
    collection: "upload_decisions",
    keys: { uploadId: 1, acceptedOrder: 1 },
    unique: true,
  }),
  index({
    name: "uq_upload_decisions_idempotency",
    collection: "upload_decisions",
    keys: { uploadId: 1, idempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "uq_upload_decisions_attempt",
    collection: "upload_decisions",
    keys: {
      uploadId: 1,
      decisionType: 1,
      scanAttemptId: 1,
      scanLeaseId: 1,
    },
    unique: true,
    partialFilterExpression: partial({
      decisionType: "MALWARE_SCAN",
      scanAttemptId: { $type: "string" },
      scanLeaseId: { $type: "string" },
    }),
  }),
  index({
    name: "uq_upload_decisions_provider_event",
    collection: "upload_decisions",
    keys: { providerCode: 1, providerEventDigest: 1 },
    unique: true,
    partialFilterExpression: partial({
      providerEventDigest: { $type: "string" },
    }),
  }),
  index({
    name: "uq_upload_deletion_receipts_operation",
    collection: "upload_deletion_receipts",
    keys: { uploadId: 1, deletionOperationId: 1 },
    unique: true,
  }),
  index({
    name: "ix_upload_deletion_receipts_upload_completed",
    collection: "upload_deletion_receipts",
    keys: { uploadId: 1, completedAt: -1 },
  }),
  index({
    name: "uq_upload_deletion_receipts_idempotency",
    collection: "upload_deletion_receipts",
    keys: { uploadId: 1, idempotencyKeyDigest: 1 },
    unique: true,
  }),
  index({
    name: "ix_upload_references_upload_state",
    collection: "upload_references",
    keys: { uploadId: 1, state: 1, _id: 1 },
  }),
  index({
    name: "uq_upload_references_attach_idempotency",
    collection: "upload_references",
    keys: { uploadId: 1, "attachCommand.idempotencyKeyDigest": 1 },
    unique: true,
  }),
  index({
    name: "uq_upload_references_detach_idempotency",
    collection: "upload_references",
    keys: { uploadId: 1, "detachCommand.idempotencyKeyDigest": 1 },
    unique: true,
    partialFilterExpression: partial({
      "detachCommand.idempotencyKeyDigest": { $type: "string" },
    }),
  }),
  index({
    name: "ix_upload_holds_upload_state",
    collection: "upload_holds",
    keys: { uploadId: 1, state: 1, _id: 1 },
  }),
  index({
    name: "uq_upload_holds_apply_idempotency",
    collection: "upload_holds",
    keys: { uploadId: 1, "applyCommand.idempotencyKeyDigest": 1 },
    unique: true,
  }),
  index({
    name: "uq_upload_holds_clear_idempotency",
    collection: "upload_holds",
    keys: { uploadId: 1, "clearCommand.idempotencyKeyDigest": 1 },
    unique: true,
    partialFilterExpression: partial({
      "clearCommand.idempotencyKeyDigest": { $type: "string" },
    }),
  }),
  index({
    name: "ix_reports_reporter_state",
    collection: "reports",
    keys: { reporterUserId: 1, state: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_reports_target_state",
    collection: "reports",
    keys: { targetType: 1, targetId: 1, state: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_reports_triage_queue",
    collection: "reports",
    keys: { state: 1, priority: -1, createdAt: 1, _id: 1 },
  }),
  index({
    name: "uq_reports_reporter_command",
    collection: "reports",
    keys: {
      reporterUserId: 1,
      targetType: 1,
      targetId: 1,
      idempotencyKeyDigest: 1,
    },
    unique: true,
  }),
  index({
    name: "ix_cases_queue",
    collection: "moderation_cases",
    keys: { state: 1, priority: -1, updatedAt: 1, _id: 1 },
  }),
  index({
    name: "ix_cases_assignee_state",
    collection: "moderation_cases",
    keys: { assigneeUserId: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_cases_target",
    collection: "moderation_cases",
    keys: { targetType: 1, targetId: 1, state: 1 },
  }),
  index({
    name: "ix_cases_review",
    collection: "moderation_cases",
    keys: { "legalHold.active": 1, reviewAt: 1 },
  }),
  index({
    name: "uq_cases_open_service_publication",
    collection: "moderation_cases",
    keys: { targetType: 1, targetId: 1, openTargetSlot: 1 },
    unique: true,
    partialFilterExpression: partial({
      targetType: "service_publication",
      openTargetSlot: "active",
    }),
  }),
  index({
    name: "ix_audit_request_time",
    collection: "audit_events",
    keys: { requestId: 1, createdAt: 1 },
  }),
  index({
    name: "ix_audit_correlation_time",
    collection: "audit_events",
    keys: { correlationId: 1, createdAt: 1 },
  }),
  index({
    name: "ix_audit_actor_time",
    collection: "audit_events",
    keys: { actorId: 1, createdAt: -1, _id: 1 },
  }),
  index({
    name: "ix_audit_target_time",
    collection: "audit_events",
    keys: { targetType: 1, targetId: 1, createdAt: -1 },
  }),
  index({
    name: "ix_audit_action_time",
    collection: "audit_events",
    keys: { actionCode: 1, createdAt: -1 },
  }),
  index({
    name: "uq_audit_source_event",
    collection: "audit_events",
    keys: { sourceSystem: 1, sourceEventDigest: 1 },
    unique: true,
    partialFilterExpression: partial({
      sourceEventDigest: { $type: "string" },
    }),
  }),
  index({
    name: "ttl_audit_purge",
    collection: "audit_events",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_rate_counter_bucket",
    collection: "rate_limit_state",
    keys: {
      entryType: 1,
      policyCode: 1,
      scopeDigest: 1,
      subjectDigest: 1,
      windowStart: 1,
    },
    unique: true,
    partialFilterExpression: partial({ entryType: "counter" }),
  }),
  index({
    name: "ix_rate_exhausted",
    collection: "rate_limit_state",
    keys: { policyCode: 1, state: 1, windowEnd: 1 },
    partialFilterExpression: partial({ entryType: "counter" }),
  }),
  index({
    name: "uq_rate_replay_key",
    collection: "rate_limit_state",
    keys: { namespace: 1, keyDigest: 1 },
    unique: true,
    partialFilterExpression: partial({ entryType: "replay" }),
  }),
  index({
    name: "ix_rate_replay_expiry",
    collection: "rate_limit_state",
    keys: { namespace: 1, state: 1, expiresAt: 1 },
    partialFilterExpression: partial({ entryType: "replay" }),
  }),
  index({
    name: "ttl_rate_purge",
    collection: "rate_limit_state",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_features_code",
    collection: "feature_definitions",
    keys: { code: 1 },
    unique: true,
  }),
  index({
    name: "ix_features_state_type",
    collection: "feature_definitions",
    keys: { state: 1, type: 1, code: 1 },
  }),
  index({
    name: "uq_flags_scope",
    collection: "feature_flags",
    keys: { featureCode: 1, environment: 1, scopeType: 1, scopeId: 1 },
    unique: true,
  }),
  index({
    name: "ix_flags_effective",
    collection: "feature_flags",
    keys: { environment: 1, state: 1, effectiveFrom: 1, effectiveUntil: 1 },
  }),
  index({
    name: "ix_flags_updated",
    collection: "feature_flags",
    keys: { environment: 1, updatedAt: -1 },
  }),
  index({
    name: "ix_security_user_time",
    collection: "account_security_events",
    keys: { userId: 1, createdAt: -1, _id: 1 },
    partialFilterExpression: partial({ userId: { $type: "string" } }),
  }),
  index({
    name: "ix_security_type_time",
    collection: "account_security_events",
    keys: { eventType: 1, createdAt: -1 },
  }),
  index({
    name: "ix_security_request",
    collection: "account_security_events",
    keys: { requestId: 1, createdAt: 1 },
  }),
  index({
    name: "ix_security_provider_correlation",
    collection: "account_security_events",
    keys: { providerCode: 1, providerCorrelationDigest: 1 },
    partialFilterExpression: partial({
      providerCorrelationDigest: { $type: "string" },
    }),
  }),
  index({
    name: "ix_security_session_family",
    collection: "account_security_events",
    keys: { sessionFamilyId: 1, createdAt: -1 },
    partialFilterExpression: partial({ sessionFamilyId: { $type: "string" } }),
  }),
  index({
    name: "uq_security_source_event",
    collection: "account_security_events",
    keys: { sourceSystem: 1, sourceEventDigest: 1 },
    unique: true,
    partialFilterExpression: partial({
      sourceEventDigest: { $type: "string" },
    }),
  }),
  index({
    name: "ttl_security_purge",
    collection: "account_security_events",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_plan_definitions_code",
    collection: "plan_definitions",
    keys: { code: 1 },
    unique: true,
    reservedInactive: true,
  }),
  index({
    name: "ix_plan_definitions_state",
    collection: "plan_definitions",
    keys: { state: 1, updatedAt: -1 },
    reservedInactive: true,
  }),
  index({
    name: "uq_plan_versions_number",
    collection: "plan_versions",
    keys: { planId: 1, versionNumber: 1 },
    unique: true,
    reservedInactive: true,
  }),
  index({
    name: "ix_plan_versions_plan_created",
    collection: "plan_versions",
    keys: { planId: 1, createdAt: -1 },
    reservedInactive: true,
  }),
  index({
    name: "ix_plan_versions_state",
    collection: "plan_versions",
    keys: { state: 1, createdAt: -1 },
    reservedInactive: true,
  }),
  index({
    name: "ix_subscriptions_subject_status",
    collection: "subscriptions",
    keys: { subjectType: 1, subjectId: 1, status: 1, updatedAt: -1 },
    reservedInactive: true,
  }),
  index({
    name: "uq_subscriptions_provider_id",
    collection: "subscriptions",
    keys: { billingProvider: 1, providerSubscriptionIdDigest: 1 },
    unique: true,
    partialFilterExpression: partial({
      providerSubscriptionIdDigest: { $type: "string" },
    }),
    reservedInactive: true,
  }),
  index({
    name: "ix_subscriptions_renewal",
    collection: "subscriptions",
    keys: { status: 1, renewalAt: 1 },
    reservedInactive: true,
  }),
  index({
    name: "ix_entitlements_subject_feature",
    collection: "entitlement_grants",
    keys: {
      subjectType: 1,
      subjectId: 1,
      featureCode: 1,
      status: 1,
      effectiveFrom: 1,
      effectiveUntil: 1,
    },
    reservedInactive: true,
  }),
  index({
    name: "uq_entitlements_source",
    collection: "entitlement_grants",
    keys: {
      subjectType: 1,
      subjectId: 1,
      featureCode: 1,
      sourceType: 1,
      sourceId: 1,
    },
    unique: true,
    reservedInactive: true,
  }),
  index({
    name: "uq_usage_period",
    collection: "usage_counters",
    keys: {
      subjectType: 1,
      subjectId: 1,
      featureCode: 1,
      scopeType: 1,
      scopeId: 1,
      periodStart: 1,
      periodEnd: 1,
    },
    unique: true,
    reservedInactive: true,
  }),
  index({
    name: "ix_usage_period_end",
    collection: "usage_counters",
    keys: { periodEnd: 1 },
    reservedInactive: true,
  }),
  index({
    name: "uq_billing_provider_event",
    collection: "billing_events",
    keys: { billingProvider: 1, providerEventIdDigest: 1 },
    unique: true,
    reservedInactive: true,
  }),
  index({
    name: "ix_billing_status_created",
    collection: "billing_events",
    keys: { status: 1, createdAt: 1 },
    reservedInactive: true,
  }),
  index({
    name: "ix_billing_subscription_created",
    collection: "billing_events",
    keys: { subscriptionId: 1, createdAt: -1 },
    reservedInactive: true,
  }),
  index({
    name: "uq_addresses_owner_purpose_default",
    collection: "addresses",
    keys: { ownerUserId: 1, purpose: 1, isDefault: 1 },
    unique: true,
    partialFilterExpression: partial({
      state: "active",
      isDefault: true,
    }),
  }),
  index({
    name: "ix_addresses_owner_purpose_state",
    collection: "addresses",
    keys: { ownerUserId: 1, purpose: 1, state: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_addresses_owner_state",
    collection: "addresses",
    keys: { ownerUserId: 1, state: 1, updatedAt: -1 },
  }),
  index({
    name: "ix_addresses_v2_owner_purpose_state_default",
    collection: "addresses",
    keys: {
      ownerUserId: 1,
      purpose: 1,
      state: 1,
      isDefault: -1,
      updatedAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({ schemaVersion: 2 }),
  }),
  index({
    name: "ix_addresses_v2_owner_purpose_state_created",
    collection: "addresses",
    keys: {
      ownerUserId: 1,
      purpose: 1,
      state: 1,
      createdAt: -1,
      _id: 1,
    },
    partialFilterExpression: partial({ schemaVersion: 2 }),
  }),
  index({
    name: "ix_addresses_v2_reconfirm_required",
    collection: "addresses",
    keys: { schemaVersion: 1, state: 1, reconfirmRequiredAt: 1, _id: 1 },
  }),
  index({
    name: "ix_addresses_v2_precise_pii_purge",
    collection: "addresses",
    keys: { schemaVersion: 1, precisePiiPurgeAfter: 1, _id: 1 },
  }),
  index({
    name: "ix_addresses_v2_tombstone_purge",
    collection: "addresses",
    keys: { schemaVersion: 1, tombstonePurgeAfter: 1, _id: 1 },
  }),
  index({
    name: "uq_address_provider_bindings_current_revision",
    collection: "address_provider_bindings",
    keys: {
      ownerUserId: 1,
      provider: 1,
      bindingKind: 1,
      addressId: 1,
      addressVersion: 1,
      locationRevision: 1,
    },
    unique: true,
    partialFilterExpression: partial({
      schemaVersion: 2,
      provider: "OTO",
      bindingKind: "SHORT_ADDRESS_RESOLUTION",
      status: "RESOLVED",
    }),
  }),
  index({
    name: "ix_address_provider_bindings_owner_address",
    collection: "address_provider_bindings",
    keys: { ownerUserId: 1, addressId: 1, status: 1, updatedAt: -1, _id: 1 },
  }),
  index({
    name: "ix_address_provider_bindings_status_policy_expiry",
    collection: "address_provider_bindings",
    keys: { status: 1, policyValidUntil: 1, _id: 1 },
  }),
  index({
    name: "ix_address_provider_bindings_precise_pii_purge",
    collection: "address_provider_bindings",
    keys: { status: 1, precisePiiPurgeAfter: 1, _id: 1 },
  }),
  index({
    name: "uq_seller_settlement_beneficiaries_owner_active",
    collection: "seller_settlement_beneficiaries",
    keys: { ownerUserId: 1 },
    unique: true,
    partialFilterExpression: partial({
      status: {
        $in: ["PENDING_VERIFICATION", "VERIFIED", "REJECTED", "SUSPENDED"],
      },
    }),
  }),
  index({
    name: "ix_seller_settlement_beneficiaries_fingerprint",
    collection: "seller_settlement_beneficiaries",
    keys: { ibanFingerprint: 1, status: 1 },
  }),
  index({
    name: "ix_seller_settlement_beneficiaries_owner_status",
    collection: "seller_settlement_beneficiaries",
    keys: { ownerUserId: 1, status: 1, updatedAt: -1 },
  }),
  index({
    name: "uq_notification_preferences_owner",
    collection: "notification_preferences",
    keys: { ownerUserId: 1 },
    unique: true,
  }),
  index({
    name: "uq_auth_callback_idempotency_principal",
    collection: "auth_callback_idempotency",
    keys: { principalDigest: 1 },
    unique: true,
  }),
  index({
    name: "uq_unsafe_command_idempotency_scope",
    collection: "unsafe_command_idempotency",
    keys: { actorUserId: 1, operation: 1, keyFingerprint: 1 },
    unique: true,
  }),
  index({
    name: "uq_phone_challenges_id",
    collection: "phone_verification_challenges",
    keys: { challengeId: 1 },
    unique: true,
  }),
  index({
    name: "uq_phone_challenges_owner_active",
    collection: "phone_verification_challenges",
    keys: { ownerUserId: 1, purpose: 1 },
    unique: true,
    partialFilterExpression: partial({
      status: {
        $in: [
          "DISPATCHING",
          "PENDING",
          "VERIFYING",
          "DELIVERY_UNCERTAIN",
          "VERIFICATION_UNCERTAIN",
        ],
      },
    }),
  }),
  index({
    name: "uq_phone_challenges_digest_active",
    collection: "phone_verification_challenges",
    keys: { canonicalPhoneDigest: 1, purpose: 1 },
    unique: true,
    partialFilterExpression: partial({
      status: {
        $in: [
          "DISPATCHING",
          "PENDING",
          "VERIFYING",
          "DELIVERY_UNCERTAIN",
          "VERIFICATION_UNCERTAIN",
        ],
      },
    }),
  }),
  index({
    name: "ix_phone_challenges_owner_status",
    collection: "phone_verification_challenges",
    keys: { ownerUserId: 1, purpose: 1, status: 1, createdAt: -1 },
  }),
  index({
    name: "ix_phone_challenges_digest_status",
    collection: "phone_verification_challenges",
    keys: { canonicalPhoneDigest: 1, purpose: 1, status: 1, createdAt: -1 },
  }),
  index({
    name: "ttl_phone_challenges_purge",
    collection: "phone_verification_challenges",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_phone_evidence_id",
    collection: "phone_verification_evidence",
    keys: { evidenceId: 1 },
    unique: true,
  }),
  index({
    name: "uq_phone_evidence_challenge",
    collection: "phone_verification_evidence",
    keys: { challengeId: 1 },
    unique: true,
  }),
  index({
    name: "uq_phone_evidence_owner_current",
    collection: "phone_verification_evidence",
    keys: { ownerUserId: 1, purpose: 1 },
    unique: true,
    partialFilterExpression: partial({ status: "CURRENT" }),
  }),
  index({
    name: "ix_phone_evidence_digest_status",
    collection: "phone_verification_evidence",
    keys: { canonicalPhoneDigest: 1, purpose: 1, status: 1, verifiedAt: -1 },
  }),
  index({
    name: "ttl_phone_evidence_purge",
    collection: "phone_verification_evidence",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "uq_provider_agreement_versions_key_version",
    collection: "provider_agreement_versions",
    keys: { agreementKey: 1, version: 1 },
    unique: true,
  }),
  index({
    name: "ix_provider_agreement_versions_current",
    collection: "provider_agreement_versions",
    keys: {
      agreementKey: 1,
      publicationState: 1,
      effectiveAt: -1,
      version: -1,
      _id: -1,
    },
  }),
  index({
    name: "uq_provider_agreement_acceptances_id",
    collection: "provider_agreement_acceptances",
    keys: { acceptanceId: 1 },
    unique: true,
  }),
  index({
    name: "uq_provider_agreement_acceptances_owner_candidate_version",
    collection: "provider_agreement_acceptances",
    keys: {
      ownerUserId: 1,
      providerCandidateId: 1,
      agreementKey: 1,
      agreementVersion: 1,
    },
    unique: true,
  }),
  index({
    name: "ix_provider_agreement_acceptances_current_lookup",
    collection: "provider_agreement_acceptances",
    keys: {
      ownerUserId: 1,
      providerCandidateId: 1,
      agreementKey: 1,
      agreementVersion: 1,
      agreementContentHash: 1,
    },
  }),
  index({
    name: "ix_unsafe_command_idempotency_resource",
    collection: "unsafe_command_idempotency",
    keys: { actorUserId: 1, operation: 1, resourceId: 1 },
  }),
  index({
    name: "ix_unsafe_command_idempotency_reconcile",
    collection: "unsafe_command_idempotency",
    keys: { state: 1, reconcileAfter: 1, _id: 1 },
    partialFilterExpression: partial({
      state: "UNCERTAIN_RECONCILIATION_REQUIRED",
    }),
  }),
  index({
    name: "ttl_unsafe_command_idempotency_purge",
    collection: "unsafe_command_idempotency",
    keys: { purgeAfter: 1 },
    expireAfterSeconds: 0,
  }),
  index({
    name: "ix_auth_callback_idempotency_expires",
    collection: "auth_callback_idempotency",
    keys: { expiresAt: 1 },
    expireAfterSeconds: 0,
  }),
])

/** P3.1 declarations only. A later authorized P3.4 tool may select them. */
export const P3_1_RESERVED_UPLOAD_INDEX_MANIFEST: readonly IndexDefinition[] =
  Object.freeze([
    index({
      name: "ix_uploads_scan_dispatch",
      collection: "uploads",
      keys: { state: 1, nextAttemptAt: 1, createdAt: 1, _id: 1 },
      partialFilterExpression: partial({
        state: "SCAN_PENDING",
        deletionState: "active",
      }),
      reservedInactive: true,
    }),
    index({
      name: "ix_uploads_intent_expiry",
      collection: "uploads",
      keys: { intentExpiresAt: 1, _id: 1 },
      partialFilterExpression: partial({
        state: "INTENT_CREATED",
        deletionState: "active",
      }),
      reservedInactive: true,
    }),
    index({
      name: "ix_upload_references_subject_lookup",
      collection: "upload_references",
      keys: {
        subjectType: 1,
        subjectId: 1,
        referenceType: 1,
        state: 1,
        _id: 1,
      },
      reservedInactive: true,
    }),
    index({
      name: "uq_upload_references_active_parent_binding",
      collection: "upload_references",
      keys: {
        uploadId: 1,
        referenceType: 1,
        subjectType: 1,
        subjectId: 1,
      },
      unique: true,
      partialFilterExpression: partial({
        state: "ACTIVE",
        referenceType: "PARENT_BINDING",
        subjectType: "service_gig",
      }),
      reservedInactive: true,
    }),
  ])

/** P3.2A declarations only. A later authorized P3.4 tool may select them. */
export const P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST: readonly IndexDefinition[] =
  Object.freeze([
    index({
      name: "uq_upload_governance_work_identity",
      collection: "upload_governance_work",
      keys: {
        uploadId: 1,
        sourceManifestDigest: 1,
        stage: 1,
        policyId: 1,
        policyVersion: 1,
      },
      unique: true,
      reservedInactive: true,
    }),
    index({
      name: "ix_upload_governance_work_dispatch",
      collection: "upload_governance_work",
      keys: { stage: 1, status: 1, nextAttemptAt: 1, createdAt: 1, _id: 1 },
      partialFilterExpression: partial({
        status: { $in: ["PENDING", "RETRY_WAIT"] },
        nextAttemptAt: { $type: "date" },
      }),
      reservedInactive: true,
    }),
    index({
      name: "ix_upload_governance_work_lease_reclaim",
      collection: "upload_governance_work",
      keys: { "activeLease.expiresAt": 1, _id: 1 },
      partialFilterExpression: partial({
        status: "LEASED",
        "activeLease.expiresAt": { $type: "date" },
      }),
      reservedInactive: true,
    }),
    index({
      name: "uq_upload_governance_work_active",
      collection: "upload_governance_work",
      keys: { uploadId: 1, sourceManifestDigest: 1 },
      unique: true,
      partialFilterExpression: partial({
        status: { $in: ["PENDING", "LEASED", "RETRY_WAIT", "BLOCKED"] },
      }),
      reservedInactive: true,
    }),
  ])

/** P4.1 declaration only. Physical application requires separate authority. */
export const P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST: readonly IndexDefinition[] =
  Object.freeze([
    index({
      name: "uq_upload_references_active_public_binding",
      collection: "upload_references",
      keys: {
        uploadId: 1,
        referenceType: 1,
        subjectType: 1,
        subjectId: 1,
      },
      unique: true,
      partialFilterExpression: partial({
        state: "ACTIVE",
        referenceType: "PUBLIC_BINDING",
        subjectType: "service_publication",
      }),
      reservedInactive: true,
    }),
  ])

export const INDEX_MANIFEST_VERSION =
  "p3a1.3-upload-transactional-authority-v2" as const

export const ACTIVE_INDEX_MANIFEST = INDEX_MANIFEST.filter(
  (item) => !item.reservedInactive
)

export const RESERVED_INDEX_MANIFEST = INDEX_MANIFEST.filter(
  (item) => item.reservedInactive
)
  .concat(P3_1_RESERVED_UPLOAD_INDEX_MANIFEST)
  .concat(P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST)
  .concat(P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST)

export function getIndexesForCollection(
  collection: CollectionName
): readonly IndexDefinition[] {
  return INDEX_MANIFEST.filter((item) => item.collection === collection)
}

function readUploadIndexPath(
  document: Readonly<Record<string, unknown>>,
  path: string
): unknown {
  let current: unknown = document
  for (const segment of path.split(".")) {
    if (
      current === null ||
      typeof current !== "object" ||
      Array.isArray(current) ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return undefined
    }
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

function uploadIndexPredicateValueMatches(
  actual: unknown,
  expected: unknown
): boolean {
  if (
    expected !== null &&
    typeof expected === "object" &&
    !Array.isArray(expected)
  ) {
    const operation = expected as Record<string, unknown>
    if (Object.keys(operation).length !== 1) return false
    if ("$type" in operation) {
      return operation.$type === "string"
        ? typeof actual === "string"
        : operation.$type === "date"
          ? actual instanceof Date && Number.isFinite(actual.getTime())
          : false
    }
    if ("$in" in operation && Array.isArray(operation.$in)) {
      return operation.$in.includes(actual)
    }
    return false
  }
  return Object.is(actual, expected)
}

/**
 * Deterministic upload-only manifest evaluator for contract tests. This is not
 * evidence that an index was applied to MongoDB.
 */
export function evaluateUploadIndexPartialPredicate(
  definition: IndexDefinition,
  document: Readonly<Record<string, unknown>>
): boolean {
  if (!definition.collection.startsWith("upload")) {
    throw new TypeError("Only upload index predicates are supported")
  }
  const predicate = definition.partialFilterExpression
  return (
    predicate === undefined ||
    Object.entries(predicate).every(([path, expected]) =>
      uploadIndexPredicateValueMatches(
        readUploadIndexPath(document, path),
        expected
      )
    )
  )
}

export function getUploadIndexKeyTuple(
  definition: IndexDefinition,
  document: Readonly<Record<string, unknown>>
): readonly unknown[] {
  if (!definition.collection.startsWith("upload")) {
    throw new TypeError("Only upload index keys are supported")
  }
  return Object.freeze(
    Object.keys(definition.keys).map((path) =>
      readUploadIndexPath(document, path)
    )
  )
}
