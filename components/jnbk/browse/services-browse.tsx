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
import { ProviderCard } from "@/components/jnbk/browse/provider-card"
import { ServicesViewTabs } from "@/components/jnbk/browse/services-view-tabs"
import { ServiceCard } from "@/components/jnbk/marketplace/service-card"
import { BrowseSearchPortal } from "@/components/jnbk/public-header/browse-search-portal"
import { getBrowseCopy } from "@/features/discovery-browse/copy"
import type { BrowseSearchSuggestion } from "@/features/discovery-browse/suggestions"
import type {
  ProvidersBrowseResult,
  ServicesBrowseResult,
} from "@/features/discovery-browse/types"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"

export function ServicesBrowse({
  locale,
  dictionary,
  result,
  searchSuggestions,
}: {
  locale: Locale
  dictionary: Dictionary
  result: ServicesBrowseResult | ProvidersBrowseResult
  searchSuggestions: readonly BrowseSearchSuggestion[]
}) {
  const copy = getBrowseCopy(locale)
  const pathname = `/${locale}/services`
  const [filtersOpen, setFiltersOpen] = useState(false)
  const selectedCategory = result.categories.find(
    (category) => category.id === result.query.category
  )
  const selectedSubcategory = selectedCategory?.subcategories.find(
    (subcategory) => subcategory.id === result.query.subcategory
  )
  const showingProviders = result.query.view === "providers"
  const filterSheetProps = {
    mode: "services" as const,
    instance: "sheet" as const,
    pathname,
    query: result.query,
    categories: result.categories,
    copy,
    skillOptions: result.skillOptions,
    priceBounds: result.priceBounds,
  }
  const filterStripProps = {
    mode: "services" as const,
    pathname,
    query: result.query,
    categories: result.categories,
    copy,
    skillOptions: result.skillOptions,
    priceBounds: result.priceBounds,
    onOpenAllFilters: () => setFiltersOpen(true),
  }

  return (
    <>
      {showingProviders ? (
        <BrowseSearchPortal
          key={`${result.query.view}:${result.query.q}`}
          mode="providers"
          pathname={pathname}
          query={result.query}
          copy={copy}
          suggestions={searchSuggestions}
          onOpenAllFilters={() => setFiltersOpen(true)}
        />
      ) : null}

      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
        data-services-browse=""
      >
        <BrowseBreadcrumb
          locale={locale}
          copy={copy}
          section="services"
          basePath={pathname}
          category={selectedCategory}
          subcategory={selectedSubcategory}
        />

        <div className="mt-4">
          <ServicesViewTabs
            pathname={pathname}
            query={result.query}
            copy={copy}
          >
            <div className="max-w-3xl">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                {showingProviders
                  ? copy.providers
                  : dictionary.servicesPageTitle}
              </h1>
              <p className="mt-3 text-base leading-7 text-muted-foreground">
                {dictionary.servicesPageDescription}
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
                aria-label={
                  showingProviders
                    ? copy.providers
                    : dictionary.servicesPageTitle
                }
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
                  showingProviders ? (
                    <div
                      className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                      data-provider-grid=""
                    >
                      {(result as ProvidersBrowseResult).records.map(
                        (provider) => (
                          <ProviderCard
                            key={provider.providerId}
                            provider={provider}
                            locale={locale}
                            copy={copy}
                          />
                        )
                      )}
                    </div>
                  ) : (
                    <div
                      className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-8 min-[520px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
                      data-service-grid=""
                    >
                      {(result as ServicesBrowseResult).records.map(
                        (service) => (
                          <ServiceCard
                            key={service.id}
                            service={service}
                            dictionary={dictionary}
                            locale={locale}
                          />
                        )
                      )}
                    </div>
                  )
                ) : (
                  <BrowseEmpty
                    title={
                      result.categories.length === 0
                        ? dictionary.servicesEmptyTitle
                        : showingProviders
                          ? copy.noProviderResults
                          : copy.noServiceResults
                    }
                    description={
                      result.categories.length === 0
                        ? dictionary.servicesEmptyDescription
                        : showingProviders
                          ? copy.noProviderResultsDescription
                          : copy.noServiceResultsDescription
                    }
                  />
                )}

                <BrowsePagination
                  pathname={pathname}
                  query={result.query}
                  page={result.page}
                  total={result.total}
                  totalPages={result.totalPages}
                  nextCursor={
                    "nextCursor" in result ? result.nextCursor : undefined
                  }
                  hasMore={"hasMore" in result ? result.hasMore : undefined}
                  copy={copy}
                />
              </section>
            </div>
          </ServicesViewTabs>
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
