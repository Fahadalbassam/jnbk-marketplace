import Link from "next/link"
import Image from "next/image"
import { BriefcaseBusiness } from "lucide-react"

import {
  LEGACY_SERVICE_MEDIA_RATIO,
  type ServiceCardData,
} from "@/components/jnbk/marketplace/card-contracts"
import { AspectRatio } from "@/components/ui/aspect-ratio"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

/**
 * Presentation follows the legacy ProfileServiceCard anatomy while remaining
 * a discovery-only surface with no cart or transactional action.
 */
export function ServiceCard({
  service,
  dictionary,
  locale,
}: {
  service: ServiceCardData
  dictionary: Dictionary
  locale: Locale
}) {
  const copy = getBrowseCopy(locale)

  return (
    <article
      className="group flex h-full min-w-0 flex-col gap-3 overflow-visible bg-transparent p-1"
      data-legacy-service-source="pivot/trust-discovery-platform:app/components/profile/ProfileServiceCard.tsx"
      data-legacy-media-ratio="6:5"
      data-service-outer-card="transparent"
      data-service-hover-translate="none"
      data-service-outer-shadow="none"
    >
      <Link
        href={`/${locale}/services/${service.id}`}
        className="flex flex-col gap-3 rounded-[22px] text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        data-service-detail-link=""
      >
        <AspectRatio
          ratio={LEGACY_SERVICE_MEDIA_RATIO}
          className="marketplace-card-subtle flex items-center justify-center overflow-hidden rounded-[22px] text-[var(--marketplace-muted-foreground)] ring-1 ring-[var(--marketplace-border)]"
          {...(service.imageUrl ? {} : { "data-zero-media": "" })}
        >
          {service.imageUrl ? (
            <Image
              src={service.imageUrl}
              alt={service.imageAlt ?? service.mediaLabel}
              fill
              sizes="(max-width: 767px) 100vw, (max-width: 1279px) 50vw, 33vw"
              className="object-cover"
              data-service-media=""
              unoptimized
            />
          ) : (
            <BriefcaseBusiness className="size-10" aria-hidden="true" />
          )}
        </AspectRatio>

        <div className="space-y-1 px-1">
          <p className="text-xs text-[var(--marketplace-muted-foreground)]">
            {service.category}
          </p>
          <h3
            className="line-clamp-2 min-h-10 text-[15px] leading-5 font-semibold"
            dir="auto"
          >
            {service.title}
          </h3>
          <p
            className="line-clamp-1 text-sm text-[var(--marketplace-muted-foreground)]"
            dir="auto"
          >
            <span className="sr-only">{dictionary.providerLabel}: </span>
            {service.providerName}
          </p>
        </div>
      </Link>

      <Separator className="mt-auto bg-[var(--marketplace-border)]" />
      <div className="flex min-w-0 items-center justify-between gap-3 px-1">
        <p className="min-w-0 truncate text-sm font-semibold">
          <span className="sr-only">{dictionary.priceReferenceLabel}: </span>
          {service.priceReference}
        </p>
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          className="marketplace-secondary-action min-h-11 shrink-0 rounded-full px-3"
          render={
            <Link
              href={`/${locale}/providers/${service.providerId}`}
              data-provider-profile-link=""
            />
          }
        >
          {copy.lookAtProfile}
        </Button>
      </div>
    </article>
  )
}
