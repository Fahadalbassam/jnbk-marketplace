import type {
  ServiceGigContentLocale,
  ServiceGigPackageMode,
} from "@/lib/domain/services/gigs/types"
import type { z } from "zod"
import type { ServiceFulfillmentMode } from "./service-fulfillment-v1"
import type {
  checkoutFeatureSchema,
  checkoutRequirementSchema,
  packageRevisionsSchema,
} from "./managed-checkout-v2"

export const PUBLIC_SERVICE_API_VERSION = "v1" as const
export const PUBLIC_SERVICE_CURSOR_SCHEMA_VERSION = 1 as const
export const PUBLIC_SERVICE_DEFAULT_LIMIT = 20 as const
export const PUBLIC_SERVICE_MAX_LIMIT = 50 as const

export type PublicServiceLocaleV1 = "en" | "ar-SA"

export type PublicServiceQueryModeV1 =
  "newest" | "category" | "skill" | "provider" | "price"

export type PublicServicePriceDirectionV1 = "asc" | "desc"

export const PUBLIC_SERVICE_LIST_ALLOWED_QUERY_KEYS = Object.freeze([
  "locale",
  "mode",
  "cursor",
  "limit",
  "categoryKey",
  "skillId",
  "providerHandle",
  "currency",
  "direction",
  "minPrice",
  "maxPrice",
] as const)

export type PublicServiceListQueryV1 = Readonly<
  | {
      locale: PublicServiceLocaleV1
      mode: "newest"
      cursor: string | null
      limit: number
    }
  | {
      locale: PublicServiceLocaleV1
      mode: "category"
      categoryKey: string
      cursor: string | null
      limit: number
    }
  | {
      locale: PublicServiceLocaleV1
      mode: "skill"
      skillId: string
      cursor: string | null
      limit: number
    }
  | {
      locale: PublicServiceLocaleV1
      mode: "provider"
      providerHandle: string
      cursor: string | null
      limit: number
    }
  | {
      locale: PublicServiceLocaleV1
      mode: "price"
      currency: string
      direction: PublicServicePriceDirectionV1
      minPrice: bigint | null
      maxPrice: bigint | null
      cursor: string | null
      limit: number
    }
>

export type PublicServiceProviderSummaryV1 = Readonly<{
  publicHandle: string
  displayName: string
  avatarUrl: null
}>

export type PublicServiceMoneyV1 = Readonly<{
  amount: string
  currency: string
}>

export type PublicServicePackageV1 = Readonly<{
  packageId: string
  tierKey: string
  title: string
  description: string
  price: PublicServiceMoneyV1
  deliveryDays: number
  revisions?: z.infer<typeof packageRevisionsSchema>
  features?: readonly z.infer<typeof checkoutFeatureSchema>[]
}>

export type PublicServiceExtraV1 = Readonly<{
  extraKey: string
  priceEffect: PublicServiceMoneyV1
  additionalDeliveryDays: number
  displayOrder?: number
  labels?: Readonly<{ en: string; ar: string }> | null
}>

export type PublicServiceBuyerRequirementTemplateV1 = Readonly<{
  definitionKeys: readonly string[]
  selectedKeys: readonly string[]
}>

export const PUBLIC_SERVICE_MEDIA_VARIANTS = Object.freeze([
  "thumbnail",
  "preview",
  "primary",
] as const)

export type PublicServiceMediaVariantV1 =
  (typeof PUBLIC_SERVICE_MEDIA_VARIANTS)[number]

export type PublicServiceMediaItemV1 = Readonly<{
  kind: "image"
  altText: string | null
  deliveryUrl: string
}>

export type ServicePublicCardV1 = Readonly<{
  serviceId: string
  publicationRevision: number
  title: string
  summary: string | null
  categoryKey: string
  skillLabels: readonly string[]
  packageMode: ServiceGigPackageMode
  startingPrice: PublicServiceMoneyV1
  currency: string
  publishedAt: string
  provider: PublicServiceProviderSummaryV1
  media: readonly PublicServiceMediaItemV1[]
  publishedRevision: number
}>

