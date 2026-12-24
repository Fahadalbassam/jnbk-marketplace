import { SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION } from "@/lib/account/settlement-beneficiary/readiness"
import { validateAndNormalizeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  createResolvedServiceGigSchemaSnapshot,
  createServiceGigImmutableSnapshot,
  createServiceGigImmutableSnapshotV2,
  type ServiceGigSnapshotPolicyAuthorityV2,
} from "@/lib/domain/services/gigs/snapshot"
import type {
  ResolvedServiceGigSchemaPresentation,
  ServiceGigImmutableSnapshot,
  ServiceGigSnapshotInputV2,
  SettlementBeneficiaryPublicationAuthoritySnapshot,
} from "@/lib/domain/services/gigs/types"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  ClientBriefRecord,
  ClientBriefSchemaSnapshot,
} from "@/lib/db/repositories/client-brief-document"
import {
  calculateClientBriefSubmissionHash,
  type ClientBriefSubmissionRecord,
} from "@/lib/db/repositories/client-brief-submission-document"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import {
  createPendingServicePublicationDisposition,
  type ServicePublicationRecord,
  type ServicePublicationRecordV2,
} from "@/lib/db/repositories/service-publication-document"
import type { ServiceRetentionEnvelope } from "@/lib/db/repositories/service-persistence"
import {
  createTestContactPolicy,
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

export const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
export const PUBLICATION_ID = "22222222-2222-4222-8222-222222222222"
export const PROVIDER_ID = "33333333-3333-4333-8333-333333333333"
export const OWNER_ID = parseInternalUserId(
  "44444444-4444-4444-8444-444444444444"
)
export const BUYER_ID = parseInternalUserId(
  "55555555-5555-4555-8555-555555555555"
)
export const BRIEF_ID = "66666666-6666-4666-8666-666666666666"
export const SUBMISSION_ID = "77777777-7777-4777-8777-777777777777"
export const WORKSPACE_ID = "88888888-8888-4888-8888-888888888888"
export const FIXED_TIME = new Date("2026-08-03T08:00:00.000Z")

export function createTestBeneficiaryPublicationAuthority(
  overrides: Partial<SettlementBeneficiaryPublicationAuthoritySnapshot> = {}
): SettlementBeneficiaryPublicationAuthoritySnapshot {
  return {
    beneficiaryId: "00000000-0000-4000-8000-000000000101",
    beneficiaryVersion: 1,
    evaluatorVersion:
      SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION,
    decidedAt: "2026-08-02T09:00:00.000Z",
    ...overrides,
  }
}

export const TEST_RETENTION: ServiceRetentionEnvelope = Object.freeze({
  deletionState: "active",
  deletedAt: null,
  retentionClass: "test-ephemeral",
  retentionPolicyVersion: "retention-test-v1",
  legalHold: Object.freeze({
    active: false,
    holdId: null,
    authorityCode: null,
    reviewAt: null,
    version: 1,
  }),
  purgeAfter: null,
})

function presentationLabel(key: string) {
  return { key, labels: { en: `Label for ${key}`, ar: `Label ${key}` } }
}

function createPresentation(): ResolvedServiceGigSchemaPresentation {
  const context = createTestValidationContext()
  return {
    categoryBreadcrumb: [
      presentationLabel("programming-tech"),
      presentationLabel(context.category.key),
    ],
    skills: context.skills.map((skill) => presentationLabel(skill.id)),
    metadataFields: context.metadataDefinitions.map((field) =>
      presentationLabel(field.key)
    ),
    metadataOptions: context.metadataDefinitions
      .filter((field) => field.options.length > 0)
      .map((field) => ({
        fieldKey: field.key,
        options: field.options.map(presentationLabel),
      })),
    serviceTypeGroup: presentationLabel("dev-scope"),
    serviceTypeValues: context.serviceType.allowedValues.map(presentationLabel),
    packageFeatures: context.packageFeatures.map((field) =>
      presentationLabel(field.key)
    ),
    extras: context.allowedExtras.map((extra) => presentationLabel(extra.key)),
    buyerRequirements: context.buyerRequirements.map((requirement) =>
      presentationLabel(requirement.key)
    ),
  }
}

export function createPersistenceSnapshot(
  overrides: Readonly<{
    serviceId?: string
    publicationId?: string
    providerProfileId?: string
    revision?: number
    sourceDraftVersion?: number
    createdAt?: Date
  }> = {}
): ServiceGigImmutableSnapshot {
  const context = createTestValidationContext()
  const pricingPolicy = createTestPricingPolicy()
  const normalized = validateAndNormalizeServiceGigContent(
    createValidDraftContent(),
    context,
    {
      pricingPolicy,
      contactPolicy: createTestContactPolicy(),
    }
  )
  if (!normalized.ok) throw new Error("Persistence snapshot fixture is invalid")

  const input = {
    serviceId: overrides.serviceId ?? SERVICE_ID,
    publicationId: overrides.publicationId ?? PUBLICATION_ID,
    revision: overrides.revision ?? 1,
    sourceDraftVersion: overrides.sourceDraftVersion ?? 1,
    releaseRefs: {
      taxonomy: context.taxonomyRelease,
      gigSchema: context.gigSchemaRelease,
      briefSchema: context.briefSchemaRelease,
    },
    resolvedSchemaSnapshot: createResolvedServiceGigSchemaSnapshot(
      context,
      normalized.value.content.selectedSkillIds,
      createPresentation()
    ),
    content: normalized.value.content,
    normalizedMoney: normalized.value.normalizedMoney,
    mediaBindings: [],
    providerPublicSnapshot: {
      providerProfileId: overrides.providerProfileId ?? PROVIDER_ID,
      publicHandle: "studio-one",
      displayLabel: "Studio One",
      approvedAvatarDerivativeId: null,
      approvedAvatarSha256: null,
    },
    providerCapabilitySnapshot: {
      providerProfileId: overrides.providerProfileId ?? PROVIDER_ID,
      providerProfileVersion: 3,
      capabilityCodes: ["services.provider", "service.publish"] as const,
      capabilityDecision: "allowed" as const,
      capabilityPolicyVersion: "capability-test-v1",
      decidedAt: (overrides.createdAt ?? FIXED_TIME).toISOString(),
    },
    beneficiaryPublicationAuthority: createTestBeneficiaryPublicationAuthority({
      decidedAt: (overrides.createdAt ?? FIXED_TIME).toISOString(),
    }),
    createdAt: (overrides.createdAt ?? FIXED_TIME).toISOString(),
  }

  return createServiceGigImmutableSnapshot(input, {
    environment: "test",
    pricingPolicy,
    pricingScope: {
      categoryKey: context.category.key,
      providerProfileId: overrides.providerProfileId ?? PROVIDER_ID,
    },
  })
}

export function createServiceGigHeadRecord(
  overrides: Partial<ServiceGigHeadRecord> = {}
): ServiceGigHeadRecord {
  const context = createTestValidationContext()
  const hasActivePublication = overrides.activePublicationId != null
  const hasPendingPublication = overrides.pendingPublicationId != null
  return {
    serviceId: SERVICE_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    createIdempotencyKeyDigest: "a".repeat(64),
    content: createValidDraftContent(),
    releaseRefs: {
      taxonomy: context.taxonomyRelease,
      gigSchema: context.gigSchemaRelease,
      briefSchema: context.briefSchemaRelease,
    },
    draftState: hasPendingPublication ? "SUBMITTED" : "DRAFT",
    readinessState: "INCOMPLETE",
    moderationState: hasPendingPublication ? "PENDING" : "NOT_SUBMITTED",
    visibilityState: hasActivePublication ? "ACTIVE" : "UNPUBLISHED",
    adminSuppressionState: "NONE",
    readiness: null,
    activePublicationId: null,
    pendingPublicationId: null,
    pendingModerationCaseId: null,
    lastPublicationRevision:
      hasActivePublication || hasPendingPublication ? 1 : 0,
    moderationSubmittedAt: null,
    activeCategoryKey: null,
    activeSkillIds: [],
    activeCurrencyCode: null,
    activeStartingPriceMinor: null,
    activePublishedAt: null,
    retention: TEST_RETENTION,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
    ...overrides,
  }
}

export function createServicePublicationRecord(
  overrides: Partial<ServicePublicationRecord> = {}
): ServicePublicationRecord {
  const publicationId = overrides.publicationId ?? PUBLICATION_ID
  const serviceId = overrides.serviceId ?? SERVICE_ID
  const providerProfileId = overrides.providerProfileId ?? PROVIDER_ID
  const revision = overrides.revision ?? 1
  const sourceDraftVersion = overrides.sourceDraftVersion ?? 1
  const createdAt = overrides.createdAt ?? FIXED_TIME
  return {
    publicationId,
    serviceId,
    ownerUserId: OWNER_ID,
    providerProfileId,
    revision,
    sourceDraftVersion,
    createdAt,
    snapshot: createPersistenceSnapshot({
      publicationId,
      serviceId,
      providerProfileId,
      revision,
      sourceDraftVersion,
      createdAt,
    }),
    disposition: createPendingServicePublicationDisposition(createdAt),
    retention: TEST_RETENTION,
    ...overrides,
  }
}

export function createServicePublicationRecordV2(): ServicePublicationRecordV2 {
  const historical = createServicePublicationRecord()
  const historicalSnapshot = historical.snapshot.snapshot
  const context = createTestValidationContext()
  const pricingPolicy = createTestPricingPolicy()
  const artifact = (id: string, digest: string) => ({
    id,
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: digest.repeat(64),
  })
  const input: ServiceGigSnapshotInputV2 = {
    serviceId: historical.serviceId,
    publicationId: historical.publicationId,
    ownerUserId: historical.ownerUserId,
    providerProfileId: historical.providerProfileId,
    revision: historical.revision,
    sourceDraftVersion: historical.sourceDraftVersion,
    releaseAuthority: {
      bundle: artifact("service-release-bundle-test-v1", "1"),
      taxonomy: artifact(context.taxonomyRelease.id, "a"),
      gigSchema: artifact(context.gigSchemaRelease.id, "a"),
      briefSchema: artifact(context.briefSchemaRelease!.id, "a"),
      availability: artifact("service-availability-test-v1", "2"),
    },
    resolvedSchemaSnapshot: historicalSnapshot.resolvedSchemaSnapshot,
    content: historicalSnapshot.content,
    normalizedMoney: historicalSnapshot.normalizedMoney,
    startingPrice: historicalSnapshot.normalizedMoney[0]!,
    policyAuthority: {
      pricingPolicyVersion: pricingPolicy.version,
      contactPolicyVersion: context.contactPolicyVersion!,
      publicationPolicyVersion: "service-publication-automatic-v1",
      retentionPolicyVersion: "service-publication-retention-test-v1",
    },
    providerPublicSnapshot: historicalSnapshot.providerPublicSnapshot,
    providerCapabilitySnapshot: {
      ...historicalSnapshot.providerCapabilitySnapshot,
      capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    },
    phoneAuthority: {
      evidenceId: "51000000-0000-4000-8000-000000000001",
      evidenceVersion: 1,
      verifiedAt: "2026-08-03T07:57:00.000Z",
      decidedAt: "2026-08-03T07:59:00.000Z",
    },
    agreementAuthority: {
      acceptanceId: "52000000-0000-4000-8000-000000000001",
      acceptanceSchemaVersion: 1,
      agreementKey: "PROVIDER_AGREEMENT",
      agreementVersion: "provider-agreement-test-v1",
      agreementContentHash: "3".repeat(64),
      acceptedAt: "2026-08-03T07:58:00.000Z",
      decidedAt: "2026-08-03T07:59:00.000Z",
    },
    beneficiaryPublicationAuthority: createTestBeneficiaryPublicationAuthority({
      decidedAt: "2026-08-03T07:59:00.000Z",
    }),
    providerTierAuthority: {
      tier: "standard",
      policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
      decidedAt: "2026-08-03T07:59:00.000Z",
    },
    validationAuthority: {
      evaluatorVersion: "service-publication-validation-test-v1",
      authorityDigest: `sha256:${"4".repeat(64)}`,
      validatedAt: "2026-08-03T07:59:00.000Z",
    },
    orderedMedia: [],
    createdAt: historical.createdAt.toISOString(),
  }
  const authority: ServiceGigSnapshotPolicyAuthorityV2 = {
    environment: "test",
    pricingPolicy,
    pricingScope: {
      categoryKey: input.resolvedSchemaSnapshot.category.key,
      providerProfileId: input.providerProfileId,
    },
    releaseAuthority: input.releaseAuthority,
    policyAuthority: input.policyAuthority,
  }
  return {
    ...historical,
    snapshot: createServiceGigImmutableSnapshotV2(input, authority),
    disposition: {
      dispositionState: "ACTIVE",
      dispositionVersion: 1,
      submittedAt: FIXED_TIME,
      activatedAt: FIXED_TIME,
      lastActivatedAt: FIXED_TIME,
      rejectedAt: null,
      withdrawnAt: null,
      supersededAt: null,
      dispositionReasonCode: null,
    },
    retention: {
      ...TEST_RETENTION,
      retentionClass: "service-publication",
      retentionPolicyVersion: input.policyAuthority.retentionPolicyVersion,
    },
  }
}

export const BRIEF_SCHEMA_SNAPSHOT: ClientBriefSchemaSnapshot = Object.freeze({
  categoryKey: "programming-tech.website-development",
  fields: Object.freeze([
    Object.freeze({
      definitionKey: "project-goals",
      inputType: "text",
      required: true,
      displayOrder: 0,
      constraints: Object.freeze({
        optionKeys: Object.freeze([]),
        minLength: 1,
        maxLength: 2_000,
        minimumInteger: null,
        maximumInteger: null,
        minSelections: null,
        maxSelections: null,
        uploadPurpose: null,
      }),
    }),
  ]),
})

export function createClientBriefRecord(
  overrides: Partial<ClientBriefRecord> = {}
): ClientBriefRecord {
  const context = createTestValidationContext()
  return {
    briefId: BRIEF_ID,
    buyerUserId: BUYER_ID,
    serviceId: SERVICE_ID,
    publicationId: PUBLICATION_ID,
    publicationRevision: 1,
    publicationSnapshotHash:
      createPersistenceSnapshot().publicationSnapshotHash,
    categoryKey: BRIEF_SCHEMA_SNAPSHOT.categoryKey,
    taxonomyRelease: context.taxonomyRelease,
    briefSchemaRelease: context.briefSchemaRelease!,
    briefSchemaSnapshot: BRIEF_SCHEMA_SNAPSHOT,
    briefSchemaSnapshotHash: hashCanonicalJson(BRIEF_SCHEMA_SNAPSHOT),
    answers: [
      {
        definitionKey: "project-goals",
        value: { kind: "text", value: "Launch a new service site" },
      },
    ],
    state: "DRAFT",
    latestSubmissionId: null,
    latestSubmissionRevision: 0,
    externalWorkspaceId: null,
    createIdempotencyKeyDigest: "b".repeat(64),
    retention: TEST_RETENTION,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
    ...overrides,
  }
}

export function createClientBriefSubmissionRecord(
  overrides: Partial<ClientBriefSubmissionRecord> = {}
): ClientBriefSubmissionRecord {
  const brief = createClientBriefRecord()
  const base = {
    submissionId: SUBMISSION_ID,
    briefId: brief.briefId,
    revision: 1,
    sourceHeadVersion: brief.version,
    buyerUserId: brief.buyerUserId,
    serviceId: brief.serviceId,
    publicationId: brief.publicationId,
    publicationRevision: brief.publicationRevision,
    publicationSnapshotHash: brief.publicationSnapshotHash,
    externalWorkspaceId: null,
    taxonomyRelease: brief.taxonomyRelease,
    briefSchemaRelease: brief.briefSchemaRelease,
    briefSchemaSnapshot: brief.briefSchemaSnapshot,
    briefSchemaSnapshotHash: brief.briefSchemaSnapshotHash,
    answers: brief.answers,
    submittedAt: FIXED_TIME,
  }
  const {
    submissionSnapshotHash: explicitSnapshotHash,
    createdAt = FIXED_TIME,
    retention = TEST_RETENTION,
    ...snapshotOverrides
  } = overrides
  const snapshot = { ...base, ...snapshotOverrides }
  return {
    ...snapshot,
    submissionSnapshotHash:
      explicitSnapshotHash ?? calculateClientBriefSubmissionHash(snapshot),
    createdAt,
    retention,
  }
}
