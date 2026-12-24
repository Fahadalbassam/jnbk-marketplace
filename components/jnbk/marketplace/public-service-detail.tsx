import Link from "next/link"
import Image from "next/image"
import { BriefcaseBusiness, Check, Clock3, UserRound } from "lucide-react"

import { ContactProviderButton } from "@/components/jnbk/marketplace/contact-provider-button"
import { ServiceCheckoutSelection } from "@/components/jnbk/checkout/service-checkout-selection"
import {
  MarketplaceDetailCard,
  MarketplaceDetailShell,
  MarketplaceSidebarCard,
} from "@/components/jnbk/marketplace/detail-shell"
import { LEGACY_SERVICE_MEDIA_RATIO } from "@/components/jnbk/marketplace/card-contracts"
import type { ServiceDetailViewModel } from "@/components/jnbk/marketplace/public-service-detail-model"
import { AspectRatio } from "@/components/ui/aspect-ratio"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button, buttonVariants } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

export function PublicServiceDetail({
  service,
  locale,
  dictionary,
  contactAccess,
  signInHref,
}: {
  service: ServiceDetailViewModel
  locale: Locale
  dictionary: Dictionary
  contactAccess: "anonymous" | "owner" | "eligible" | "unavailable"
  signInHref: string
}) {
  const providerInitial = service.providerName.trim().slice(0, 1).toUpperCase()
  const browseCopy = getBrowseCopy(locale)

  return (
    <MarketplaceDetailShell
      locale={locale}
      dictionary={dictionary}
      parent="services"
      currentTitle={service.title}
      main={
        <>
          <MarketplaceDetailCard className="overflow-hidden">
            <AspectRatio
              ratio={LEGACY_SERVICE_MEDIA_RATIO}
              className="marketplace-inset relative flex items-center justify-center overflow-hidden rounded-xl"
              data-detail-media=""
              {...(service.imageUrl ? {} : { "data-zero-media": "" })}
            >
              {service.imageUrl ? (
                <Image
                  src={service.imageUrl}
                  alt={service.imageAlt ?? service.title}
                  fill
                  sizes="(max-width: 1023px) 100vw, 66vw"
                  className="object-cover"
                  data-service-media=""
                  unoptimized
                />
              ) : (
                <BriefcaseBusiness className="size-14" aria-hidden="true" />
              )}
            </AspectRatio>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">
                {service.category}
              </p>
              <h1
                className="text-2xl leading-tight font-semibold tracking-tight text-[var(--marketplace-card-foreground)] sm:text-3xl"
                dir="auto"
              >
                {service.title}
              </h1>
              <p
                className="text-sm text-[var(--marketplace-muted-foreground)]"
                dir="auto"
              >
                {service.providerName}
              </p>
              {service.skillLabels.length > 0 ? (
                <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                  {service.skillLabels.join(" · ")}
                </p>
              ) : null}
            </div>
            <Separator className="bg-[var(--marketplace-border)]" />
            <div className="space-y-2">
              <h2 className="text-base font-semibold">
                {dictionary.serviceDetailOverviewTitle}
              </h2>
              <p
                className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]"
                dir="auto"
              >
                {service.description}
              </p>
            </div>
          </MarketplaceDetailCard>

          {service.scope.length > 0 ? (
            <MarketplaceDetailCard className="space-y-4">
              <h2 className="text-base font-semibold">
                {dictionary.serviceDetailScopeTitle}
              </h2>
              <ul className="space-y-3">
                {service.scope.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm">
                    <span className="marketplace-inset mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-0">
                      <Check className="size-3" aria-hidden="true" />
                    </span>
                    <span className="leading-6" dir="auto">
                      {item}
                    </span>
                  </li>
                ))}
              </ul>
            </MarketplaceDetailCard>
          ) : null}

          <MarketplaceDetailCard className="space-y-4">
            <h2 className="text-base font-semibold">
              {dictionary.serviceDetailProviderTitle}
            </h2>
            <div className="flex items-center gap-3">
              <Avatar size="lg">
                <AvatarFallback>{providerInitial}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold" dir="auto">
                  {service.providerName}
                </p>
                <p className="text-sm text-[var(--marketplace-muted-foreground)]">
                  {service.category}
                </p>
              </div>
            </div>
            <Button
              nativeButton={false}
              variant="outline"
              size="lg"
              className="marketplace-secondary-action min-h-11 w-fit rounded-full px-5"
              render={
                <Link href={`/${locale}/providers/${service.providerHandle}`} />
              }
            >
              {browseCopy.lookAtProfile}
            </Button>
          </MarketplaceDetailCard>

          {service.selection ? (
            <ServiceCheckoutSelection
              key={`${service.serviceId}:${service.selection.sourceToken}`}
              source={service.selection}
              locale={locale}
              access={contactAccess}
              signInHref={signInHref}
            />
          ) : service.packages.length > 0 ? (
            <MarketplaceDetailCard className="space-y-4">
              <h2 className="text-base font-semibold">
                {dictionary.serviceDetailPricingTitle}
              </h2>
              <ul className="space-y-4">
                {service.packages.map((pkg) => (
                  <li
                    key={pkg.title}
                    className="marketplace-inset rounded-xl p-4"
                  >
                    <p className="text-sm font-semibold" dir="auto">
                      {pkg.title}
                    </p>
                    {pkg.description ? (
                      <p
                        className="mt-1 text-sm text-[var(--marketplace-muted-foreground)]"
                        dir="auto"
                      >
                        {pkg.description}
                      </p>
                    ) : null}
                    <p className="mt-2 text-sm font-semibold">{pkg.price}</p>
                    <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                      {dictionary.deliveryReferenceLabel}:{" "}
                      {new Intl.NumberFormat(locale).format(pkg.deliveryDays)}
                    </p>
                  </li>
                ))}
              </ul>
            </MarketplaceDetailCard>
          ) : null}

          <MarketplaceDetailCard className="space-y-4">
            <h2 className="text-base font-semibold">
              {dictionary.serviceDetailDetailsTitle}
            </h2>
            <dl>
              <div className="marketplace-inset rounded-xl p-4">
                <dt className="flex items-center gap-2 text-xs font-medium">
                  <Clock3 className="size-4" aria-hidden="true" />
                  {dictionary.deliveryReferenceLabel}
                </dt>
                <dd className="mt-2 text-sm font-semibold text-[var(--marketplace-card-foreground)]">
                  {service.deliveryReference}
                </dd>
              </div>
            </dl>
          </MarketplaceDetailCard>
        </>
      }
      sidebar={
        <>
          <MarketplaceSidebarCard className="space-y-5">
            <div className="space-y-2">
              <p className="text-sm text-[var(--marketplace-muted-foreground)]">
                {dictionary.serviceDetailPricingTitle}
              </p>
              <p className="text-2xl font-semibold tracking-tight">
                {service.priceReference}
              </p>
            </div>
            <Separator className="bg-[var(--marketplace-border)]" />
            <ContactProviderButton
              locale={locale}
              serviceId={service.serviceId}
              contactAccess={contactAccess}
              signInHref={signInHref}
              copy={{
                contactProvider: dictionary.contactProvider,
                contactProviderStarting: dictionary.contactProviderStarting,
                contactProviderError: dictionary.contactProviderError,
              }}
            />
            <div className="space-y-2">
              <p className="text-sm font-semibold">
                {dictionary.serviceDetailPackageReference}
              </p>
              <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
                {dictionary.serviceExternalArrangementGuidance}
              </p>
            </div>
            <Link
              href={`/${locale}/services`}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "marketplace-secondary-action min-h-11 w-full rounded-full px-5 no-underline"
              )}
            >
              {dictionary.backToServices}
            </Link>
          </MarketplaceSidebarCard>

          <MarketplaceSidebarCard className="space-y-3">
            <div className="flex items-center gap-2">
              <UserRound className="size-4" aria-hidden="true" />
              <h2 className="text-sm font-semibold">
                {dictionary.serviceExternalArrangementTitle}
              </h2>
            </div>
            <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
              {dictionary.serviceExternalArrangementGuidance}
            </p>
          </MarketplaceSidebarCard>
        </>
      }
    />
  )
}