export type ServicePublicDetailV1 = Readonly<
  ServicePublicCardV1 & {
    description: string
    fulfillmentMode?: ServiceFulfillmentMode | null
    sourceToken?: string
    requirements?: readonly z.infer<typeof checkoutRequirementSchema>[]
    packages: readonly PublicServicePackageV1[]
    extras: readonly PublicServiceExtraV1[]
    metadata: Readonly<
      Record<string, string | number | boolean | readonly string[]>
    >
    serviceType: Readonly<{ groupKey: string; valueKey: string }> | null
    deliveryMode: "remote" | "on_site" | "hybrid" | null
    buyerRequirementTemplate: PublicServiceBuyerRequirementTemplateV1 | null
  }
>

const FORBIDDEN_PUBLIC_SERVICE_DTO_KEYS = [
  "_id",
  "ownerUserId",
  "providerProfileId",
  "providerId",
  "userId",
  "auth0Subject",
  "email",
  "phone",
  "iban",
  "beneficiary",
  "agreement",
  "capability",
  "restriction",
  "retention",
  "uploadId",
  "derivativeId",
  "approvedDerivativeId",
  "storageKey",
  "objectKey",
  "bucket",
  "objectVersion",
  "publicMediaRef",
  "mediaRef",
  "snapshot",
  "normalizedMoney",
  "evidence",
  "audit",
  "scanId",
  "scanJobId",
] as const

const PUBLIC_SERVICE_MEDIA_ITEM_KEYS = Object.freeze([
  "kind",
  "altText",
  "deliveryUrl",
] as const)

const PUBLIC_SERVICE_MEDIA_DELIVERY_PATH =
  /^\/api\/v1\/services\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/media\/[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]\?variant=(?:thumbnail|preview|primary)$/u

function assertNoForbiddenKeys(
  value: unknown,
  path: string,
  visited: WeakSet<object> = new WeakSet()
): void {
  if (typeof value !== "object" || value === null) return
  if (visited.has(value)) return
  visited.add(value)
  for (const [key, nested] of Object.entries(value)) {
    if (
      FORBIDDEN_PUBLIC_SERVICE_DTO_KEYS.includes(
        key as (typeof FORBIDDEN_PUBLIC_SERVICE_DTO_KEYS)[number]
      )
    ) {
      throw new TypeError(`Forbidden public Service DTO field: ${path}.${key}`)
    }
    assertNoForbiddenKeys(nested, `${path}.${key}`, visited)
  }
}

function assertPublicServiceMediaItem(
  item: PublicServiceMediaItemV1,
  path: string
): void {
  assertNoForbiddenKeys(item, path)
  if (item.kind !== "image") {
    throw new TypeError(`${path}.kind must be image`)
  }
  if (item.altText !== null && typeof item.altText !== "string") {
    throw new TypeError(`${path}.altText must be string or null`)
  }
  if (
    typeof item.deliveryUrl !== "string" ||
    !PUBLIC_SERVICE_MEDIA_DELIVERY_PATH.test(item.deliveryUrl)
  ) {
    throw new TypeError(
      `${path}.deliveryUrl must be a same-origin delivery route`
    )
  }
  for (const key of Object.keys(item)) {
    if (
      !PUBLIC_SERVICE_MEDIA_ITEM_KEYS.includes(
        key as (typeof PUBLIC_SERVICE_MEDIA_ITEM_KEYS)[number]
      )
    ) {
      throw new TypeError(
        `Forbidden public Service media field: ${path}.${key}`
      )
    }
  }
}

export function assertServicePublicCardDtoPrivacy(
  dto: ServicePublicCardV1
): void {
  assertNoForbiddenKeys(dto, "card")
  if (dto.media.length > 1) {
    throw new TypeError(
      "Public Service card media must contain at most one item"
    )
  }
  dto.media.forEach((item, index) =>
    assertPublicServiceMediaItem(item, `card.media[${index}]`)
  )
}

export function assertServicePublicDetailDtoPrivacy(
  dto: ServicePublicDetailV1
): void {
  assertServicePublicCardDtoPrivacy(dto)
  assertNoForbiddenKeys(dto, "detail")
}

export function mapContentLocaleToQueryLocale(
  contentLocale: ServiceGigContentLocale
): PublicServiceLocaleV1 {
  return contentLocale === "ar" ? "ar-SA" : "en"
}
