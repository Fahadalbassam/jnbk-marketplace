import { describe, expect, it } from "vitest"

import {
  DISCOVERY_MAX_QUERY_BYTES,
  parseDiscoveryQuery,
} from "@/lib/api/v1/discovery-query"

function parse(query: string) {
  return parseDiscoveryQuery(
    new URL(`https://jnbk.sa/api/v1/discovery?${query}`)
  )
}

describe("DiscoveryQueryV1 parser", () => {
  it("normalizes the bounded default query", () => {
    expect(parse("kind=listing")).toEqual({
      ok: true,
      value: {
        kind: "listing",
        locale: "en",
        sort: "newest",
        cursor: null,
        limit: 20,
      },
    })
    expect(parse("kind=listing&locale=ar-SA&sort=newest&limit=50")).toEqual({
      ok: true,
      value: {
        kind: "listing",
        locale: "ar-SA",
        sort: "newest",
        cursor: null,
        limit: 50,
      },
    })
  })

  it.each([
    "kind=listing&%24ne=1",
    "kind=listing&%24where=1",
    "kind=listing&%24regex=1",
    "kind=listing&%24expr=1",
    "kind=listing&__proto__=1",
    "kind=listing&prototype=1",
    "kind=listing&constructor=1",
    "kind=listing&seller.name=x",
    "kind=listing&q=lamp",
    "kind=listing&category=home",
    "kind=listing&condition=used",
    "kind=listing&page=1",
    "kind=listing&limit=20&limit=21",
  ])("rejects structural or unknown query input: %s", (query) => {
    expect(parse(query)).toEqual({
      ok: false,
      code: "REQUEST_INVALID",
      status: 400,
    })
  })

  it.each([
    "",
    "kind=service",
    "kind=listing&locale=ar",
    "kind=listing&locale=en-US",
    "kind=listing&sort=price-asc",
    "kind=listing&limit=0",
    "kind=listing&limit=51",
    "kind=listing&limit=01",
    "kind=listing&limit=1e2",
    "kind=listing&limit=1.5",
  ])("rejects invalid recognized values: %s", (query) => {
    const result = parse(query)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(["REQUEST_INVALID", "VALIDATION_FAILED"]).toContain(result.code)
      expect([400, 422]).toContain(result.status)
    }
  })

  it("classifies empty and oversized cursors as CURSOR_INVALID", () => {
    expect(parse("kind=listing&cursor=")).toEqual({
      ok: false,
      code: "CURSOR_INVALID",
      status: 400,
    })
    expect(parse(`kind=listing&cursor=${"a".repeat(513)}`)).toEqual({
      ok: false,
      code: "CURSOR_INVALID",
      status: 400,
    })
  })

  it("rejects a raw query beyond the byte budget", () => {
    const query = `kind=listing&unknown=${"أ".repeat(DISCOVERY_MAX_QUERY_BYTES)}`
    expect(parse(query)).toEqual({
      ok: false,
      code: "REQUEST_INVALID",
      status: 400,
    })
  })
})
