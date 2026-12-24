"use client"

import { useState } from "react"

import { BrowseBreadcrumb } from "@/components/jnbk/browse/browse-breadcrumb"
import { BrowseEmpty } from "@/components/jnbk/browse/browse-empty"
import { BrowseFilterControls } from "@/components/jnbk/browse/browse-filter-controls"
import { BrowseFilterStrip } from "@/components/jnbk/browse/browse-filter-strip"
import { BrowsePagination } from "@/components/jnbk/browse/browse-pagination"
import { BrowseResultsToolbar } from "@/components/jnbk/browse/browse-results-toolbar"
import {
  BrowseCategoryList,
  DesktopCategorySidebar,
} from "@/components/jnbk/browse/category-sidebar"
import {
  BrowseFiltersSheet,
  MobileCategorySheet,
} from "@/components/jnbk/browse/mobile-browse-sheets"
import { ListingCard } from "@/components/jnbk/marketplace/listing-card"
import { BrowseSearchPortal } from "@/components/jnbk/public-header/browse-search-portal"
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { BrowseSearchSuggestion } from "@/features/discovery-browse/suggestions"
import type { ShopBrowseResult } from "@/features/discovery-browse/types"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function ShopBrowse({
  locale,
  dictionary,
  result,
  searchSuggestions,
}: {
  locale: Locale
  dictionary: Dictionary
  result: ShopBrowseResult
  searchSuggestions: readonly BrowseSearchSuggestion[]
}) {
  const copy = getBrowseCopy(locale)
  const pathname = `/${locale}/shop`
  const [filtersOpen, setFiltersOpen] = useState(false)
  const selectedCategory = result.categories.find(
    (category) => category.id === result.query.category
  )
  const selectedSubcategory = selectedCategory?.subcategories.find(
    (subcategory) => subcategory.id === result.query.subcategory
  )
  const listingDictionary = {
    addToCart: dictionary.addToCart,
    inCart: dictionary.inCart,
    priceReferenceLabel: dictionary.priceReferenceLabel,
  }
  const filterSheetProps = {
    mode: "shop" as const,
    instance: "sheet" as const,
    pathname,
    query: result.query,
    categories: result.categories,
    copy,
    conditionOptions: result.conditionOptions,
    priceBounds: result.priceBounds,
  }
  const filterStripProps = {
    mode: "shop" as const,
    pathname,
    query: result.query,
    categories: result.categories,
    copy,
    conditionOptions: result.conditionOptions,
    priceBounds: result.priceBounds,
    onOpenAllFilters: () => setFiltersOpen(true),
  }

  return (
    <>
      <BrowseSearchPortal
        key={result.query.q}
        mode="shop"
        pathname={pathname}
        query={result.query}
        copy={copy}
        suggestions={searchSuggestions}
        onOpenAllFilters={() => setFiltersOpen(true)}
      />

      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
        data-shop-browse=""
      >
        <BrowseBreadcrumb
          locale={locale}
          copy={copy}
          section="shop"
          basePath={pathname}
          category={selectedCategory}
          subcategory={selectedSubcategory}
        />

        <div className="mt-4 max-w-3xl">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {dictionary.shopPageTitle}
          </h1>
          <p className="mt-3 text-base leading-7 text-muted-foreground">
            {dictionary.shopPageDescription}
          </p>
        </div>

        <div className="mt-6">
          <MobileCategorySheet
            locale={locale}
            copy={copy}
            closeLabel={dictionary.closeMenu}
            categoryContent={
              <BrowseCategoryList
                pathname={pathname}
                query={result.query}
                categories={result.categories}
                copy={copy}
                inSheet
              />
            }
          />
        </div>

        <div className="mt-6 flex min-w-0 gap-8">
          <DesktopCategorySidebar
            pathname={pathname}
            query={result.query}
            categories={result.categories}
            copy={copy}
          />

          <section
            className="min-w-0 flex-1 space-y-5"
            aria-label={dictionary.shopPageTitle}
          >
            <BrowseFilterStrip {...filterStripProps} />

            <BrowseResultsToolbar
              locale={locale}
              copy={copy}
              pathname={pathname}
              query={result.query}
              total={result.total}
              page={result.page}
              pageSize={result.pageSize}
              recordCount={result.records.length}
            />

            {result.records.length > 0 ? (
              <div
                className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-8 min-[520px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                data-shop-listing-grid=""
              >
                {result.records.map((listing) => (
                  <ListingCard
                    key={listing.id}
                    listing={listing}
                    dictionary={listingDictionary}
                    locale={locale}
                  />
                ))}
              </div>
            ) : (
              <BrowseEmpty
                title={
                  result.categories.length === 0
                    ? dictionary.shopEmptyTitle
                    : copy.noShopResults
                }
                description={
                  result.categories.length === 0
                    ? dictionary.shopEmptyDescription
                    : copy.noShopResultsDescription
                }
              />
            )}

            <BrowsePagination
              pathname={pathname}
              query={result.query}
              page={result.page}
              total={result.total}
              totalPages={result.totalPages}
              copy={copy}
            />
          </section>
        </div>
      </main>

      <BrowseFiltersSheet
        locale={locale}
        copy={copy}
        closeLabel={dictionary.closeMenu}
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
      >
        <BrowseFilterControls {...filterSheetProps} />
      </BrowseFiltersSheet>
    </>
  )
}
