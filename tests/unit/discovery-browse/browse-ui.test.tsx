import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { ServicesBrowse } from "@/components/jnbk/browse/services-browse"
import { BrowsePagination } from "@/components/jnbk/browse/browse-pagination"
import { ShopBrowse } from "@/components/jnbk/browse/shop-browse"
import { DiscoveryCartProvider } from "@/features/discovery-cart/cart-provider"
import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import {
  formatBrowseResultCount,
  formatBrowseResultRange,
  getBrowseCopy,
} from "@/features/discovery-browse/copy"
import { buildShopSearchSuggestions } from "@/features/discovery-browse/suggestions"
import { getDictionary } from "@/lib/i18n/get-dictionary"

vi.mock("next/navigation", () => ({
  usePathname: () => "/en/shop",
  useRouter: () => ({ push: vi.fn() }),
}))

describe("production-shaped browse UI", () => {
  it("puts the public API cursor in the services next-page link", () => {
    const copy = getBrowseCopy("en")
    render(
      <BrowsePagination
        pathname="/en/services"
        query={{ q: "", skills: [], view: "services", page: 1 }}
        page={1}
        total={24}
        totalPages={2}
        nextCursor="opaque-next-token"
        hasMore
        copy={copy}
      />
    )

    expect(screen.getByRole("button", { name: copy.nextPage })).toHaveAttribute(
      "href",
      "/en/services?view=services&page=2&cursor=opaque-next-token"
    )
  })

  it("renders Shop with compact sidebar, contextual search, filter strip, and shared cards", async () => {
    const dictionary = await getDictionary("en")
    const result = createPublicBrowseAdapter("development").browseShop("en", {})
    const searchSuggestions = buildShopSearchSuggestions(
      "en",
      result.query.q,
      result.categories,
      result.records
    )
    const { container } = render(
      <DiscoveryCartProvider>
        <div id="jnbk-header-browse-search" data-header-browse-search-slot />
        <ShopBrowse
          locale="en"
          dictionary={dictionary}
          result={result}
          searchSuggestions={searchSuggestions}
        />
      </DiscoveryCartProvider>
    )

    expect(
      container.querySelector("aside[data-browse-sidebar='desktop']")
    ).not.toBeNull()
    expect(container.querySelector("[data-sidebar-width='220']")).not.toBeNull()
    expect(
      container.querySelector("[data-search-variant='inline']")
    ).not.toBeNull()
    expect(
      container.querySelector("[data-header-browse-search-slot]")
    ).not.toBeNull()
    expect(container.querySelector("[data-browse-filter-strip]")).not.toBeNull()
    expect(
      container.querySelector("[data-browse-results-toolbar]")
    ).not.toBeNull()
    expect(container.querySelector("[data-shop-listing-grid]")).not.toBeNull()
    expect(
      container.querySelectorAll("[data-legacy-listing-source]")
    ).toHaveLength(5)
    expect(container.querySelector('[data-slot="pagination"]')).toBeNull()
  })

  it("renders official URL-backed Services Tabs and reuses the shared service card", async () => {
    const dictionary = await getDictionary("en")
    const result = createPublicBrowseAdapter("development").browseServices(
      "en",
      {}
    )
    const { container } = render(
      <DiscoveryCartProvider>
        <ServicesBrowse
          locale="en"
          dictionary={dictionary}
          result={result}
          searchSuggestions={[]}
        />
      </DiscoveryCartProvider>
    )

    expect(container.querySelector('[data-slot="tabs"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="tabs-list"]')).not.toBeNull()
    expect(
      container.querySelectorAll('[data-slot="tabs-trigger"]')
    ).toHaveLength(2)
    expect(screen.getByRole("tab", { name: "Providers" })).toHaveAttribute(
      "href",
      "/en/services?view=providers"
    )
    expect(screen.getByRole("tab", { name: "Services" })).toHaveAttribute(
      "href",
      "/en/services?view=services"
    )
    expect(
      container.querySelector("[data-service-grid]") ??
        container.querySelector("[data-services-browse]")
    ).not.toBeNull()
    expect(container.querySelector("[data-header-cart-trigger]")).toBeNull()
  })

  it("renders provider mode with public routes and no fabricated trust claims", async () => {
    const dictionary = await getDictionary("ar")
    const result = createPublicBrowseAdapter("development").browseProviders(
      "ar",
      { view: "providers" }
    )
    const { container } = render(
      <DiscoveryCartProvider>
        <ServicesBrowse
          locale="ar"
          dictionary={dictionary}
          result={result}
          searchSuggestions={[]}
        />
      </DiscoveryCartProvider>
    )

    expect(container.querySelector("[data-provider-grid]")).not.toBeNull()
    expect(container.querySelectorAll("[data-provider-card]")).toHaveLength(5)
    const profileDestinations = Array.from(
      container.querySelectorAll<HTMLAnchorElement>('a[href^="/ar/providers/"]')
    )
    expect(profileDestinations).toHaveLength(5)
    expect(container.textContent).not.toMatch(
      /rating|verified|completed jobs|email|phone|checkout|order now/i
    )
  })

  it("keeps route mechanics server-owned and current Base UI-composed", () => {
    const shopPage = readFileSync("app/[locale]/(public)/shop/page.tsx", "utf8")
    const servicesPage = readFileSync(
      "app/[locale]/(public)/services/page.tsx",
      "utf8"
    )
    const controls = readFileSync(
      "components/jnbk/browse/browse-filter-controls.tsx",
      "utf8"
    )
    const strip = readFileSync(
      "components/jnbk/browse/browse-filter-strip.tsx",
      "utf8"
    )
    const search = readFileSync(
      "components/jnbk/public-header/contextual-browse-search.tsx",
      "utf8"
    )
    const tabs = readFileSync(
      "components/jnbk/browse/services-view-tabs.tsx",
      "utf8"
    )
    const pagination = readFileSync(
      "components/jnbk/browse/browse-pagination.tsx",
      "utf8"
    )
    const categorySidebar = readFileSync(
      "components/jnbk/browse/category-sidebar.tsx",
      "utf8"
    )

    expect(shopPage).toContain("searchParams: Promise<RawBrowseSearchParams>")
    expect(shopPage).toContain("createShopBrowseAdapter")
    expect(servicesPage).toContain(
      "searchParams: Promise<RawBrowseSearchParams>"
    )
    expect(servicesPage).toContain("browsePublicServicesFromApi")
    expect(servicesPage).toContain("createServicesBrowseAdapter")
    for (const source of [shopPage, servicesPage]) {
      expect(source).not.toMatch(/fetch\(|\/api\//)
    }
    expect(controls).toContain("Slider")
    expect(controls).toContain("Checkbox")
    expect(controls).toContain("Select")
    expect(strip).toContain("PopoverTrigger")
    expect(strip).toContain("allFilters")
    expect(search).toContain("CommandList")
    expect(search).not.toMatch(/fetch\(|\/api\//)
    expect(tabs).toContain("TabsTrigger")
    expect(pagination).toMatch(/^"use client"/)
    expect(pagination).toContain("<Pagination")
    expect(pagination).toContain("BROWSE_PAGE_SIZE")
    expect(categorySidebar).toContain(
      "<SheetClose nativeButton={false} render={link} />"
    )
    expect(categorySidebar).not.toContain("rounded-2xl")
    expect(`${controls}\n${tabs}\n${strip}`).not.toContain("asChild")
  })

  it("uses localized singular result labels and range formatting", () => {
    const english = getBrowseCopy("en")
    const arabic = getBrowseCopy("ar")

    expect(
      formatBrowseResultCount("en", 1, english.shopResult, english.shopResults)
    ).toBe("1 listing reference")
    expect(
      formatBrowseResultCount(
        "ar",
        1,
        arabic.providerResult,
        arabic.providerResults
      )
    ).toBe("١ مقدم خدمة")
    expect(
      formatBrowseResultRange("en", 1, 20, 45, english.resultRangeOf)
    ).toBe("1–20 of 45")
  })
})
