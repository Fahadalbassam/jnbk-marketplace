import Link from "next/link"
import {
  BriefcaseBusiness,
  Check,
  Clock3,
  ListChecks,
  UserRound,
} from "lucide-react"

import {
  MarketplaceDetailCard,
  MarketplaceDetailShell,
  MarketplaceSidebarCard,
} from "@/components/jnbk/marketplace/detail-shell"
import { LEGACY_SERVICE_MEDIA_RATIO } from "@/components/jnbk/marketplace/card-contracts"
import { AspectRatio } from "@/components/ui/aspect-ratio"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button, buttonVariants } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { ServiceDetailData } from "@/features/discovery-preview/detail-fixtures"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

export function ServiceDetail({
  service,
  locale,
  dictionary,
}: {
  service: ServiceDetailData
  locale: Locale
  dictionary: Dictionary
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
              role="img"
              aria-label={service.mediaLabel}
              className="marketplace-inset flex items-center justify-center overflow-hidden rounded-xl"
              data-detail-media=""
            >
              <BriefcaseBusiness className="size-14" aria-hidden="true" />
            </AspectRatio>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">
                {service.category}
              </p>
              <h1 className="text-2xl leading-tight font-semibold tracking-tight text-[var(--marketplace-card-foreground)] sm:text-3xl">
                {service.title}
              </h1>
              <p className="text-sm text-[var(--marketplace-muted-foreground)]">
                {service.providerName}
              </p>
            </div>
            <Separator className="bg-[var(--marketplace-border)]" />
            <div className="space-y-2">
              <h2 className="text-base font-semibold">
                {dictionary.serviceDetailOverviewTitle}
              </h2>
              <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
                {service.description}
              </p>
            </div>
          </MarketplaceDetailCard>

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
                  <span className="leading-6">{item}</span>
                </li>
              ))}
            </ul>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <h2 className="text-base font-semibold">
              {dictionary.serviceDetailProviderTitle}
            </h2>
            <div className="flex items-center gap-3">
              <Avatar size="lg">
                <AvatarFallback>{providerInitial}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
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
                <Link href={`/${locale}/providers/${service.providerId}`} />
              }
            >
              {browseCopy.lookAtProfile}
            </Button>
          </MarketplaceDetailCard>

          <MarketplaceDetailCard className="space-y-4">
            <h2 className="text-base font-semibold">
              {dictionary.serviceDetailDetailsTitle}
            </h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="marketplace-inset rounded-xl p-4">
                <dt className="flex items-center gap-2 text-xs font-medium">
                  <Clock3 className="size-4" aria-hidden="true" />
                  {dictionary.deliveryReferenceLabel}
                </dt>
                <dd className="mt-2 text-sm font-semibold text-[var(--marketplace-card-foreground)]">
                  {service.deliveryReference}
                </dd>
              </div>
              <div className="marketplace-inset rounded-xl p-4">
                <dt className="flex items-center gap-2 text-xs font-medium">
                  <ListChecks className="size-4" aria-hidden="true" />
                  {dictionary.revisionsReferenceLabel}
                </dt>
                <dd className="mt-2 text-sm font-semibold text-[var(--marketplace-card-foreground)]">
                  {service.revisionsReference}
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
            <div className="space-y-2">
              <p className="text-sm font-semibold">
                {dictionary.serviceDetailPackageReference}
              </p>
              <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
                {service.deliveryReference}
              </p>
              <p className="text-sm leading-6 text-[var(--marketplace-muted-foreground)]">
                {service.revisionsReference}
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
