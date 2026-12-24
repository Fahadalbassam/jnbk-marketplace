"use client"

import { BrowseSortControl } from "@/components/jnbk/browse/browse-sort-control"
import type { BrowseCopy } from "@/features/discovery-browse/copy"
import { formatBrowseResultRange } from "@/features/discovery-browse/copy"
import type {
  ServicesBrowseQuery,
  ShopBrowseQuery,
} from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"

export function BrowseResultsToolbar({
  locale,
  copy,
  pathname,
  query,
  total,
  page,
  pageSize,
  recordCount,
}: {
  locale: Locale
  copy: BrowseCopy
  pathname: string
  query: ShopBrowseQuery | ServicesBrowseQuery
  total: number
  page: number
  pageSize: number
  recordCount: number
}) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1
  const end = total === 0 ? 0 : start + recordCount - 1

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-4"
      data-browse-results-toolbar=""
    >
      <p
        className="text-sm text-muted-foreground"
        aria-live="polite"
        data-browse-result-range=""
      >
        {total === 0
          ? formatBrowseResultRange(locale, 0, 0, 0, copy.resultRangeOf)
          : formatBrowseResultRange(locale, start, end, total, copy.resultRangeOf)}
      </p>
      <BrowseSortControl pathname={pathname} query={query} copy={copy} />
    </div>
  )
}
