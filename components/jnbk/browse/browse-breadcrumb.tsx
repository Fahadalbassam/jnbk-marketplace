import Link from "next/link"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import type { BrowseCategory } from "@/features/discovery-browse/types"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import type { Locale } from "@/lib/i18n/locales"

export function BrowseBreadcrumb({
  locale,
  copy,
  section,
  basePath,
  category,
  subcategory,
}: {
  locale: Locale
  copy: BrowseCopy
  section: "shop" | "services"
  basePath: string
  category?: BrowseCategory
  subcategory?: BrowseCategory["subcategories"][number]
}) {
  return (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link href={`/${locale}`} />}>
            {copy.home}
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          {category ? (
            <BreadcrumbLink render={<Link href={basePath} />}>
              {section === "shop" ? copy.shop : copy.services}
            </BreadcrumbLink>
          ) : (
            <BreadcrumbPage>
              {section === "shop" ? copy.shop : copy.services}
            </BreadcrumbPage>
          )}
        </BreadcrumbItem>
        {category ? (
          <>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              {subcategory ? (
                <BreadcrumbLink
                  render={
                    <Link href={`${basePath}?category=${category.id}`} />
                  }
                >
                  {category.label}
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{category.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </>
        ) : null}
        {subcategory ? (
          <>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{subcategory.label}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        ) : null}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
