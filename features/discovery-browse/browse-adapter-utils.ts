import type { BrowseSort } from "@/features/discovery-browse/types"

export function first(
  value: string | readonly string[] | undefined
): string | undefined {
  return typeof value === "string" ? value : value?.[0]
}

export function normalizeForSearch(value: string): string {
  return value.trim().toLocaleLowerCase()
}

export function matchesQuery(
  query: string,
  values: readonly string[]
): boolean {
  if (!query) {
    return true
  }

  const needle = normalizeForSearch(query)
  return values.some((value) => normalizeForSearch(value).includes(needle))
}

export function numericPrice(record: {
  numericPrice?: number
  numericStartingPrice?: number
}): number {
  return (
    record.numericPrice ??
    record.numericStartingPrice ??
    Number.MAX_SAFE_INTEGER
  )
}

export function sortRecords<
  T extends {
    newestRank: number
    numericPrice?: number
    numericStartingPrice?: number
  },
>(records: readonly T[], sort: BrowseSort): T[] {
  return [...records].sort((left, right) => {
    if (sort === "newest") {
      return right.newestRank - left.newestRank
    }
    if (sort === "price-asc") {
      return numericPrice(left) - numericPrice(right)
    }
    if (sort === "price-desc") {
      return numericPrice(right) - numericPrice(left)
    }
    return right.newestRank - left.newestRank
  })
}

export function paginate<T>(
  records: readonly T[],
  requestedPage: number,
  pageSize: number
): {
  records: readonly T[]
  page: number
  total: number
  totalPages: number
} {
  const total = records.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, requestedPage), totalPages)
  const start = (page - 1) * pageSize

  return {
    records: records.slice(start, start + pageSize),
    page,
    total,
    totalPages,
  }
}

export function priceInRange(
  value: number | undefined,
  minPrice: number | undefined,
  maxPrice: number | undefined
): boolean {
  if (value === undefined) {
    return minPrice === undefined && maxPrice === undefined
  }
  if (minPrice !== undefined && value < minPrice) {
    return false
  }
  if (maxPrice !== undefined && value > maxPrice) {
    return false
  }
  return true
}
