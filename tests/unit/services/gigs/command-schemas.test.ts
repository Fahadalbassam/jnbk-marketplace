import { describe, expect, it } from "vitest"

import {
  archiveServiceGigInputSchema,
  createServiceGigDraftInputSchema,
  governedServiceMediaReferenceSchema,
  migrateServiceGigReleaseInputSchema,
  pauseServiceGigInputSchema,
  resumeServiceGigInputSchema,
  startServiceGigReplacementInputSchema,
  submitServiceGigInputSchema,
  updateServiceGigDraftPatchSchema,
  validateServiceGigReadinessInputSchema,
  withdrawServiceGigSubmissionInputSchema,
} from "@/lib/domain/services/gigs/command-schemas"
import { createValidDraftContent } from "@/tests/unit/services/gigs/test-fixtures"

function withoutMedia() {
  const { mediaUploadIds, ...content } = createValidDraftContent()
  if (mediaUploadIds.length !== 0) {
    throw new Error("Expected the valid draft fixture to start without media")
  }
  return content
}

function emptyDraftContent() {
  return {
    contentLocale: "en" as const,
    title: "",
    description: "",
    categoryKey: null,
    selectedSkillIds: [],
    serviceType: null,
    metadataValues: {},
    packageMode: "packages" as const,
    packages: [],
    extras: [],
    buyerRequirementTemplate: {
      definitionKeys: [],
      selectedKeys: [],
    },
  }
}

