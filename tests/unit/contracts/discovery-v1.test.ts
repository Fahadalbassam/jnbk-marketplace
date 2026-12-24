import { describe, expect, it } from "vitest"

import {
  DISCOVERY_ALLOWED_QUERY_KEYS,
  DISCOVERY_CURSOR_SCHEMA_VERSION,
  DISCOVERY_DEFAULT_LIMIT,
  DISCOVERY_MAX_LIMIT,
  DISCOVERY_SORT,
  type DiscoveryPageV1,
} from "@/lib/contracts/discovery-v1"

describe("public discovery v1 contract", () => {
  it("locks the mobile-consumable query and pagination constants", () => {
    expect(DISCOVERY_ALLOWED_QUERY_KEYS).toEqual([
      "kind",
      "locale",
      "sort",
      "cursor",
      "limit",
    ])
    expect(DISCOVERY_DEFAULT_LIMIT).toBe(20)
    expect(DISCOVERY_MAX_LIMIT).toBe(50)
    expect(DISCOVERY_SORT).toBe("newest")
    expect(DISCOVERY_CURSOR_SCHEMA_VERSION).toBe(1)
  })

  it("represents authoritative empty data separately from an error envelope", () => {
    const page: DiscoveryPageV1 = {
      data: [],
      meta: {
        apiVersion: "v1",
        requestId: "request-1",
        serverTime: "2026-08-11T12:00:00.000Z",
        page: { nextCursor: null, hasMore: false },
      },
    }
    expect(page.data).toEqual([])
    expect(page.meta.page).toEqual({ nextCursor: null, hasMore: false })
  })
})
