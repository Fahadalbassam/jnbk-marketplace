import { isDeepStrictEqual } from "node:util"
import { z } from "zod"
import {
  offerHashSchema,
  offerIdSchema,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  publishedCheckoutTermsSchema,
  publishedCheckoutTermsV2Schema,
  selectionKeySchema,
  type PublicationSelectionV1,
  type PublishedCheckoutTermsV1,
  type PublishedCheckoutTermsV2,
} from "@/lib/contracts/services/managed-checkout-v2"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { JNBK_JSON_CANONICALIZATION_VERSION } from "@/lib/domain/services/gigs/canonical-json"
import {
  parseServiceMoney,
  SIGNED_INT64_MAX,
} from "@/lib/domain/services/gigs/money"
import {
  findServicePricingPolicy,
  servicePackagePricingReferenceKind,
} from "@/lib/domain/services/gigs/pricing-policy"
import type { ServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/types"
import {
  checkoutReleaseSetSchema,
  type PublicationCheckoutPolicy,
} from "./policy"
import { serviceFulfillmentSnapshotV1Schema } from "@/lib/contracts/services/service-fulfillment-v1"
import {
  buildServiceFulfillmentSnapshot,
  evaluateFulfillmentReadiness,
} from "@/lib/domain/services/fulfillment/fulfillment"

export class CheckoutSelectionError extends Error {
  constructor(
    readonly code:
      | "VALIDATION_FAILED"
      | "VERSION_CONFLICT"
      | "POLICY_UNAVAILABLE"
      | "FULFILLMENT_UNAVAILABLE"
  ) {
    super(code)
  }
}
export function publicationSourceToken(
  source: ServiceGigImmutableSnapshotV2
): string {
  return hashCanonicalJson({
    serviceId: source.snapshot.serviceId,
    publicationId: source.snapshot.publicationId,
    revision: source.snapshot.revision,
    publicationHash: source.publicationSnapshotHash,
  })
}
export function checkoutReleaseSet(source: ServiceGigImmutableSnapshotV2) {
  return checkoutReleaseSetSchema.parse(
    Object.fromEntries(
      Object.entries(source.snapshot.releaseAuthority).map(
        ([key, { id, version, artifactSha256 }]) => [
          key,
          { id, version, artifactSha256 },
        ]
      )
    )
  )
}
/** Only frozen selected definitions and labels; never requirement answers. */
export function publishedRequirements(source: ServiceGigImmutableSnapshotV2) {
  const { content, resolvedSchemaSnapshot: schema } = source.snapshot
  return schema.buyerRequirements
    .filter((d) =>
      content.buyerRequirementTemplate.selectedKeys.includes(d.key)
    )
    .map((d) => ({
      key: d.key,
      required: d.required,
      labels:
        schema.presentation.buyerRequirements.find((l) => l.key === d.key)
          ?.labels ?? null,
    }))
}
export function publishedFeatures(
  source: ServiceGigImmutableSnapshotV2,
  packageId: string
) {
  const pkg = source.snapshot.content.packages.find(
    (p) => p.packageId === packageId
  )
  if (!pkg) throw new CheckoutSelectionError("VALIDATION_FAILED")
  return Object.entries(pkg.featureValues).map(([key, value]) => ({
    key,
    value,
    labels:
      source.snapshot.resolvedSchemaSnapshot.presentation.packageFeatures.find(
        (l) => l.key === key
      )?.labels ?? null,
  }))
}
export function preparePublicationTerms(
  source: ServiceGigImmutableSnapshotV2,
  selection: PublicationSelectionV1,
  policy: PublicationCheckoutPolicy,
  environment: "test" | "development" | "production"
): PublishedCheckoutTermsV1 {
  const terms = modelPublicationTerms(source, selection, policy, environment)
  if (
    evaluateFulfillmentReadiness({
      mode: terms.fulfillmentMode,
      policyAvailable: true,
      sourceCurrent: true,
      providerAvailable: true,
    }) !== "READY"
  )
    throw new CheckoutSelectionError("FULFILLMENT_UNAVAILABLE")
  return publishedCheckoutTermsSchema.parse(terms)
}

/** Models commercial facts without authorizing checkout execution. */
export function modelPublicationTerms(
  source: ServiceGigImmutableSnapshotV2,
  selection: PublicationSelectionV1,
  policy: PublicationCheckoutPolicy,
  environment: "test" | "development" | "production"
): PublishedCheckoutTermsV2 {
  if (
    selection.serviceId !== source.snapshot.serviceId ||
    selection.sourceToken !== publicationSourceToken(source)
  )
    throw new CheckoutSelectionError("VERSION_CONFLICT")
  const {
    content,
    resolvedSchemaSnapshot: schema,
    releaseAuthority,
  } = source.snapshot
  if (content.packageMode === "fixed-unit")
    throw new CheckoutSelectionError("FULFILLMENT_UNAVAILABLE")
  if (
    content.packages.length < 1 ||
    content.packages.length > 3 ||
    new Set(content.packages.map((p) => p.packageId)).size !==
      content.packages.length ||
    (content.packageMode === "fixed" &&
      (content.packages.length !== 1 ||
        content.packages[0].tierKey !== "fixed")) ||
    (content.packageMode === "packages" &&
      content.packages.some(
        (p) => !["basic", "standard", "premium"].includes(p.tierKey)
      ))
  )
    throw new CheckoutSelectionError("VALIDATION_FAILED")
  const pkg = content.packages.find((p) => p.packageId === selection.packageId)
  if (!pkg || pkg.unit) throw new CheckoutSelectionError("VALIDATION_FAILED")
  const rules = policy.rules.filter(
    (r) =>
      r.categoryKey === content.categoryKey &&
      r.gigSchema.id === releaseAuthority.gigSchema.id &&
      r.gigSchema.version === releaseAuthority.gigSchema.version &&
      r.gigSchema.artifactSha256 ===
        releaseAuthority.gigSchema.artifactSha256 &&
      isDeepStrictEqual(r.releaseSet, checkoutReleaseSet(source)) &&
      isDeepStrictEqual(r.serviceType, content.serviceType) &&
      (!content.fulfillmentIntent ||
        r.fulfillmentMode === content.fulfillmentIntent.mode) &&
      r.packageModes.includes(content.packageMode as "fixed" | "packages")
  )
  if (rules.length !== 1) throw new CheckoutSelectionError("POLICY_UNAVAILABLE")
  const rule = rules[0]
  // Historical publications have no authored intent. Preserve their exact P5E
  // DIGITAL policy mapping; never use it to infer a new non-DIGITAL intent.
  const mode = content.fulfillmentIntent?.mode ?? rule.fulfillmentMode
  if (
    (!content.fulfillmentIntent && mode !== "DIGITAL") ||
    mode !== rule.fulfillmentMode
  )
    throw new CheckoutSelectionError("FULFILLMENT_UNAVAILABLE")
  if (
    new Set(selection.extraKeys).size !== selection.extraKeys.length ||
    selection.extraKeys.length > rule.maximumSelectedExtras ||
    rule.forbiddenCombinations.some((keys) =>
      keys.every((k) => selection.extraKeys.includes(k))
    )
  )
    throw new CheckoutSelectionError("VALIDATION_FAILED")
  const pricing = findServicePricingPolicy(schema.pricingPolicyVersion)
  if (
    !pricing ||
    source.snapshot.policyAuthority.pricingPolicyVersion !== pricing.version
  )
    throw new CheckoutSelectionError("POLICY_UNAVAILABLE")
  const money = (
    reference: { amount: string; currency: string },
    extra: boolean,
    allowZero = false
  ) => {
    const parsed = parseServiceMoney(reference, pricing, {
      environment,
      requirement: allowZero ? "non-negative" : "positive",
      expectedPolicyVersion: schema.pricingPolicyVersion,
      scope: {
        referenceKind: extra
          ? "paid-extra"
          : servicePackagePricingReferenceKind(content.packageMode),
        command: "submit-publication",
        categoryKey: schema.category.key,
        providerProfileId: source.snapshot.providerProfileId,
      },
    })
    if (
      !parsed.ok ||
      parsed.value.currencyCode !== policy.currencyCode ||
      parsed.value.minorUnitExponent !== policy.minorUnitExponent
    )
      throw new CheckoutSelectionError("VALIDATION_FAILED")
    return {
      ...parsed.value,
      currencyCode: "SAR" as const,
      minorUnitExponent: 2 as const,
      amountMinor: parsed.value.amountMinor.toString(),
    }
  }
  const base = money(pkg.price, false)
  const extras = selection.extraKeys
    .map((key) => {
      const authored = content.extras.find((e) => e.extraKey === key)
      const definition = schema.allowedExtras.find((e) => e.key === key)
      const permitted = rule.extras.find((e) => e.key === key)
      if (
        !authored ||
        !definition ||
        !permitted ||
        !permitted.tiers.includes(
          pkg.tierKey as "fixed" | "basic" | "standard" | "premium"
        )
      )
        throw new CheckoutSelectionError("VALIDATION_FAILED")
      return {
        extraKey: key,
        labels:
          schema.presentation.extras.find((l) => l.key === key)?.labels ?? null,
        priceEffect: money(
          authored.priceEffect,
          true,
          definition.allowZeroEffect && permitted.allowZeroEffect
        ),
        additionalDeliveryDays: authored.additionalDeliveryDays,
        displayOrder: authored.displayOrder,
      }
    })
    .sort(
      (a, b) =>
        a.displayOrder - b.displayOrder || a.extraKey.localeCompare(b.extraKey)
    )
  let subtotal = BigInt(base.amountMinor),
    days = pkg.deliveryDays
  for (const extra of extras) {
    subtotal += BigInt(extra.priceEffect.amountMinor)
    if (
      !Number.isSafeInteger(extra.additionalDeliveryDays) ||
      extra.additionalDeliveryDays < 0
    )
      throw new CheckoutSelectionError("VALIDATION_FAILED")
    days += extra.additionalDeliveryDays
  }
  if (
    subtotal <= BigInt(0) ||
    subtotal > SIGNED_INT64_MAX ||
    subtotal < BigInt(policy.minimumSubtotalMinor) ||
    subtotal > BigInt(policy.maximumSubtotalMinor) ||
    !Number.isSafeInteger(days) ||
    days > rule.maximumEstimatedWorkDays
  )
    throw new CheckoutSelectionError("VALIDATION_FAILED")
  return publishedCheckoutTermsV2Schema.parse({
    kind: content.packageMode,
    package: {
      packageId: pkg.packageId,
      tierKey: pkg.tierKey,
      title: pkg.title,
      description: pkg.description,
      price: base,
      deliveryDays: pkg.deliveryDays,
      revisions: pkg.revisions,
      features: publishedFeatures(source, pkg.packageId),
    },
    extras,
    subtotal: { ...base, amountMinor: subtotal.toString() },
    fulfillmentMode: mode,
    delivery: {
      rule: rule.deliveryRule,
      estimatedWorkDays: days,
      estimateMeaning: "ESTIMATED_WORK_DURATION_NOT_START_DATE",
    },
    requirements: publishedRequirements(source),
  })
}
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const publicationCheckoutSnapshotSchema = z
  .object({
    schemaVersion: z.literal(2),
    canonicalizationVersion: z.literal(JNBK_JSON_CANONICALIZATION_VERSION),
    sourceKind: z.literal("publication"),
    binding: z
      .object({
        clientUserId: offerIdSchema,
        providerUserId: offerIdSchema,
        providerProfileId: offerIdSchema,
        serviceId: offerIdSchema,
        publicationId: offerIdSchema,
        publicationRevision: version,
        publicationHash: offerHashSchema,
        sourceToken: offerHashSchema,
        sourceTitle: z.string().min(1).max(5000),
        providerDisplayName: z.string().min(1).max(500),
      })
      .strict(),
    terms: publishedCheckoutTermsSchema,
    provenance: z
      .object({
        sourceSchemaVersion: z.literal(2),
        resolvedSchemaHash: offerHashSchema,
        releaseSet: checkoutReleaseSetSchema,
        sourcePolicyVersions: z
          .object({
            pricingPolicyVersion: selectionKeySchema,
            contactPolicyVersion: selectionKeySchema,
            publicationPolicyVersion: selectionKeySchema,
            retentionPolicyVersion: selectionKeySchema,
          })
          .strict(),
        gigSchemaId: selectionKeySchema,
        gigSchemaVersion: selectionKeySchema,
        gigSchemaArtifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
        bundleId: selectionKeySchema,
        bundleVersion: selectionKeySchema,
        bundleArtifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
        sourcePricingPolicyVersion: selectionKeySchema,
        checkoutPolicyVersion: selectionKeySchema,
        retentionPolicyVersion: selectionKeySchema,
      })
      .strict(),
    frozenAt: z.iso.datetime(),
  })
  .strict()
export const publicationCheckoutSnapshotV3Schema =
  publicationCheckoutSnapshotSchema
    .extend({
      schemaVersion: z.literal(3),
      terms: publishedCheckoutTermsV2Schema,
      fulfillment: serviceFulfillmentSnapshotV1Schema,
    })
    .strict()
export const persistedPublicationCheckoutSnapshotSchema = z.discriminatedUnion(
  "schemaVersion",
  [publicationCheckoutSnapshotSchema, publicationCheckoutSnapshotV3Schema]
)
export type PublicationCheckoutSnapshot = z.infer<
  typeof persistedPublicationCheckoutSnapshotSchema
>

export function publicationFulfillmentSnapshot(
  source: ServiceGigImmutableSnapshotV2,
  terms: PublishedCheckoutTermsV2
) {
  return buildServiceFulfillmentSnapshot({
    mode: terms.fulfillmentMode,
    estimatedWorkDays: terms.delivery.estimatedWorkDays,
    commercialSource: {
      kind: "publication",
      serviceId: source.snapshot.serviceId,
      publicationId: source.snapshot.publicationId,
      publicationRevision: source.snapshot.revision,
      publicationHash: source.publicationSnapshotHash,
      packageId: terms.package.packageId,
      modeAuthority: source.snapshot.content.fulfillmentIntent
        ? "service_intent_v1"
        : "legacy_checkout_policy_v1",
    },
  })
}