describe("Service Gig strict command schemas", () => {
  it("accepts only the closed create, patch, and command payloads", () => {
    expect(
      createServiceGigDraftInputSchema.parse({ content: withoutMedia() })
    ).toEqual({ content: withoutMedia() })
    expect(
      updateServiceGigDraftPatchSchema.parse({
        expectedVersion: 3,
        patch: { title: "Updated professional website" },
      })
    ).toEqual({
      expectedVersion: 3,
      patch: { title: "Updated professional website" },
    })
    expect(pauseServiceGigInputSchema.parse({ expectedVersion: 3 })).toEqual({
      expectedVersion: 3,
    })
    expect(
      archiveServiceGigInputSchema.parse({
        expectedVersion: 3,
        reasonCode: "owner-request",
      })
    ).toBeDefined()
    expect(
      migrateServiceGigReleaseInputSchema.parse({
        expectedVersion: 3,
        target: "current-published",
      })
    ).toBeDefined()
    expect(
      withdrawServiceGigSubmissionInputSchema.parse({
        expectedVersion: 3,
        reasonCode: "owner-request",
      })
    ).toBeDefined()
  })

  it("allows a structurally valid empty private draft without pricing authority", () => {
    expect(
      createServiceGigDraftInputSchema.parse({ content: emptyDraftContent() })
    ).toEqual({ content: emptyDraftContent() })
  })

  it("rejects every server-owned injection class", () => {
    const serverOwnedFields = [
      "ownerUserId",
      "providerProfileId",
      "taxonomyReleaseId",
      "gigSchemaReleaseId",
      "briefSchemaReleaseId",
      "resolvedSchemaSnapshot",
      "status",
      "readiness",
      "moderationState",
      "visibilityState",
      "providerEligibility",
      "version",
      "createdAt",
      "auditEvent",
      "scanDecision",
      "storageKey",
      "signedUrl",
      "publicationId",
      "capabilitySnapshot",
      "pricingPolicyResult",
      "pricingPolicyVersion",
      "approvalState",
      "approvalStatus",
      "minorUnitExponent",
      "minimumMinor",
      "maximumMinor",
      "roundingRule",
      "scopedBounds",
      "iso4217MetadataVersion",
      "currencies",
      "allowZero",
      "allowNegative",
      "idempotencyKey",
      "deletionState",
      "deletedAt",
      "retentionClass",
      "retentionPolicyVersion",
      "purgeAfter",
      "warnAfter",
      "legalHold",
      "backupPropagation",
    ] as const

    for (const field of serverOwnedFields) {
      expect(
        createServiceGigDraftInputSchema.safeParse({
          content: withoutMedia(),
          [field]: "attacker-controlled",
        }).success,
        field
      ).toBe(false)
      expect(
        createServiceGigDraftInputSchema.safeParse({
          content: { ...withoutMedia(), [field]: "attacker-controlled" },
        }).success,
        `content.${field}`
      ).toBe(false)
      expect(
        updateServiceGigDraftPatchSchema.safeParse({
          expectedVersion: 1,
          patch: { title: "Safe update", [field]: "attacker-controlled" },
        }).success,
        `patch.${field}`
      ).toBe(false)
    }
  })

  it("rejects every client beneficiary-readiness injection class", () => {
    const beneficiaryFields = [
      "beneficiaryReady",
      "beneficiaryId",
      "verificationStatus",
      "verificationMethod",
      "bankOwnershipVerified",
      "ibanLastFour",
      "maskedIban",
      "beneficiaryVersion",
      "settlementHoldUntil",
      "beneficiaryPublicationReady",
    ] as const
    const commandSchemas = [
      {
        name: "validate",
        schema: validateServiceGigReadinessInputSchema,
        input: { expectedVersion: 1 },
      },
      {
        name: "submit",
        schema: submitServiceGigInputSchema,
        input: { expectedVersion: 1 },
      },
      {
        name: "pause",
        schema: pauseServiceGigInputSchema,
        input: { expectedVersion: 1 },
      },
      {
        name: "resume",
        schema: resumeServiceGigInputSchema,
        input: { expectedVersion: 1 },
      },
      {
        name: "start-replacement",
        schema: startServiceGigReplacementInputSchema,
        input: { expectedVersion: 1 },
      },
      {
        name: "withdraw",
        schema: withdrawServiceGigSubmissionInputSchema,
        input: { expectedVersion: 1, reasonCode: "owner-requested" },
      },
      {
        name: "archive",
        schema: archiveServiceGigInputSchema,
        input: { expectedVersion: 1, reasonCode: "owner-requested" },
      },
      {
        name: "migrate",
        schema: migrateServiceGigReleaseInputSchema,
        input: { expectedVersion: 1, target: "current-published" as const },
      },
    ] as const

    for (const field of beneficiaryFields) {
      for (const command of commandSchemas) {
        expect(
          command.schema.safeParse({
            ...command.input,
            [field]: "attacker-controlled",
          }).success,
          `${command.name}.${field}`
        ).toBe(false)
      }
      expect(
        createServiceGigDraftInputSchema.safeParse({
          content: withoutMedia(),
          [field]: "attacker-controlled",
        }).success,
        `create.${field}`
      ).toBe(false)
      expect(
        updateServiceGigDraftPatchSchema.safeParse({
          expectedVersion: 1,
          patch: { title: "Safe update" },
          [field]: "attacker-controlled",
        }).success,
        `update.${field}`
      ).toBe(false)
      expect(
        updateServiceGigDraftPatchSchema.safeParse({
          expectedVersion: 1,
          patch: { title: "Safe update", [field]: "attacker-controlled" },
        }).success,
        `patch.${field}`
      ).toBe(false)
    }
  })

  it("rejects numeric money and nested pricing-policy authority", () => {
    const content = withoutMedia()
    expect(
      createServiceGigDraftInputSchema.safeParse({
        content: {
          ...content,
          packages: [
            {
              ...content.packages[0],
              price: { amount: 1250, currency: "SAR" },
            },
          ],
        },
      }).success
    ).toBe(false)

    const policyFields = [
      "pricingPolicyVersion",
      "approvalStatus",
      "minorUnitExponent",
      "minimumMinor",
      "maximumMinor",
      "roundingRule",
      "scopedBounds",
      "iso4217MetadataVersion",
      "currencyCode",
      "allowZero",
      "allowNegative",
    ] as const
    for (const field of policyFields) {
      expect(
        createServiceGigDraftInputSchema.safeParse({
          content: {
            ...content,
            packages: [
              {
                ...content.packages[0],
                price: {
                  ...content.packages[0].price,
                  [field]: "attacker-controlled",
                },
              },
            ],
          },
        }).success,
        `packages.0.price.${field}`
      ).toBe(false)
      expect(
        createServiceGigDraftInputSchema.safeParse({
          content: {
            ...content,
            extras: [
              {
                ...content.extras[0],
                priceEffect: {
                  ...content.extras[0].priceEffect,
                  [field]: "attacker-controlled",
                },
              },
            ],
          },
        }).success,
        `extras.0.priceEffect.${field}`
      ).toBe(false)
    }
  })

  it("rejects nested unknown fields, empty patches, non-explicit versions, and release IDs", () => {
    const content = withoutMedia()
    expect(
      createServiceGigDraftInputSchema.safeParse({
        content: {
          ...content,
          packages: [{ ...content.packages[0], total: "1250" }],
        },
      }).success
    ).toBe(false)
    expect(
      updateServiceGigDraftPatchSchema.safeParse({
        expectedVersion: 1,
        patch: {},
      }).success
    ).toBe(false)
    expect(
      updateServiceGigDraftPatchSchema.safeParse({
        expectedVersion: Number.MAX_SAFE_INTEGER + 1,
        patch: { title: "Unsafe" },
      }).success
    ).toBe(false)
    expect(
      updateServiceGigDraftPatchSchema.safeParse({
        version: 1,
        patch: { title: "Unsafe" },
      }).success
    ).toBe(false)
    expect(
      migrateServiceGigReleaseInputSchema.safeParse({
        expectedVersion: 1,
        target: "service-gig-schema-test-v2",
      }).success
    ).toBe(false)
  })

  it("keeps create media empty/server-owned and permits only bounded pure media descriptors", () => {
    expect(
      createServiceGigDraftInputSchema.safeParse({
        content: { ...withoutMedia(), mediaUploadIds: ["upload-1"] },
      }).success
    ).toBe(false)
    expect(
      governedServiceMediaReferenceSchema.parse({
        uploadId: "upload-1",
        intendedPurpose: "service_media",
        displayOrder: 0,
        caption: "Homepage preview",
      })
    ).toBeDefined()
    for (const field of [
      "r2Key",
      "bucket",
      "signedUrl",
      "scannerResponse",
      "malwareStatus",
      "contentDecision",
      "ownershipVerified",
      "contentSha256",
      "accessClassification",
      "publicationId",
    ]) {
      expect(
        governedServiceMediaReferenceSchema.safeParse({
          uploadId: "upload-1",
          intendedPurpose: "service_media",
          displayOrder: 0,
          [field]: "forged",
        }).success,
        field
      ).toBe(false)
    }
  })
})
