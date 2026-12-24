import { createResolvedServiceGigValidationContext } from "@/lib/domain/services/gigs/validation-context"
import {
  SIGNED_INT64_MAX,
  type PricingPolicy,
} from "@/lib/domain/services/gigs/money"
import type { ContactContentPolicy } from "@/lib/domain/services/gigs/contact-policy"
import type {
  ResolvedReleaseRef,
  ResolvedServiceGigValidationContext,
  ServiceGigDraftContent,
} from "@/lib/domain/services/gigs/types"

const digest = "a".repeat(64)

function release(
  kind: ResolvedReleaseRef["kind"],
  id: string,
  status: ResolvedReleaseRef["status"] = "published"
): ResolvedReleaseRef {
  return { kind, id, version: "1.0.0", status, artifactSha256: digest }
}

export function createTestValidationContext(
  overrides: Partial<ResolvedServiceGigValidationContext> = {}
): ResolvedServiceGigValidationContext {
  return createResolvedServiceGigValidationContext({
    environment: "test",
    releaseAccess: "published-only",
    releaseUsage: "existing-draft",
    taxonomyRelease: release("service-taxonomy", "service-taxonomy-test-v1"),
    gigSchemaRelease: release(
      "service-gig-schema",
      "service-gig-schema-test-v1"
    ),
    briefSchemaRelease: release(
      "service-brief-schema",
      "service-brief-schema-test-v1"
    ),
    category: {
      key: "programming-tech.website-development",
      domain: "services",
      nodeType: "leaf",
      selectable: true,
      active: true,
    },
    skills: [
      {
        id: "web-development",
        active: true,
        categoryKeys: ["programming-tech.website-development"],
      },
      {
        id: "api-integration",
        active: true,
        categoryKeys: ["programming-tech.website-development"],
      },
    ],
    metadataDefinitions: [
      {
        key: "summary",
        type: "text",
        required: true,
        clientWritable: true,
        options: [],
        constraints: { minLength: 3, maxLength: 100 },
      },
      {
        key: "experience-years",
        type: "number",
        required: true,
        clientWritable: true,
        options: [],
        constraints: { min: 1, max: 50, integerOnly: true },
      },
      {
        key: "industry",
        type: "single-select",
        required: true,
        clientWritable: true,
        options: ["technology", "finance", "other"],
        constraints: { allowOtherText: true, otherTextMaxLen: 40 },
      },
      {
        key: "tools",
        type: "multi-select",
        required: false,
        clientWritable: true,
        options: ["react", "nextjs", "nodejs"],
        constraints: { maxSelections: 3 },
      },
      {
        key: "internal-risk",
        type: "boolean",
        required: false,
        clientWritable: false,
        options: [],
        constraints: {},
      },
    ],
    serviceType: {
      required: true,
      groupKey: "dev-scope",
      allowedValues: ["full-build", "bug-fix"],
    },
    packageFeatures: [
      {
        key: "source-files",
        type: "boolean",
        required: true,
        options: [],
      },
      {
        key: "pages",
        type: "number",
        required: true,
        options: [],
        min: 1,
        max: 100,
        integerOnly: true,
      },
    ],
    allowedExtras: [{ key: "priority-delivery", allowZeroEffect: false }],
    allowedUnitKeys: ["page"],
    buyerRequirements: [
      { key: "project-goals", required: true },
      { key: "brand-assets", required: false },
    ],
    contactPolicyVersion: "contact-test-v1",
    pricingPolicyVersion: "pricing-test-v1",
    retentionPolicyVersion: "retention-test-v1",
    ...overrides,
  })
}

export function createValidDraftContent(
  overrides: Partial<ServiceGigDraftContent> = {}
): ServiceGigDraftContent {
  return {
    contentLocale: "en",
    title: "Professional website development",
    description:
      "I will design and build a production-ready website with a clear information architecture, responsive layouts, accessible interactions, and maintainable source code for your team.",
    categoryKey: "programming-tech.website-development",
    selectedSkillIds: ["web-development", "api-integration"],
    serviceType: { groupKey: "dev-scope", valueKey: "full-build" },
    metadataValues: {
      summary: { kind: "text", value: "Modern accessible web delivery" },
      "experience-years": { kind: "integer", value: "8" },
      industry: { kind: "single", optionKey: "technology" },
      tools: { kind: "multi", optionKeys: ["react", "nextjs"] },
    },
    packageMode: "packages",
    packages: [
      {
        packageId: "package-basic",
        tierKey: "basic",
        title: "Starter website",
        description: "A focused responsive website implementation.",
        price: { amount: "1250", currency: "SAR" },
        deliveryDays: 7,
        revisions: { kind: "count", count: 2 },
        featureValues: {
          "source-files": { kind: "boolean", value: true },
          pages: { kind: "integer", value: "5" },
        },
      },
    ],
    extras: [
      {
        extraKey: "priority-delivery",
        priceEffect: { amount: "250", currency: "SAR" },
        additionalDeliveryDays: 0,
        displayOrder: 0,
      },
    ],
    buyerRequirementTemplate: {
      definitionKeys: ["project-goals", "brand-assets"],
      selectedKeys: ["project-goals"],
    },
    mediaUploadIds: [],
    ...overrides,
  }
}

export function createTestPricingPolicy(
  overrides: Partial<PricingPolicy> = {}
): PricingPolicy {
  return {
    version: "pricing-test-v1",
    iso4217MetadataVersion: "iso-4217-2026-01",
    approvalStatus: "approved",
    compatibleEnvironments: ["test"],
    roundingRule: "reject-inexact",
    currencies: [
      {
        currencyCode: "SAR",
        minorUnitExponent: 2,
        minimumMinor: BigInt(0),
        maximumMinor: SIGNED_INT64_MAX,
        allowZero: true,
        allowNegative: false,
      },
      {
        currencyCode: "JPY",
        minorUnitExponent: 0,
        minimumMinor: BigInt(0),
        maximumMinor: SIGNED_INT64_MAX,
        allowZero: true,
        allowNegative: false,
      },
    ],
    scopedBounds: [],
    ...overrides,
  }
}

export function createTestContactPolicy(
  overrides: Partial<ContactContentPolicy> = {}
): ContactContentPolicy {
  return {
    version: "contact-test-v1",
    approval: "test-only",
    maximumScannedCodePoints: 10_000,
    blockPhone: true,
    blockEmail: true,
    blockUrls: true,
    blockSocialHandles: true,
    blockMessagingHandles: true,
    blockPaymentRedirects: true,
    ...overrides,
  }
}
