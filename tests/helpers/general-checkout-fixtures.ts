import { randomUUID } from "node:crypto"
import type { ServiceFulfillmentMode } from "@/lib/contracts/services/service-fulfillment-v1"
import { createServicePublicationRecordV2 } from "@/tests/unit/db/service-gig-test-fixtures"
import { createServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  servicePackagePricingReferenceKind,
} from "@/lib/domain/services/gigs/pricing-policy"
import { parseServiceMoney } from "@/lib/domain/services/gigs/money"
import type {
  ServiceGigImmutableSnapshotV2,
  ServiceGigPackage,
  ServiceGigPackageMode,
} from "@/lib/domain/services/gigs/types"
import type { PublicationCheckoutPolicy } from "@/lib/domain/services/checkout/policy"
import {
  publicationSourceToken,
  checkoutReleaseSet,
} from "@/lib/domain/services/checkout/publication-selection"

export function checkoutPublication(
  options: {
    mode?: ServiceGigPackageMode
    count?: 1 | 2 | 3
    serviceId?: string
    publicationId?: string
    revision?: number
    prefix?: string
    fulfillmentMode?: ServiceFulfillmentMode
  } = {}
) {
  const original = createServicePublicationRecordV2(),
    base = original.snapshot.snapshot
  const mode = options.mode ?? "fixed",
    prefix = options.prefix ?? "p5e"
  const packages: ServiceGigPackage[] = Array.from(
    { length: mode === "packages" ? (options.count ?? 3) : 1 },
    (_, i) => ({
      ...base.content.packages[0],
      packageId: `${prefix}-package-${i + 1}`,
      tierKey:
        mode === "fixed"
          ? "fixed"
          : mode === "fixed-unit"
            ? "unit"
            : (["basic", "standard", "premium"][i] as
                "basic" | "standard" | "premium"),
      title: ["Starter website", "Business website", "Complete website"][i],
      description: [
        "One responsive page with source files.",
        "Five responsive pages with source files.",
        "Ten responsive pages and extended content setup.",
      ][i],
      price: { amount: ["1000.5", "2000.75", "3000.25"][i], currency: "SAR" },
      deliveryDays: 5 + i * 2,
      revisions:
        i === 0 ? { kind: "not_included" } : { kind: "count", count: i - 1 },
      featureValues: {
        "source-files": { kind: "boolean", value: true },
        pages: { kind: "integer", value: ["1", "5", "10"][i] },
      },
      ...(mode === "fixed-unit"
        ? { unit: { unitKey: "page", minimumQuantity: 1, maximumQuantity: 5 } }
        : {}),
    })
  )
  const extras = [
    {
      extraKey: `${prefix}-content-setup`,
      priceEffect: { amount: "100.25", currency: "SAR" },
      additionalDeliveryDays: 2,
      displayOrder: 0,
    },
    {
      extraKey: `${prefix}-source-guide`,
      priceEffect: { amount: "200.5", currency: "SAR" },
      additionalDeliveryDays: 3,
      displayOrder: 1,
    },
  ]
  const schema = {
    ...base.resolvedSchemaSnapshot,
    pricingPolicyVersion: CURRENT_SERVICE_PRICING_POLICY.version,
    allowedExtras: extras.map((e) => ({
      key: e.extraKey,
      allowZeroEffect: false,
    })),
    presentation: {
      ...base.resolvedSchemaSnapshot.presentation,
      packageFeatures: [
        {
          key: "source-files",
          labels: { en: "Source files", ar: "ملفات المصدر" },
        },
        { key: "pages", labels: { en: "Pages", ar: "الصفحات" } },
      ],
      extras: [
        {
          key: extras[0].extraKey,
          labels: { en: "Content setup", ar: "إعداد المحتوى" },
        },
        {
          key: extras[1].extraKey,
          labels: { en: "Source guide", ar: "دليل المصدر" },
        },
      ],
      buyerRequirements: [
        {
          key: "project-goals",
          labels: { en: "Project goals", ar: "أهداف المشروع" },
        },
        {
          key: "brand-assets",
          labels: { en: "Brand assets", ar: "مواد الهوية" },
        },
      ],
    },
  }
  const content = {
    ...base.content,
    ...(options.fulfillmentMode
      ? {
          fulfillmentIntent: {
            schemaVersion: 1 as const,
            mode: options.fulfillmentMode,
          },
        }
      : {}),
    packageMode: mode,
    packages,
    extras,
    buyerRequirementTemplate: {
      definitionKeys: ["project-goals", "brand-assets"],
      selectedKeys: ["project-goals", "brand-assets"],
    },
  }
  const normalizedMoney = [
    ...packages.map((p) => ({
      reference: p.price,
      kind: servicePackagePricingReferenceKind(mode),
    })),
    ...extras.map((e) => ({
      reference: e.priceEffect,
      kind: "paid-extra" as const,
    })),
  ].map((item) => {
    const money = parseServiceMoney(
      item.reference,
      CURRENT_SERVICE_PRICING_POLICY,
      {
        environment: "test",
        requirement: "positive",
        scope: { referenceKind: item.kind },
      }
    )
    if (!money.ok) throw new Error("Invalid synthetic reference")
    return { ...money.value, amountMinor: money.value.amountMinor.toString() }
  })
  const input = {
    ...base,
    serviceId: options.serviceId ?? base.serviceId,
    publicationId: options.publicationId ?? base.publicationId,
    revision: options.revision ?? base.revision,
    content,
    resolvedSchemaSnapshot: schema,
    normalizedMoney,
    startingPrice: normalizedMoney[0],
    policyAuthority: {
      ...base.policyAuthority,
      pricingPolicyVersion: CURRENT_SERVICE_PRICING_POLICY.version,
    },
  }
  const snapshot = createServiceGigImmutableSnapshotV2(input, {
    environment: "test",
    pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
    pricingScope: {
      categoryKey: schema.category.key,
      providerProfileId: input.providerProfileId,
    },
    releaseAuthority: input.releaseAuthority,
    policyAuthority: input.policyAuthority,
  })
  return {
    ...original,
    serviceId: input.serviceId,
    publicationId: input.publicationId,
    revision: input.revision,
    snapshot,
  }
}
export function syntheticCheckoutPolicy(
  source: ServiceGigImmutableSnapshotV2,
  now = new Date()
): PublicationCheckoutPolicy {
  return {
    version: "synthetic-test-publication-checkout-v1",
    approval: "synthetic_test_only",
    environment: "test",
    validFrom: new Date(now.getTime() - 60000).toISOString(),
    validUntil: new Date(now.getTime() + 86400000).toISOString(),
    currencyCode: "SAR",
    minorUnitExponent: 2,
    minimumSubtotalMinor: "1",
    maximumSubtotalMinor: "100000000",
    checkoutLifetimeMs: 86400000,
    retention: {
      version: "synthetic-test-checkout-retention-v1",
      checkoutMs: 90 * 86400000,
      auditMs: 90 * 86400000,
      idempotencyMs: 30 * 86400000,
    },
    rules: [
      {
        categoryKey: source.snapshot.resolvedSchemaSnapshot.category.key,
        releaseSet: checkoutReleaseSet(source),
        gigSchema: {
          id: source.snapshot.releaseAuthority.gigSchema.id,
          version: source.snapshot.releaseAuthority.gigSchema.version,
          artifactSha256:
            source.snapshot.releaseAuthority.gigSchema.artifactSha256,
        },
        serviceType: source.snapshot.content.serviceType,
        packageModes: ["fixed", "packages"],
        fulfillmentMode:
          source.snapshot.content.fulfillmentIntent?.mode ?? "DIGITAL",
        deliveryRule: "base_plus_selected_extra_days",
        maximumEstimatedWorkDays: 365,
        maximumSelectedExtras: 2,
        extras: source.snapshot.content.extras.map((e) => ({
          key: e.extraKey,
          tiers: ["fixed", "basic", "standard", "premium"],
          allowZeroEffect: false,
        })),
        forbiddenCombinations: [],
      },
    ],
  }
}
export function checkoutSelection(
  source: ServiceGigImmutableSnapshotV2,
  packageIndex = 0,
  extras = true
) {
  return {
    serviceId: source.snapshot.serviceId,
    sourceToken: publicationSourceToken(source),
    packageId: source.snapshot.content.packages[packageIndex].packageId,
    extraKeys: extras
      ? source.snapshot.content.extras.map((e) => e.extraKey).sort()
      : [],
  }
}
export function checkoutRequest(
  source: ServiceGigImmutableSnapshotV2,
  packageIndex = 0,
  extras = true
) {
  return {
    ...checkoutSelection(source, packageIndex, extras),
    intentId: randomUUID(),
  }
}
