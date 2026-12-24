import Link from "next/link"
import type { ReactNode } from "react"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

export const MARKETPLACE_DETAIL_CARD_CLASS =
  "marketplace-card rounded-2xl p-5 sm:p-6"

export const MARKETPLACE_DETAIL_SUBTLE_CARD_CLASS =
  "marketplace-card-subtle rounded-2xl p-5 sm:p-6"

export function MarketplaceDetailCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn(MARKETPLACE_DETAIL_CARD_CLASS, className)}>
      {children}
    </section>
  )
}

export function MarketplaceSidebarCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        "marketplace-sidebar-card rounded-2xl p-5 sm:p-6",
        className
      )}
    >
      {children}
    </section>
  )
}

export function MarketplaceDetailShell({
  locale,
  dictionary,
  parent,
  currentTitle,
  main,
  sidebar,
}: {
  locale: Locale
  dictionary: Dictionary
  parent: "shop" | "services"
  currentTitle: string
  main: ReactNode
  sidebar: ReactNode
}) {
  const parentLabel =
    parent === "shop" ? dictionary.navShop : dictionary.navServices

  return (
    <main
      id="main-content"
      className="marketplace-page-canvas flex-1 py-6 sm:py-8"
      data-marketplace-detail-canvas=""
    >
      <div className="mx-auto w-full max-w-[1240px] space-y-8 px-4 md:px-6 lg:px-8">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink
                render={<Link href={`/${locale}`} />}
                className="text-muted-foreground no-underline hover:text-foreground"
              >
                {dictionary.navHome}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink
                render={<Link href={`/${locale}/${parent}`} />}
                className="text-muted-foreground no-underline hover:text-foreground"
              >
                {parentLabel}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="max-w-64 truncate">
                {currentTitle}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <section
          className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8"
          data-marketplace-detail-shell=""
        >
          <div className="order-1 min-w-0 space-y-5" data-detail-main="">
            {main}
          </div>
          <aside
            className="order-2 space-y-5 lg:sticky lg:top-24 lg:self-start"
            data-detail-sidebar=""
            data-detail-sidebar-width="340"
          >
            {sidebar}
          </aside>
        </section>
      </div>
    </main>
  )
}
