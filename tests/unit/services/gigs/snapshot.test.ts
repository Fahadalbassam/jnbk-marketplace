import { describe, expect, it } from "vitest"

import { validateAndNormalizeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import type { PricingPolicy } from "@/lib/domain/services/gigs/money"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"
import { evaluateServicePublicationReadiness } from "@/lib/domain/services/gigs/publication-readiness"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  createResolvedServiceGigSchemaSnapshot,
  createServiceGigImmutableSnapshot as createServiceGigImmutableSnapshotValue,
  createServiceGigImmutableSnapshotV2,
  isServiceGigImmutableSnapshotV2,
  parseServiceGigImmutableSnapshotV2,
  projectServiceGigPublicationPublicIdentityV2,
  type ServiceGigSnapshotPolicyAuthority,
  type ServiceGigSnapshotPolicyAuthorityV2,
} from "@/lib/domain/services/gigs/snapshot"
import type {
  GovernedMediaReference,
  ResolvedServiceGigSchemaPresentation,
  ResolvedServiceGigValidationContext,
  ServiceGigPublicationMediaFreezeV2,
  ServiceGigSnapshotInput,
  ServiceGigSnapshotInputV2,
} from "@/lib/domain/services/gigs/types"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import {
  digestUploadPublicBindingMediaAuthorityV4,
  digestUploadPublicBindingMediaFreezeCoreV4,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
} from "@/lib/uploads/canonical"
import type {
  UploadPublicBindingMediaAuthorityV4,
  UploadPublicBindingMediaFreezeCoreV4,
} from "@/lib/uploads/contracts"
import {
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  createTestBeneficiaryPublicationAuthority,
} from "@/tests/unit/db/service-gig-test-fixtures"
import {
  createTestContactPolicy,
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

function snapshotPolicyAuthority(
  input: ServiceGigSnapshotInput,
  pricingPolicy = createTestPricingPolicy()
): ServiceGigSnapshotPolicyAuthority {
  return {
    environment: "test",
    pricingPolicy,
    pricingScope: {
      categoryKey: input.resolvedSchemaSnapshot.category.key,
      providerProfileId: input.providerPublicSnapshot.providerProfileId,
    },
  }
}

function createServiceGigImmutableSnapshot(input: ServiceGigSnapshotInput) {
  return createServiceGigImmutableSnapshotValue(
    input,
    snapshotPolicyAuthority(input)
  )
}

function presentationLabel(key: string) {
  return {
    key,
    labels: {
      en: `Label for ${key}`,
      ar: `تسمية ${key}`,
    },
  }
}

function snapshotPresentation(
  context: ResolvedServiceGigValidationContext
): ResolvedServiceGigSchemaPresentation {
  return {
    categoryBreadcrumb: [
      presentationLabel("programming-tech"),
      presentationLabel(context.category.key),
    ],
    skills: context.skills
      .filter(
        (skill) =>
          skill.active && skill.categoryKeys.includes(context.category.key)
      )
      .map((skill) => presentationLabel(skill.id)),
    metadataFields: context.metadataDefinitions.map((definition) =>
      presentationLabel(definition.key)
    ),
    metadataOptions: context.metadataDefinitions
      .filter((definition) => definition.options.length > 0)
      .map((definition) => ({
        fieldKey: definition.key,
        options: definition.options.map(presentationLabel),
      })),
    serviceTypeGroup:
      context.serviceType.groupKey === undefined
        ? null
        : presentationLabel(context.serviceType.groupKey),
    serviceTypeValues: context.serviceType.allowedValues.map(presentationLabel),
    packageFeatures: context.packageFeatures.map((definition) =>
      presentationLabel(definition.key)
    ),
    extras: context.allowedExtras.map((definition) =>
      presentationLabel(definition.key)
    ),
    buyerRequirements: context.buyerRequirements.map((definition) =>
      presentationLabel(definition.key)
    ),
  }
}

function snapshotInput(
  overrides: Partial<ServiceGigSnapshotInput> = {}
): ServiceGigSnapshotInput {
  const context = createTestValidationContext()
  const normalized = validateAndNormalizeServiceGigContent(
    createValidDraftContent(),
    context,
    {
      pricingPolicy: createTestPricingPolicy(),
      contactPolicy: createTestContactPolicy(),
    }
  )
  if (!normalized.ok) throw new Error("Expected valid snapshot fixture")
  return {
    serviceId: "service-00000000-0000-4000-8000-000000000001",
    publicationId: "publication-00000000-0000-4000-8000-000000000001",
    revision: 1,
    sourceDraftVersion: 7,
    releaseRefs: {
      taxonomy: context.taxonomyRelease,
      gigSchema: context.gigSchemaRelease,
      briefSchema: context.briefSchemaRelease,
    },
    resolvedSchemaSnapshot: createResolvedServiceGigSchemaSnapshot(
      context,
      normalized.value.content.selectedSkillIds,
      snapshotPresentation(context)
    ),
    content: normalized.value.content,
    normalizedMoney: normalized.value.normalizedMoney,
    mediaBindings: [],
    providerPublicSnapshot: {
      providerProfileId: "provider-00000000-0000-4000-8000-000000000001",
      publicHandle: "studio-one",
      displayLabel: "Studio One — استوديو ون",
      approvedAvatarDerivativeId: null,
      approvedAvatarSha256: null,
    },
    providerCapabilitySnapshot: {
      providerProfileId: "provider-00000000-0000-4000-8000-000000000001",
      providerProfileVersion: 3,
      capabilityCodes: ["services.provider", "service.publish"],
      capabilityDecision: "allowed",
      capabilityPolicyVersion: "capability-test-v1",
      decidedAt: "2026-08-02T09:00:00.000Z",
    },
    beneficiaryPublicationAuthority:
      createTestBeneficiaryPublicationAuthority(),
    createdAt: "2026-08-02T09:00:01.000Z",
    ...overrides,
  }
}

function pricingPolicySnapshotInput(
  pricingPolicy: PricingPolicy,
  packageMode: "packages" | "fixed-unit" = "packages"
): ServiceGigSnapshotInput {
  const context = createTestValidationContext({
    pricingPolicyVersion: pricingPolicy.version,
  })
  const original = createValidDraftContent()
  const packageValue =
    packageMode === "fixed-unit"
      ? {
          ...original.packages[0],
          packageId: "unit-current",
          tierKey: "unit" as const,
          price: { amount: "0.01", currency: "SAR" },
          unit: { unitKey: "page", minimumQuantity: 1, maximumQuantity: 10 },
        }
      : {
          ...original.packages[0],
          price: { amount: "10", currency: "SAR" },
        }
  const content = createValidDraftContent({
    packageMode,
    packages: [packageValue],
    extras: [
      {
        ...original.extras[0],
        priceEffect: { amount: "1", currency: "SAR" },
      },
    ],
  })
  const normalized = validateAndNormalizeServiceGigContent(content, context, {
    pricingPolicy,
    contactPolicy: createTestContactPolicy(),
  })
  if (!normalized.ok) {
    throw new Error("Expected current pricing snapshot fixture to be valid")
  }
  const base = snapshotInput()
  return {
    ...base,
    resolvedSchemaSnapshot: createResolvedServiceGigSchemaSnapshot(
      context,
      normalized.value.content.selectedSkillIds,
      snapshotPresentation(context)
    ),
    content: normalized.value.content,
    normalizedMoney: normalized.value.normalizedMoney,
  }
}

function mediaReference(
  uploadId: string,
  parentId: string
): GovernedMediaReference {
  return {
    uploadId,
    purpose: "service_media",
    parentType: "service_gig",
    parentId,
    contentSha256: uploadId.endsWith("one") ? "1".repeat(64) : "2".repeat(64),
    finalizedObjectVersion: `${uploadId}-v1`,
    approvedDerivativeId: `${uploadId}-public`,
    deliveryClass: "public-derivative",
    scanPolicyVersion: "scan-test-v1",
    moderationPolicyVersion: "moderation-test-v1",
    retentionPolicyVersion: "retention-test-v1",
  }
}

function publishedArtifact(id: string, digestCharacter: string) {
  return {
    id,
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: digestCharacter.repeat(64),
  }
}

function snapshotInputV2(
  overrides: Partial<ServiceGigSnapshotInputV2> = {}
): ServiceGigSnapshotInputV2 {
  const historical = snapshotInput()
  const context = createTestValidationContext()
  return {
    serviceId: SERVICE_ID,
    publicationId: PUBLICATION_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    revision: 1,
    sourceDraftVersion: 7,
    releaseAuthority: {
      bundle: publishedArtifact("service-release-bundle-test-v1", "1"),
      taxonomy: publishedArtifact(context.taxonomyRelease.id, "a"),
      gigSchema: publishedArtifact(context.gigSchemaRelease.id, "a"),
      briefSchema: publishedArtifact(context.briefSchemaRelease!.id, "a"),
      availability: publishedArtifact("service-availability-test-v1", "2"),
    },
    resolvedSchemaSnapshot: historical.resolvedSchemaSnapshot,
    content: historical.content,
    normalizedMoney: historical.normalizedMoney,
    startingPrice: historical.normalizedMoney[0]!,
    policyAuthority: {
      pricingPolicyVersion: createTestPricingPolicy().version,
      contactPolicyVersion: context.contactPolicyVersion!,
      publicationPolicyVersion: "service-publication-automatic-v1",
      retentionPolicyVersion: "service-publication-retention-test-v1",
    },
    providerPublicSnapshot: {
      ...historical.providerPublicSnapshot,
      providerProfileId: PROVIDER_ID,
    },
    providerCapabilitySnapshot: {
      ...historical.providerCapabilitySnapshot,
      providerProfileId: PROVIDER_ID,
      capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    },
    phoneAuthority: {
      evidenceId: "51000000-0000-4000-8000-000000000001",
      evidenceVersion: 1,
      verifiedAt: "2026-08-02T08:57:00.000Z",
      decidedAt: "2026-08-02T09:00:00.000Z",
    },
    agreementAuthority: {
      acceptanceId: "52000000-0000-4000-8000-000000000001",
      acceptanceSchemaVersion: 1,
      agreementKey: "PROVIDER_AGREEMENT",
      agreementVersion: "provider-agreement-test-v1",
      agreementContentHash: "3".repeat(64),
      acceptedAt: "2026-08-02T08:58:00.000Z",
      decidedAt: "2026-08-02T09:00:00.000Z",
    },
    beneficiaryPublicationAuthority:
      createTestBeneficiaryPublicationAuthority(),
    providerTierAuthority: {
      tier: "standard",
      policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
      decidedAt: "2026-08-02T09:00:00.000Z",
    },
    validationAuthority: {
      evaluatorVersion: "service-publication-validation-test-v1",
      authorityDigest: `sha256:${"4".repeat(64)}`,
      validatedAt: "2026-08-02T09:00:00.000Z",
    },
    orderedMedia: [],
    createdAt: "2026-08-02T09:00:01.000Z",
    ...overrides,
  }
}

function snapshotPolicyAuthorityV2(
  input: ServiceGigSnapshotInputV2
): ServiceGigSnapshotPolicyAuthorityV2 {
  return {
    environment: "test",
    pricingPolicy: createTestPricingPolicy(),
    pricingScope: {
      categoryKey: input.resolvedSchemaSnapshot.category.key,
      providerProfileId: input.providerProfileId,
    },
    releaseAuthority: input.releaseAuthority,
    policyAuthority: input.policyAuthority,
  }
}

function publicationMediaFreeze(
  input: ServiceGigSnapshotInputV2
): ServiceGigPublicationMediaFreezeV2 {
  const uploadId = "53000000-0000-4000-8000-000000000001"
  const sourceManifestDigest = "5".repeat(64)
  const targets = [
    {
      manifestId: "56000000-0000-4000-8000-000000000001",
      manifestDigest: "6".repeat(64),
      objectVersion: "thumb:v1",
      sha256: "7".repeat(64),
      sizeBytes: 480,
      detectedMimeType: "image/webp" as const,
      sourceManifestDigest,
      transformParametersDigest: "8".repeat(64),
      variantTransformAuthorityDigest: "9".repeat(64),
      immutableObjectProofDigest: "a".repeat(64),
      variant: "THUMBNAIL" as const,
      targetMaximumWidth: 480 as const,
    },
    {
      manifestId: "56000000-0000-4000-8000-000000000002",
      manifestDigest: "b".repeat(64),
      objectVersion: "preview:v1",
      sha256: "c".repeat(64),
      sizeBytes: 960,
      detectedMimeType: "image/webp" as const,
      sourceManifestDigest,
      transformParametersDigest: "d".repeat(64),
      variantTransformAuthorityDigest: "e".repeat(64),
      immutableObjectProofDigest: "f".repeat(64),
      variant: "PREVIEW" as const,
      targetMaximumWidth: 960 as const,
    },
    {
      manifestId: "56000000-0000-4000-8000-000000000003",
      manifestDigest: "c".repeat(64),
      objectVersion: "primary:v1",
      sha256: "d".repeat(64),
      sizeBytes: 1_600,
      detectedMimeType: "image/webp" as const,
      sourceManifestDigest,
      transformParametersDigest: "e".repeat(64),
      variantTransformAuthorityDigest: "f".repeat(64),
      immutableObjectProofDigest: "0".repeat(64),
      variant: "PRIMARY" as const,
      targetMaximumWidth: 1600 as const,
    },
  ] as const
  const mediaAuthority: UploadPublicBindingMediaAuthorityV4 = {
    uploadId,
    ownerUserId: OWNER_ID,
    purpose: "service_media",
    resourceType: "service_gig",
    resourceId: input.serviceId,
    resourceVersion: 1,
    parentAuthorityDigest: "1".repeat(64),
    sourceReferenceId: "54000000-0000-4000-8000-000000000001",
    sourceReferenceVersion: 3,
    sourceManifestId: "55000000-0000-4000-8000-000000000001",
    sourceManifestDigest,
    sourceObjectVersion: "source:v1",
    sourceSha256: "2".repeat(64),
    sourceSizeBytes: 2_048,
    sourceDetectedMimeType: "image/png",
    governanceEpoch: 4,
    governanceSealSchemaVersion: 3,
    governanceSealDigest: "3".repeat(64),
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: "4".repeat(64),
    acceptedOrderWatermark: 4,
    targetSetSchemaVersion: 2,
    targetSetDigest: "5".repeat(64),
    targets,
    retentionAuthorityEpoch: 1,
    holdEpoch: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
  }
  const core: UploadPublicBindingMediaFreezeCoreV4 = {
    ...mediaAuthority,
    referenceId: "57000000-0000-4000-8000-000000000001",
    referenceType: "PUBLIC_BINDING",
    subjectType: "service_publication",
    subjectId: input.publicationId,
    subjectVersion: input.revision,
    displayOrder: 0,
    altText: "معاينة الخدمة",
    publicMediaRef: "A".repeat(43),
    mediaAuthorityDigest:
      digestUploadPublicBindingMediaAuthorityV4(mediaAuthority),
  }
  const decisions = [
    ["58000000-0000-4000-8000-000000000001", "MALWARE_SCAN", "SCANNER"],
    ["58000000-0000-4000-8000-000000000002", "MEDIA_INTEGRITY", "GOVERNANCE"],
    ["58000000-0000-4000-8000-000000000003", "IMAGE_SAFETY", "MODERATOR"],
    ["58000000-0000-4000-8000-000000000004", "CONTENT_MODERATION", "MODERATOR"],
  ].map(([decisionId, decisionType, decisionSource], position) => ({
    decisionId: decisionId!,
    decisionType: decisionType as
      | "MALWARE_SCAN"
      | "MEDIA_INTEGRITY"
      | "IMAGE_SAFETY"
      | "CONTENT_MODERATION",
    result: "SAFE" as const,
    decisionSource: decisionSource as "SCANNER" | "MODERATOR" | "GOVERNANCE",
    policyId: `media-policy-${position + 1}`,
    policyVersion: "v1",
    sourceManifestDigest,
    attemptId: `59000000-0000-4000-8000-${String(position + 1).padStart(12, "0")}`,
    leaseId: `5a000000-0000-4000-8000-${String(position + 1).padStart(12, "0")}`,
    governanceEpoch: position + 1,
    acceptedOrder: position + 1,
    acceptedUploadVersion: 20 + position,
    normalizedEvidenceDigest: String(position + 6).repeat(64),
  })) as unknown as ServiceGigPublicationMediaFreezeV2["decisions"]
  return {
    core,
    parentAuthorityVersion: input.sourceDraftVersion,
    sourceServiceVersion: input.sourceDraftVersion,
    publicBindingReferenceVersion: 1,
    decisions,
    mediaFreezeCoreDigest: digestUploadPublicBindingMediaFreezeCoreV4(core),
    finalRoot: {
      rootVersion: 24,
      referenceEpoch: 2,
      activeReferenceCount: 2,
      activeReferenceSetDigest: "f".repeat(64),
    },
  }
}

describe("immutable Service Gig snapshot hashing", () => {
  it("produces explicit canonicalization/hash versions and a stable golden hash", () => {
    const snapshot = createServiceGigImmutableSnapshot(snapshotInput())
    expect(snapshot.canonicalizationVersion).toBe("jnbk-json-c14n-v1")
    expect(snapshot.hashAlgorithm).toBe("sha256")
    expect(snapshot.resolvedSchemaSnapshotHash).toMatch(
      /^sha256:[a-f0-9]{64}$/u
    )
    expect(snapshot.publicationSnapshotHash).toMatch(/^sha256:[a-f0-9]{64}$/u)
    expect(snapshot.publicationSnapshotHash).toBe(
      "sha256:e065ea99aae0f4e479415fde432767bc5a3ef879d2e825f73588f4c079cba31a"
    )
  })

  it("is stable across object-key permutation and sensitive to release changes", () => {
    const base = snapshotInput()
    const first = createServiceGigImmutableSnapshot(base)
    const permuted = createServiceGigImmutableSnapshot({
      ...base,
      providerPublicSnapshot: {
        displayLabel: base.providerPublicSnapshot.displayLabel,
        publicHandle: base.providerPublicSnapshot.publicHandle,
        approvedAvatarSha256: base.providerPublicSnapshot.approvedAvatarSha256,
        providerProfileId: base.providerPublicSnapshot.providerProfileId,
        approvedAvatarDerivativeId:
          base.providerPublicSnapshot.approvedAvatarDerivativeId,
      },
    })
    expect(permuted.publicationSnapshotHash).toBe(first.publicationSnapshotHash)

    const releaseChanged = createServiceGigImmutableSnapshot({
      ...base,
      releaseRefs: {
        ...base.releaseRefs,
        gigSchema: {
          ...base.releaseRefs.gigSchema,
          id: "service-gig-schema-test-v2",
          version: "2.0.0",
        },
      },
    })
    expect(releaseChanged.publicationSnapshotHash).not.toBe(
      first.publicationSnapshotHash
    )

    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        normalizedMoney: base.normalizedMoney.map((money, index) =>
          index === 0 ? { ...money, amountMinor: "125001" } : money
        ),
      })
    ).toThrow(/does not match authoritative normalized money/i)
  })

  it("rebinds every stored amount to the exact approved policy and server scope", () => {
    const base = snapshotInput()
    const forgedExponent = {
      ...base,
      normalizedMoney: base.normalizedMoney.map((money, index) =>
        index === 0
          ? {
              ...money,
              amountMinor: "1250000",
              minorUnitExponent: 3,
            }
          : money
      ),
    }
    expect(() => createServiceGigImmutableSnapshot(forgedExponent)).toThrow(
      /authoritative normalized money/i
    )

    const unsupportedCurrency = {
      ...base,
      content: {
        ...base.content,
        packages: base.content.packages.map((item) => ({
          ...item,
          price: { ...item.price, currency: "USD" },
        })),
        extras: base.content.extras.map((item) => ({
          ...item,
          priceEffect: { ...item.priceEffect, currency: "USD" },
        })),
      },
      normalizedMoney: base.normalizedMoney.map((money) => ({
        ...money,
        currencyCode: "USD",
      })),
    }
    expect(() =>
      createServiceGigImmutableSnapshotValue(
        unsupportedCurrency,
        snapshotPolicyAuthority(unsupportedCurrency)
      )
    ).toThrow(/authoritative pricing policy/i)

    const defaultPolicy = createTestPricingPolicy()
    const genericBoundPolicy = createTestPricingPolicy({
      currencies: defaultPolicy.currencies.map((currency) =>
        currency.currencyCode === "SAR"
          ? { ...currency, maximumMinor: BigInt(1_000) }
          : currency
      ),
    })
    expect(() =>
      createServiceGigImmutableSnapshotValue(
        base,
        snapshotPolicyAuthority(base, genericBoundPolicy)
      )
    ).toThrow(/authoritative pricing policy/i)

    const scopedBoundPolicy = createTestPricingPolicy({
      scopedBounds: [
        {
          currencyCode: "SAR",
          scope: {
            command: "submit-publication",
            ...snapshotPolicyAuthority(base).pricingScope,
          },
          minimumMinor: BigInt(0),
          maximumMinor: BigInt(1_000),
          allowZero: true,
          allowNegative: false,
        },
      ],
    })
    expect(() =>
      createServiceGigImmutableSnapshotValue(
        base,
        snapshotPolicyAuthority(base, scopedBoundPolicy)
      )
    ).toThrow(/authoritative pricing policy/i)

    const alternateCommandCannotBypassPolicy = createTestPricingPolicy({
      scopedBounds: [
        {
          currencyCode: "SAR",
          scope: {
            command: "submit-publication",
            ...snapshotPolicyAuthority(base).pricingScope,
          },
          minimumMinor: BigInt(0),
          maximumMinor: BigInt(1_000),
          allowZero: true,
          allowNegative: false,
        },
        {
          currencyCode: "SAR",
          scope: {
            command: "save-draft",
            ...snapshotPolicyAuthority(base).pricingScope,
          },
          minimumMinor: BigInt(0),
          maximumMinor: BigInt("9223372036854775807"),
          allowZero: true,
          allowNegative: false,
        },
      ],
    })
    expect(() =>
      createServiceGigImmutableSnapshotValue(
        base,
        snapshotPolicyAuthority(base, alternateCommandCannotBypassPolicy)
      )
    ).toThrow(/authoritative pricing policy/i)

    expect(() =>
      createServiceGigImmutableSnapshotValue(base, {
        ...snapshotPolicyAuthority(base),
        pricingScope: {
          ...snapshotPolicyAuthority(base).pricingScope,
          command: "save-draft",
        },
      } as unknown as ServiceGigSnapshotPolicyAuthority)
    ).toThrow(/snapshot pricing scope/i)

    expect(() =>
      createServiceGigImmutableSnapshotValue(
        base,
        snapshotPolicyAuthority(
          base,
          createTestPricingPolicy({ version: "pricing-test-v2" })
        )
      )
    ).toThrow(/authoritative pricing policy/i)
  })

  it("preserves current reference-specific bounds and pricing provenance in publication hashes", () => {
    const packages = pricingPolicySnapshotInput(CURRENT_SERVICE_PRICING_POLICY)
    const packageSnapshot = createServiceGigImmutableSnapshotValue(
      packages,
      snapshotPolicyAuthority(packages, CURRENT_SERVICE_PRICING_POLICY)
    )
    expect(packageSnapshot.snapshot.normalizedMoney).toEqual([
      {
        currencyCode: "SAR",
        amountMinor: "1000",
        minorUnitExponent: 2,
        pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      },
      {
        currencyCode: "SAR",
        amountMinor: "100",
        minorUnitExponent: 2,
        pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      },
    ])

    const fixedUnit = pricingPolicySnapshotInput(
      CURRENT_SERVICE_PRICING_POLICY,
      "fixed-unit"
    )
    expect(() =>
      createServiceGigImmutableSnapshotValue(
        fixedUnit,
        snapshotPolicyAuthority(fixedUnit, CURRENT_SERVICE_PRICING_POLICY)
      )
    ).not.toThrow()

    const alternatePolicy: PricingPolicy = {
      ...CURRENT_SERVICE_PRICING_POLICY,
      version: "service-pricing-test-alternate-v2",
    }
    const alternate = pricingPolicySnapshotInput(alternatePolicy)
    const alternateSnapshot = createServiceGigImmutableSnapshotValue(
      alternate,
      snapshotPolicyAuthority(alternate, alternatePolicy)
    )
    expect(alternateSnapshot.publicationSnapshotHash).not.toBe(
      packageSnapshot.publicationSnapshotHash
    )

    expect(() =>
      createServiceGigImmutableSnapshotValue(
        {
          ...packages,
          normalizedMoney: packages.normalizedMoney.map((money) => ({
            ...money,
            pricingPolicyVersion: "service-pricing-forged",
          })),
        },
        snapshotPolicyAuthority(packages, CURRENT_SERVICE_PRICING_POLICY)
      )
    ).toThrow(/pricing policy does not match schema/i)
  })

  it("preserves significant media ordering and excludes lifecycle envelopes", () => {
    const base = snapshotInput()
    const serviceId = base.serviceId
    const firstMedia = mediaReference("upload-one", serviceId)
    const secondMedia = mediaReference("upload-two", serviceId)
    const first = createServiceGigImmutableSnapshot({
      ...base,
      content: {
        ...base.content,
        mediaUploadIds: [firstMedia.uploadId, secondMedia.uploadId],
      },
      mediaBindings: [firstMedia, secondMedia],
    })
    const reversed = createServiceGigImmutableSnapshot({
      ...base,
      content: {
        ...base.content,
        mediaUploadIds: [secondMedia.uploadId, firstMedia.uploadId],
      },
      mediaBindings: [secondMedia, firstMedia],
    })
    expect(reversed.publicationSnapshotHash).not.toBe(
      first.publicationSnapshotHash
    )
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        content: {
          ...base.content,
          mediaUploadIds: [firstMedia.uploadId, secondMedia.uploadId],
        },
        mediaBindings: [secondMedia, firstMedia],
      })
    ).toThrow(/exactly match ordered/i)

    const activeEnvelope = { dispositionState: "ACTIVE", immutable: first }
    const pausedEnvelope = { dispositionState: "SUPERSEDED", immutable: first }
    expect(activeEnvelope.immutable.publicationSnapshotHash).toBe(
      pausedEnvelope.immutable.publicationSnapshotHash
    )
  })

  it("does not share caller references and returns deeply frozen values", () => {
    const source = snapshotInput()
    const input = {
      ...source,
      content: {
        ...source.content,
        packages: source.content.packages.map((item) => ({
          ...item,
          featureValues: { ...item.featureValues },
        })),
        extras: source.content.extras.map((item) => ({ ...item })),
        metadataValues: { ...source.content.metadataValues },
        selectedSkillIds: [...source.content.selectedSkillIds],
        mediaUploadIds: [...source.content.mediaUploadIds],
      },
      normalizedMoney: source.normalizedMoney.map((money) => ({ ...money })),
    }
    const snapshot = createServiceGigImmutableSnapshot(input)
    input.content.packages[0].title = "mutated after hashing"
    input.normalizedMoney[0].amountMinor = "999"
    expect(snapshot.snapshot.content.packages[0].title).toBe("Starter website")
    expect(snapshot.snapshot.normalizedMoney[0].amountMinor).toBe("125000")
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.snapshot.content.packages[0])).toBe(true)
  })

  it("rejects precomputed hashes, lifecycle fields, dates, and unsupported values before hashing", () => {
    const injected = {
      ...snapshotInput(),
      publicationSnapshotHash: `sha256:${"0".repeat(64)}`,
      status: "ACTIVE",
    }
    expect(() => createServiceGigImmutableSnapshot(injected)).toThrow(
      /unsupported field/i
    )

    const dateInjected = { ...snapshotInput() }
    Object.defineProperty(dateInjected, "createdAt", {
      value: new Date("2026-08-02T09:00:01.000Z"),
      enumerable: true,
    })
    expect(() => createServiceGigImmutableSnapshot(dateInjected)).toThrow(
      /timestamp/i
    )

    expect(() =>
      createServiceGigImmutableSnapshot({
        ...snapshotInput(),
        createdAt: "2026-02-30T25:61:61.000Z",
      })
    ).toThrow(/valid UTC timestamp/i)

    let getterCalls = 0
    const accessorInput = { ...snapshotInput() }
    Object.defineProperty(accessorInput, "publicationId", {
      enumerable: true,
      get() {
        getterCalls += 1
        return "publication-attacker"
      },
    })
    expect(() => createServiceGigImmutableSnapshot(accessorInput)).toThrow(
      /unsupported data/i
    )
    expect(getterCalls).toBe(0)
  })

  it("requires complete bilingual presentation identity coverage", () => {
    const context = createTestValidationContext()
    const presentation = snapshotPresentation(context)
    expect(() =>
      createResolvedServiceGigSchemaSnapshot(
        context,
        ["api-integration", "web-development"],
        {
          ...presentation,
          skills: presentation.skills.slice(1),
        }
      )
    ).toThrow(/cover the resolved identities/i)
    expect(() =>
      createResolvedServiceGigSchemaSnapshot(
        context,
        ["api-integration", "web-development"],
        {
          ...presentation,
          categoryBreadcrumb: [presentation.categoryBreadcrumb[0]],
        }
      )
    ).toThrow(/breadcrumb is inconsistent/i)
  })

  it("rejects cross-snapshot provenance mismatches", () => {
    const base = snapshotInput()
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        releaseRefs: {
          ...base.releaseRefs,
          taxonomy: {
            ...base.releaseRefs.taxonomy,
            kind: "service-gig-schema",
          },
        },
      })
    ).toThrow(/wrong release kind/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        resolvedSchemaSnapshot: {
          ...base.resolvedSchemaSnapshot,
          selectedSkills: ["api-integration"],
        },
      })
    ).toThrow(/skills do not match/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        providerCapabilitySnapshot: {
          ...base.providerCapabilitySnapshot,
          providerProfileId: "provider-00000000-0000-4000-8000-000000000099",
        },
      })
    ).toThrow(/identities do not match/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        normalizedMoney: base.normalizedMoney.map((money) => ({
          ...money,
          amountMinor: "9223372036854775808",
        })),
      })
    ).toThrow(/outside signed Int64/i)
  })

  it("binds beneficiary publication authority without sensitive banking fields", () => {
    const base = snapshotInput()
    const snapshot = createServiceGigImmutableSnapshot(base)
    expect(snapshot.snapshot.beneficiaryPublicationAuthority).toEqual(
      createTestBeneficiaryPublicationAuthority()
    )
    const serialized = JSON.stringify(snapshot.snapshot)
    expect(serialized).not.toMatch(/iban/i)
    expect(serialized).not.toMatch(/fingerprint/i)
    expect(serialized).not.toMatch(/ciphertext/i)
    expect(serialized).not.toMatch(/masked/i)

    const versionChanged = createServiceGigImmutableSnapshot({
      ...base,
      beneficiaryPublicationAuthority:
        createTestBeneficiaryPublicationAuthority({ beneficiaryVersion: 2 }),
    })
    expect(versionChanged.publicationSnapshotHash).not.toBe(
      snapshot.publicationSnapshotHash
    )

    const identityChanged = createServiceGigImmutableSnapshot({
      ...base,
      beneficiaryPublicationAuthority:
        createTestBeneficiaryPublicationAuthority({
          beneficiaryId: "00000000-0000-4000-8000-000000000102",
        }),
    })
    expect(identityChanged.publicationSnapshotHash).not.toBe(
      snapshot.publicationSnapshotHash
    )

    const decisionTimeChanged = createServiceGigImmutableSnapshot({
      ...base,
      beneficiaryPublicationAuthority:
        createTestBeneficiaryPublicationAuthority({
          decidedAt: "2026-08-02T09:00:00.500Z",
        }),
    })
    expect(decisionTimeChanged.publicationSnapshotHash).not.toBe(
      snapshot.publicationSnapshotHash
    )

    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        beneficiaryPublicationAuthority: {
          ...base.beneficiaryPublicationAuthority,
          evaluatorVersion:
            "forged-evaluator" as typeof base.beneficiaryPublicationAuthority.evaluatorVersion,
        },
      })
    ).toThrow(/invalid/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        beneficiaryPublicationAuthority:
          createTestBeneficiaryPublicationAuthority({
            beneficiaryId: "not-a-beneficiary-uuid",
          }),
      })
    ).toThrow(/invalid/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        beneficiaryPublicationAuthority:
          createTestBeneficiaryPublicationAuthority({
            decidedAt: "2026-08-02T09:00:02.000Z",
          }),
      })
    ).toThrow(/postdate/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        beneficiaryPublicationAuthority: {
          ...base.beneficiaryPublicationAuthority,
          ownerUserId: "attacker-controlled",
        } as typeof base.beneficiaryPublicationAuthority,
      })
    ).toThrow(/unsupported field/i)
    expect(() =>
      createServiceGigImmutableSnapshot({
        ...base,
        beneficiaryPublicationAuthority:
          undefined as unknown as typeof base.beneficiaryPublicationAuthority,
      })
    ).toThrow(/unsupported data|unsupported field/i)
  })

  it("creates and strictly parses additive schema-v2 snapshots without promoting v1", () => {
    const input = snapshotInputV2()
    const immutable = createServiceGigImmutableSnapshotV2(
      input,
      snapshotPolicyAuthorityV2(input)
    )

    expect(immutable.schemaVersion).toBe(2)
    expect(parseServiceGigImmutableSnapshotV2(immutable)).toEqual(immutable)
    expect(isServiceGigImmutableSnapshotV2(immutable)).toBe(true)
    expect(
      isServiceGigImmutableSnapshotV2(
        createServiceGigImmutableSnapshot(snapshotInput())
      )
    ).toBe(false)
    expect(Object.keys(immutable.snapshot.policyAuthority)).toEqual([
      "pricingPolicyVersion",
      "contactPolicyVersion",
      "publicationPolicyVersion",
      "retentionPolicyVersion",
    ])
    expect(immutable.publicationSnapshotHash).toMatch(/^sha256:[a-f0-9]{64}$/u)
    expect(Object.isFrozen(immutable.snapshot.phoneAuthority)).toBe(true)
  })

  it("rejects unknown/hybrid v2 roots, hash tampering, and input authority drift", () => {
    const input = snapshotInputV2()
    const authority = snapshotPolicyAuthorityV2(input)
    const immutable = createServiceGigImmutableSnapshotV2(input, authority)

    expect(() =>
      parseServiceGigImmutableSnapshotV2({ ...immutable, schemaVersion: 3 })
    ).toThrow(/v2 authority/i)
    expect(() =>
      parseServiceGigImmutableSnapshotV2({
        ...immutable,
        legacyReleaseRefs: snapshotInput().releaseRefs,
      })
    ).toThrow(/unsupported field/i)
    expect(() =>
      parseServiceGigImmutableSnapshotV2({
        ...immutable,
        snapshot: {
          ...immutable.snapshot,
          providerPublicSnapshot: {
            ...immutable.snapshot.providerPublicSnapshot,
            approvedAvatarDerivativeId: undefined,
          },
        },
      })
    ).toThrow(/data-only/i)
    expect(() =>
      parseServiceGigImmutableSnapshotV2({
        ...immutable,
        publicationSnapshotHash: `sha256:${"0".repeat(64)}`,
      })
    ).toThrow(/hash/i)
    expect(() =>
      parseServiceGigImmutableSnapshotV2({
        ...immutable,
        snapshot: {
          ...immutable.snapshot,
          phoneAuthority: {
            ...immutable.snapshot.phoneAuthority,
            phoneNumber: "+966500000000",
          },
        },
      })
    ).toThrow(/unsupported field/i)
    expect(() =>
      createServiceGigImmutableSnapshotV2(input, {
        ...authority,
        policyAuthority: {
          ...authority.policyAuthority,
          contactPolicyVersion: "forged-contact-v1",
        },
      })
    ).toThrow(/server authority/i)
  })

  it("keeps valid historical v2 evaluator evidence readable without reauthorizing it", () => {
    const input = snapshotInputV2()
    const immutable = createServiceGigImmutableSnapshotV2(
      input,
      snapshotPolicyAuthorityV2(input)
    )
    const historicalSnapshot = {
      ...immutable.snapshot,
      providerCapabilitySnapshot: {
        ...immutable.snapshot.providerCapabilitySnapshot,
        capabilityPolicyVersion: "provider-capability-historical-v1",
      },
      providerTierAuthority: {
        ...immutable.snapshot.providerTierAuthority,
        policyVersion: "provider-limits-historical-v0",
      },
    }
    const historical = {
      ...immutable,
      snapshot: historicalSnapshot,
      publicationSnapshotHash: hashCanonicalJson({
        schemaVersion: 2,
        resolvedSchemaSnapshotHash: immutable.resolvedSchemaSnapshotHash,
        snapshot: historicalSnapshot,
      }),
    }

    expect(parseServiceGigImmutableSnapshotV2(historical)).toEqual(historical)
    expect(() =>
      createServiceGigImmutableSnapshotV2(historicalSnapshot, {
        ...snapshotPolicyAuthorityV2(input),
        releaseAuthority: historicalSnapshot.releaseAuthority,
        policyAuthority: historicalSnapshot.policyAuthority,
      })
    ).toThrow(/provider authority|provider tier policy/i)
  })

  it("freezes exact ordered v4 media authority and the final post-binding root", () => {
    const empty = snapshotInputV2()
    const mediaInputWithoutFreeze: ServiceGigSnapshotInputV2 = {
      ...empty,
      content: {
        ...empty.content,
        mediaUploadIds: ["53000000-0000-4000-8000-000000000001"],
      },
      policyAuthority: {
        ...empty.policyAuthority,
        publicationPolicyVersion: "service-publication-governed-test-v1",
      },
    }
    const freeze = publicationMediaFreeze(mediaInputWithoutFreeze)
    const input = { ...mediaInputWithoutFreeze, orderedMedia: [freeze] }
    const immutable = createServiceGigImmutableSnapshotV2(
      input,
      snapshotPolicyAuthorityV2(input)
    )

    expect(
      immutable.snapshot.orderedMedia[0]?.core.targets.map((target) => [
        target.variant,
        target.targetMaximumWidth,
      ])
    ).toEqual([
      ["THUMBNAIL", 480],
      ["PREVIEW", 960],
      ["PRIMARY", 1600],
    ])
    expect(
      immutable.snapshot.orderedMedia[0]?.decisions.map(
        (decision) => decision.decisionType
      )
    ).toEqual([
      "MALWARE_SCAN",
      "MEDIA_INTEGRITY",
      "IMAGE_SAFETY",
      "CONTENT_MODERATION",
    ])

    const changedFinalRoot = {
      ...input,
      orderedMedia: [
        {
          ...freeze,
          finalRoot: {
            ...freeze.finalRoot,
            activeReferenceSetDigest: "e".repeat(64),
          },
        },
      ],
    }
    expect(
      createServiceGigImmutableSnapshotV2(
        changedFinalRoot,
        snapshotPolicyAuthorityV2(changedFinalRoot)
      ).publicationSnapshotHash
    ).not.toBe(immutable.publicationSnapshotHash)

    expect(() =>
      createServiceGigImmutableSnapshotV2(
        {
          ...input,
          orderedMedia: [
            {
              ...freeze,
              decisions: [
                freeze.decisions[1],
                freeze.decisions[0],
                freeze.decisions[2],
                freeze.decisions[3],
              ] as unknown as typeof freeze.decisions,
            },
          ],
        },
        snapshotPolicyAuthorityV2(input)
      )
    ).toThrow(/decision/i)
    expect(() =>
      createServiceGigImmutableSnapshotV2(
        {
          ...input,
          orderedMedia: [
            {
              ...freeze,
              decisions: [
                {
                  ...freeze.decisions[0],
                  decisionSource: "GOVERNANCE",
                },
                ...freeze.decisions.slice(1),
              ] as unknown as typeof freeze.decisions,
            },
          ],
        },
        snapshotPolicyAuthorityV2(input)
      )
    ).toThrow(/decision/i)
    expect(() =>
      createServiceGigImmutableSnapshotV2(
        {
          ...input,
          orderedMedia: [
            {
              ...freeze,
              decisions: [
                {
                  ...freeze.decisions[0],
                  attemptId: "scan-attempt-1",
                },
                ...freeze.decisions.slice(1),
              ] as unknown as typeof freeze.decisions,
            },
          ],
        },
        snapshotPolicyAuthorityV2(input)
      )
    ).toThrow(/uuid/i)
    expect(() =>
      parseServiceGigImmutableSnapshotV2({
        ...immutable,
        snapshot: {
          ...immutable.snapshot,
          orderedMedia: [
            {
              ...immutable.snapshot.orderedMedia[0]!,
              decisions: [
                {
                  ...immutable.snapshot.orderedMedia[0]!.decisions[0],
                  attemptId: undefined,
                },
                ...immutable.snapshot.orderedMedia[0]!.decisions.slice(1),
              ],
            },
          ],
        },
      })
    ).toThrow(/data-only/i)
    expect(() =>
      createServiceGigImmutableSnapshotV2(
        {
          ...input,
          orderedMedia: [
            {
              ...freeze,
              finalRoot: {
                ...freeze.finalRoot,
                rootVersion: freeze.decisions.at(-1)!.acceptedUploadVersion,
              },
            },
          ],
        },
        snapshotPolicyAuthorityV2(input)
      )
    ).toThrow(/post-root/i)
    expect(() =>
      createServiceGigImmutableSnapshotV2(
        {
          ...input,
          orderedMedia: [
            {
              ...freeze,
              finalRoot: {
                ...freeze.finalRoot,
                activeReferenceCount: 1,
              },
            },
          ],
        },
        snapshotPolicyAuthorityV2(input)
      )
    ).toThrow(/post-root/i)
    const automaticPolicy = {
      ...input.policyAuthority,
      publicationPolicyVersion: "service-publication-automatic-v1",
    }
    expect(() =>
      createServiceGigImmutableSnapshotV2(
        { ...input, policyAuthority: automaticPolicy },
        {
          ...snapshotPolicyAuthorityV2(input),
          policyAuthority: automaticPolicy,
        }
      )
    ).toThrow(/media freeze/i)
  })

  it("exposes only a non-authoritative public-safe snapshot subset", () => {
    const input = snapshotInputV2()
    const immutable = createServiceGigImmutableSnapshotV2(
      input,
      snapshotPolicyAuthorityV2(input)
    )
    const projection = projectServiceGigPublicationPublicIdentityV2(immutable)
    expect(projection).toEqual({
      serviceId: SERVICE_ID,
      revision: 1,
      contentLocale: input.content.contentLocale,
      startingPrice: { amount: "1250", currency: "SAR" },
      media: [],
    })
    const serialized = JSON.stringify(projection)
    for (const forbidden of [
      PUBLICATION_ID,
      OWNER_ID,
      PROVIDER_ID,
      immutable.publicationSnapshotHash,
      input.phoneAuthority.evidenceId,
      input.agreementAuthority.acceptanceId,
      input.beneficiaryPublicationAuthority.beneficiaryId,
      input.policyAuthority.pricingPolicyVersion,
      "capabilityPolicyVersion",
      "pricingPolicyVersion",
    ]) {
      expect(serialized).not.toContain(forbidden)
    }
  })

  it("keeps otherwise-valid zero-media publication readiness literally hard-off", () => {
    const input = snapshotInputV2()
    const immutable = createServiceGigImmutableSnapshotV2(
      input,
      snapshotPolicyAuthorityV2(input)
    )
    const outcome = evaluateServicePublicationReadiness({
      activePublicationId: input.publicationId,
      publication: {
        schemaVersion: 2,
        publicationId: input.publicationId,
        serviceId: input.serviceId,
        ownerUserId: input.ownerUserId,
        providerProfileId: input.providerProfileId,
        revision: input.revision,
        sourceDraftVersion: input.sourceDraftVersion,
        snapshot: immutable,
        dispositionState: "ACTIVE",
        deletionState: "active",
        deletedAt: null,
        retentionClass: "service-publication",
        retentionPolicyVersion: input.policyAuthority.retentionPolicyVersion,
      },
      publicBindings: [],
      currentMedia: [],
    })

    expect(outcome).toEqual({
      evaluatorVersion: "service-publication-readiness-v1",
      ready: false,
      runtimeState: "HARD_OFF",
      diagnosticState: "VALID_BUT_RUNTIME_HARD_OFF",
      mediaState: "NOT_REQUIRED",
      blockingCodes: ["PUBLICATION_RUNTIME_HARD_OFF"],
    })
  })

  it("matches exact nonzero media evidence but still cannot become ready", () => {
    const empty = snapshotInputV2()
    const withoutFreeze: ServiceGigSnapshotInputV2 = {
      ...empty,
      content: {
        ...empty.content,
        mediaUploadIds: ["53000000-0000-4000-8000-000000000001"],
      },
      policyAuthority: {
        ...empty.policyAuthority,
        publicationPolicyVersion: "service-publication-governed-test-v1",
      },
    }
    const freeze = publicationMediaFreeze(withoutFreeze)
    const input = { ...withoutFreeze, orderedMedia: [freeze] }
    const immutable = createServiceGigImmutableSnapshotV2(
      input,
      snapshotPolicyAuthorityV2(input)
    )
    const baseReadinessInput = {
      activePublicationId: input.publicationId,
      publication: {
        schemaVersion: 2,
        publicationId: input.publicationId,
        serviceId: input.serviceId,
        ownerUserId: input.ownerUserId,
        providerProfileId: input.providerProfileId,
        revision: input.revision,
        sourceDraftVersion: input.sourceDraftVersion,
        snapshot: immutable,
        dispositionState: "ACTIVE",
        deletionState: "active",
        deletedAt: null,
        retentionClass: "service-publication",
        retentionPolicyVersion: input.policyAuthority.retentionPolicyVersion,
      },
      publicBindings: [
        {
          schemaVersion: 4,
          state: "ACTIVE",
          referenceVersion: freeze.publicBindingReferenceVersion,
          core: freeze.core,
          mediaFreezeCoreDigest: freeze.mediaFreezeCoreDigest,
          attachCommand: {
            idempotencyKeyDigest: "a".repeat(64),
            commandDigest: "b".repeat(64),
            resultVersion: freeze.publicBindingReferenceVersion,
            resultingRootVersion: freeze.finalRoot.rootVersion,
            resultingEpoch: freeze.finalRoot.referenceEpoch,
          },
        },
      ],
      currentMedia: [
        {
          rootSchemaVersion: 7,
          rootState: "FINALIZED",
          governanceSealStatus: "CURRENT",
          deletionState: "active",
          deletedAt: null,
          expiredAt: null,
          activeHoldCount: 0,
          core: freeze.core,
          decisions: freeze.decisions,
          finalRoot: freeze.finalRoot,
        },
      ],
    }
    const outcome = evaluateServicePublicationReadiness(baseReadinessInput)
    expect(outcome.ready).toBe(false)
    expect(outcome.runtimeState).toBe("HARD_OFF")
    expect(outcome.diagnosticState).toBe("VALID_BUT_RUNTIME_HARD_OFF")
    expect(outcome.mediaState).toBe("MATCHED")

    const stale = evaluateServicePublicationReadiness({
      ...baseReadinessInput,
      currentMedia: [
        {
          ...baseReadinessInput.currentMedia[0],
          finalRoot: {
            ...freeze.finalRoot,
            referenceEpoch: freeze.finalRoot.referenceEpoch + 1,
          },
        },
      ],
    })
    expect(stale.ready).toBe(false)
    expect(stale.blockingCodes).toContain("CURRENT_MEDIA_AUTHORITY_INVALID")

    const corruptAttach = evaluateServicePublicationReadiness({
      ...baseReadinessInput,
      publicBindings: [
        {
          ...baseReadinessInput.publicBindings[0],
          attachCommand: {
            ...baseReadinessInput.publicBindings[0]!.attachCommand,
            resultingEpoch: freeze.finalRoot.referenceEpoch + 1,
          },
        },
      ],
    })
    expect(corruptAttach.ready).toBe(false)
    expect(corruptAttach.blockingCodes).toContain("PUBLIC_BINDING_SET_INVALID")
  })
})
