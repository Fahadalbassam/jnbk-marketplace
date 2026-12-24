import { describe, expect, it } from "vitest"

import { parsePublicServiceListQuery } from "@/lib/api/v1/service-public-query"

describe("parsePublicServiceListQuery", () => {
  it("accepts newest mode with defaults", () => {
    const parsed = parsePublicServiceListQuery(new URL("http://localhost/services"))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.mode).toBe("newest")
    expect(parsed.value.limit).toBe(20)
    expect(parsed.value.locale).toBe("en")
  })

  it("rejects unknown query keys and duplicate params", () => {
    expect(
      parsePublicServiceListQuery(
        new URL("http://localhost/services?mode=newest&ownerUserId=x")
      ).ok
    ).toBe(false)
    expect(
      parsePublicServiceListQuery(
        new URL("http://localhost/services?mode=newest&mode=newest")
      ).ok
    ).toBe(false)
  })

  it("accepts category, skill, provider, and price modes exclusively", () => {
    expect(
      parsePublicServiceListQuery(
        new URL(
          "http://localhost/services?mode=category&categoryKey=graphics-design"
        )
      ).ok
    ).toBe(true)
    expect(
      parsePublicServiceListQuery(
        new URL("http://localhost/services?mode=skill&skillId=logo-design")
      ).ok
    ).toBe(true)
    expect(
      parsePublicServiceListQuery(
        new URL(
          "http://localhost/services?mode=provider&providerHandle=designer-one"
        )
      ).ok
    ).toBe(true)
    expect(
      parsePublicServiceListQuery(
        new URL(
          "http://localhost/services?mode=price&currency=SAR&direction=asc&minPrice=100"
        )
      ).ok
    ).toBe(true)
  })

  it("rejects cross-mode filters and invalid locale", () => {
    expect(
      parsePublicServiceListQuery(
        new URL(
          "http://localhost/services?mode=newest&categoryKey=graphics-design"
        )
      ).ok
    ).toBe(false)
    expect(
      parsePublicServiceListQuery(
        new URL("http://localhost/services?locale=fr")
      ).ok
    ).toBe(false)
  })

  it.each([
    "mode=newest&categoryKey=",
    "mode=newest&direction=desc",
    "mode=newest&minPrice=0",
    "mode=category&categoryKey=graphics-design&maxPrice=100",
    "mode=skill&skillId=logo-design&providerHandle=",
    "mode=provider&providerHandle=designer-one&currency=",
    "mode=price&currency=SAR&categoryKey=",
  ])("rejects present cross-mode keys even when empty: %s", (query) => {
    expect(
      parsePublicServiceListQuery(
        new URL(`http://localhost/services?${query}`)
      ).ok
    ).toBe(false)
  })

  it.each(["q=logo", "best-match=1", "offset=10", "sort=popular"])(
    "rejects unregistered search or pagination input: %s",
    (query) => {
      expect(
        parsePublicServiceListQuery(
          new URL(`http://localhost/services?${query}`)
        ).ok
      ).toBe(false)
    }
  )

  it("rejects an oversized cursor before decoding", () => {
    const parsed = parsePublicServiceListQuery(
      new URL(`http://localhost/services?cursor=${"a".repeat(513)}`)
    )
    expect(parsed).toEqual({ ok: false, code: "CURSOR_INVALID", status: 400 })
  })
})
