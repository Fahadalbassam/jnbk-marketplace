import type {
  PublicServiceLocaleV1,
  PublicServiceProviderSummaryV1,
  ServicePublicCardV1,
  ServicePublicDetailV1,
} from "@/lib/contracts/services/public-service-v1"
import {
  assertServicePublicCardDtoPrivacy,
  assertServicePublicDetailDtoPrivacy,
} from "@/lib/contracts/services/public-service-v1"
import { formatServiceMoney } from "@/lib/domain/services/gigs/money"
import {
  projectPublicServiceCardMedia,
  projectPublicServiceDetailMedia,
} from "@/lib/domain/services/gigs/public-media-projection"
import type { PublicServicePublicationBinding } from "@/lib/domain/services/gigs/public-read-eligibility"
import type {
  MetadataValue,
  ServiceGigImmutableSnapshotV2,
} from "@/lib/domain/services/gigs/types"
import {
  publicationSourceToken,
  publishedFeatures,
  publishedRequirements,
} from "@/lib/domain/services/checkout/publication-selection"
import { checkoutFeatureSchema } from "@/lib/contracts/services/managed-checkout-v2"

function resolveSkillLabels(
  snapshot: ServiceGigImmutableSnapshotV2,
  locale: PublicServiceLocaleV1
): readonly string[] {
  const presentation = snapshot.snapshot.resolvedSchemaSnapshot.presentation
  const selected = new Set(snapshot.snapshot.content.selectedSkillIds)
  return Object.freeze(
    presentation.skills
      .filter((skill) => selected.has(skill.key))
      .map((skill) => (locale === "ar-SA" ? skill.labels.ar : skill.labels.en))
  )
}

function projectProviderSummary(
  snapshot: ServiceGigImmutableSnapshotV2
): PublicServiceProviderSummaryV1 {
  const frozen = snapshot.snapshot.providerPublicSnapshot
  return Object.freeze({
    publicHandle: frozen.publicHandle,
    displayName: frozen.displayLabel,
    avatarUrl: null,
  })
}

function projectMetadataValue(
  value: MetadataValue
): string | number | boolean | readonly string[] {
  switch (value.kind) {
    case "text":
      return value.value
    case "integer":
      return Number(value.value)
    case "boolean":
      return value.value
    case "single":
      return value.optionKey
    case "multi":
      return Object.freeze([...value.optionKeys])
    default:
      throw new TypeError("Unsupported metadata value")
  }
}

function projectPublicMetadata(
  snapshot: ServiceGigImmutableSnapshotV2
): Readonly<Record<string, string | number | boolean | readonly string[]>> {
  const allowlisted = new Set(
    snapshot.snapshot.resolvedSchemaSnapshot.metadataDefinitions
      .filter((field) => field.clientWritable)
      .map((field) => field.key)
  )
  const output: Record<string, string | number | boolean | readonly string[]> =
    {}
  for (const [key, value] of Object.entries(
    snapshot.snapshot.content.metadataValues
  )) {
    if (!allowlisted.has(key)) continue
    output[key] = projectMetadataValue(value)
  }
  return Object.freeze(output)
}

export function projectServicePublicCard(
  binding: PublicServicePublicationBinding,
  publishedAt: Date,
  locale: PublicServiceLocaleV1,
  appOrigin: string
): ServicePublicCardV1 {
  const { snapshot } = binding
  const content = snapshot.snapshot.content
  const startingPrice = formatServiceMoney({
    ...snapshot.snapshot.startingPrice,
    amountMinor: BigInt(snapshot.snapshot.startingPrice.amountMinor),
  })
  const dto = Object.freeze({
    serviceId: binding.serviceId,
    publicationRevision: snapshot.snapshot.revision,
    title: content.title,
    summary: content.description.slice(0, 160) || null,
    categoryKey:
      content.categoryKey ??
      snapshot.snapshot.resolvedSchemaSnapshot.category.key,
    skillLabels: resolveSkillLabels(snapshot, locale),
    packageMode: content.packageMode,
    startingPrice: Object.freeze({
      amount: startingPrice.amount,
      currency: startingPrice.currency,
    }),
    currency: startingPrice.currency,
    publishedAt: publishedAt.toISOString(),
    provider: projectProviderSummary(snapshot),
    media: projectPublicServiceCardMedia(
      binding.serviceId,
      appOrigin,
      snapshot.snapshot.orderedMedia
    ),
    publishedRevision: snapshot.snapshot.revision,
  })
  assertServicePublicCardDtoPrivacy(dto)
  return dto
}

export function projectServicePublicDetail(
  binding: PublicServicePublicationBinding,
  publishedAt: Date,
  locale: PublicServiceLocaleV1,
  appOrigin: string
): ServicePublicDetailV1 {
  const card = projectServicePublicCard(binding, publishedAt, locale, appOrigin)
  const content = binding.snapshot.snapshot.content
  const detail = Object.freeze({
    ...card,
    description: content.description,
    fulfillmentMode: content.fulfillmentIntent?.mode ?? null,
    sourceToken: publicationSourceToken(binding.snapshot),
    requirements: publishedRequirements(binding.snapshot),
    packages: Object.freeze(
      content.packages.map((pkg) =>
        Object.freeze({
          packageId: pkg.packageId,
          tierKey: pkg.tierKey,
          title: pkg.title,
          description: pkg.description,
          price: Object.freeze({
            amount: pkg.price.amount,
            currency: pkg.price.currency,
          }),
          deliveryDays: pkg.deliveryDays,
          revisions: pkg.revisions,
          features: publishedFeatures(binding.snapshot, pkg.packageId).map(
            (value) => checkoutFeatureSchema.parse(value)
          ),
        })
      )
    ),
    extras: Object.freeze(
      content.extras.map((extra) =>
        Object.freeze({
          extraKey: extra.extraKey,
          priceEffect: Object.freeze({
            amount: extra.priceEffect.amount,
            currency: extra.priceEffect.currency,
          }),
          additionalDeliveryDays: extra.additionalDeliveryDays,
          displayOrder: extra.displayOrder,
          labels:
            binding.snapshot.snapshot.resolvedSchemaSnapshot.presentation.extras.find(
              (label) => label.key === extra.extraKey
            )?.labels ?? null,
        })
      )
    ),
    metadata: projectPublicMetadata(binding.snapshot),
    serviceType: content.serviceType
      ? Object.freeze({
          groupKey: content.serviceType.groupKey,
          valueKey: content.serviceType.valueKey,
        })
      : null,
    deliveryMode: null,
    buyerRequirementTemplate: content.buyerRequirementTemplate
      ? Object.freeze({
          definitionKeys: Object.freeze([
            ...content.buyerRequirementTemplate.definitionKeys,
          ]),
          selectedKeys: Object.freeze([
            ...content.buyerRequirementTemplate.selectedKeys,
          ]),
        })
      : null,
    media: projectPublicServiceDetailMedia(
      binding.serviceId,
      appOrigin,
      binding.snapshot.snapshot.orderedMedia
    ),
  })
  assertServicePublicDetailDtoPrivacy(detail)
  return detail
}
