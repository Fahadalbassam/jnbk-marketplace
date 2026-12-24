import { describe, expect, it } from "vitest"

import {
  LISTING_DETAIL_MAX_QUERY_BYTES,
  parseListingDetailQuery,
} from "@/lib/api/v1/listing-detail-query"

function parse(query: string) {
  return parseListingDetailQuery(
    new URL(`http://localhost/api/v1/listings/id?${query}`)
  )
}

describe("public Listing detail query", () => {
  it("defaults to English and accepts only the established Arabic locale", () => {
    expect(parse("")).toEqual({ ok: true, value: { locale: "en" } })
    expect(parse("locale=en")).toEqual({
      ok: true,
      value: { locale: "en" },
    })
    expect(parse("locale=ar-SA")).toEqual({
      ok: true,
      value: { locale: "ar-SA" },
    })
    expect(parse("locale=ar")).toEqual({
      ok: false,
      code: "VALIDATION_FAILED",
      status: 422,
    })
  })

  it.each([
    "locale=en&locale=ar-SA",
    "unknown=x",
    "$ne=x",
    "$where=x",
    "$regex=x",
    "__proto__=x",
    "prototype=x",
    "constructor=x",
    "filter.title=x",
    "projection=x",
    "sort=x",
    "aggregate=x",
  ])("rejects unsafe or unknown query %s", (query) => {
    expect(parse(query)).toEqual({
      ok: false,
      code: "REQUEST_INVALID",
      status: 400,
    })
  })

  it("rejects queries over the byte budget", () => {
    expect(
      parse(`unknown=${"a".repeat(LISTING_DETAIL_MAX_QUERY_BYTES)}`)
    ).toEqual({ ok: false, code: "REQUEST_INVALID", status: 400 })
  })
})
