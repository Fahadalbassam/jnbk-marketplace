import { describe, expect, it } from "vitest"

import { BROWSE_PAGE_SIZE } from "@/features/discovery-browse/constants"
import {
  buildBrowseHref,
  browseQueryToSearchParams,
  resolveEffectiveSort,
} from "@/features/discovery-browse/query"
import type { ShopBrowseQuery } from "@/features/discovery-browse/types"

function paginate<T>(
  records: readonly T[],
  requestedPage: number,
  pageSize: number = BROWSE_PAGE_SIZE
) {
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

describe("browse pagination contract", () => {
  const records = Array.from({ length: 25 }, (_, index) => `item-${index + 1}`)

  it("uses a fixed page size of 20", () => {
    const firstPage = paginate(records, 1)
    const secondPage = paginate(records, 2)

    expect(BROWSE_PAGE_SIZE).toBe(20)
    expect(firstPage.records).toHaveLength(20)
    expect(secondPage.records).toHaveLength(5)
    expect(firstPage.total).toBe(25)
    expect(secondPage.page).toBe(2)
  })

  it("preserves unrelated query params in page links", () => {
    const query: ShopBrowseQuery = {
      category: "home",
      q: "lantern",
      condition: "pre-owned",
      page: 2,
    }

    const href = buildBrowseHref("/en/shop", query, { page: 2 }, false)

    expect(href).toContain("category=home")
    expect(href).toContain("q=lantern")
    expect(href).toContain("condition=pre-owned")
    expect(href).toContain("page=2")
    expect(href).not.toContain("pageSize")
  })

  it("resets page to 1 when filters change", () => {
    const query: ShopBrowseQuery = {
      q: "lantern",
      page: 2,
    }

    const href = buildBrowseHref("/en/shop", query, { condition: "handmade" }, true)

    expect(href).toContain("condition=handmade")
    expect(href).not.toContain("page=")
  })

  it("normalizes invalid page values to the first page", () => {
    expect(paginate(records, 0).page).toBe(1)
    expect(paginate(records, -3).page).toBe(1)
  })

  it("normalizes page beyond range to the final page", () => {
    expect(paginate(records, 99).page).toBe(2)
    expect(paginate(records, 99).records).toHaveLength(5)
  })
})

describe("browse sort defaults", () => {
  it("defaults to newest without query or explicit sort", () => {
    expect(resolveEffectiveSort({ q: "" })).toBe("newest")
  })

  it("defaults to best-match when query is present", () => {
    expect(resolveEffectiveSort({ q: "desk" })).toBe("best-match")
  })

  it("uses explicit sort when provided", () => {
    expect(
      resolveEffectiveSort({ q: "", sort: "price-asc" })
    ).toBe("price-asc")
    expect(
      resolveEffectiveSort({ q: "desk", sort: "newest" })
    ).toBe("newest")
  })

  it("serializes explicit sort in search params only when set", () => {
    const newestOnly: ShopBrowseQuery = { q: "", page: 1 }
    const explicit: ShopBrowseQuery = {
      q: "",
      sort: "price-desc",
      page: 1,
    }

    expect(browseQueryToSearchParams(newestOnly).has("sort")).toBe(false)
    expect(browseQueryToSearchParams(explicit).get("sort")).toBe("price-desc")
  })
})
