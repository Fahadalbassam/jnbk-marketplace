import type {
  PublicServiceMediaItemV1,
  PublicServiceMediaVariantV1,
} from "@/lib/contracts/services/public-service-v1"
import type { ServiceGigPublicationMediaFreezeV2 } from "@/lib/domain/services/gigs/types"

const ALLOWED_WEBP_MIME = "image/webp" as const

const TARGET_VARIANT_BY_PUBLIC_VARIANT: Readonly<
  Record<PublicServiceMediaVariantV1, "THUMBNAIL" | "PREVIEW" | "PRIMARY">
> = Object.freeze({
  thumbnail: "THUMBNAIL",
  preview: "PREVIEW",
  primary: "PRIMARY",
})

function buildDeliveryUrl(
  appOrigin: string,
  serviceId: string,
  mediaRef: string,
  variant: PublicServiceMediaVariantV1
): string {
  const url = new URL(
    `/api/v1/services/${encodeURIComponent(serviceId)}/media/${encodeURIComponent(mediaRef)}`,
    appOrigin
  )
  url.searchParams.set("variant", variant)
  return url.pathname + url.search
}

function projectMediaItem(
  serviceId: string,
  appOrigin: string,
  entry: ServiceGigPublicationMediaFreezeV2,
  variant: PublicServiceMediaVariantV1
): PublicServiceMediaItemV1 | null {
  const exactTarget = entry.core.targets.find(
    (target) => target.variant === TARGET_VARIANT_BY_PUBLIC_VARIANT[variant]
  )
  if (!exactTarget || exactTarget.detectedMimeType !== ALLOWED_WEBP_MIME) {
    return null
  }
  return Object.freeze({
    kind: "image" as const,
    altText: entry.core.altText,
    deliveryUrl: buildDeliveryUrl(
      appOrigin,
      serviceId,
      entry.core.publicMediaRef,
      variant
    ),
  })
}

export function projectPublicServiceCardMedia(
  serviceId: string,
  appOrigin: string,
  orderedMedia: readonly ServiceGigPublicationMediaFreezeV2[]
): readonly PublicServiceMediaItemV1[] {
  if (orderedMedia.length === 0) return Object.freeze([])
  const sorted = [...orderedMedia].sort(
    (left, right) => left.core.displayOrder - right.core.displayOrder
  )
  const primary = sorted[0]
  if (!primary) return Object.freeze([])
  const item = projectMediaItem(serviceId, appOrigin, primary, "thumbnail")
  return Object.freeze(item ? [item] : [])
}

export function projectPublicServiceDetailMedia(
  serviceId: string,
  appOrigin: string,
  orderedMedia: readonly ServiceGigPublicationMediaFreezeV2[]
): readonly PublicServiceMediaItemV1[] {
  if (orderedMedia.length === 0) return Object.freeze([])
  return Object.freeze(
    [...orderedMedia]
      .sort((left, right) => left.core.displayOrder - right.core.displayOrder)
      .map((entry) => projectMediaItem(serviceId, appOrigin, entry, "preview"))
      .filter((item): item is PublicServiceMediaItemV1 => item !== null)
  )
}
