import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  createDiscoveryCartState,
  discoveryCartReducer,
  EMPTY_DISCOVERY_CART,
} from "@/features/discovery-cart/cart-store"
import type { DiscoveryCartItem } from "@/features/discovery-cart/types"
import { getDevelopmentCartInitialItems } from "@/features/discovery-preview/fixtures"

const firstItem: DiscoveryCartItem = {
  id: "listing-1",
  title: "Brass coffee set",
  priceReference: "SAR 420",
  location: "Riyadh",
  category: "Home décor",
}

const secondItem: DiscoveryCartItem = {
  id: "listing-2",
  title: "Desk organizer",
  priceReference: "SAR 95",
  location: "Jeddah",
  category: "Workspace",
}

describe("discovery cart store", () => {
  it("creates a bounded state with duplicate listing IDs removed", () => {
    expect(
      createDiscoveryCartState([firstItem, firstItem, secondItem])
    ).toEqual({
      items: [firstItem, secondItem],
    })
  })

  it("adds unique references and preserves identity for a duplicate", () => {
    const empty = createDiscoveryCartState()
    const added = discoveryCartReducer(empty, {
      type: "add",
      item: firstItem,
    })
    const duplicate = discoveryCartReducer(added, {
      type: "add",
      item: firstItem,
    })

    expect(added.items).toEqual([firstItem])
    expect(duplicate).toBe(added)
  })

  it("removes a reference and clears all preview state", () => {
    const state = createDiscoveryCartState([firstItem, secondItem])
    const removed = discoveryCartReducer(state, {
      type: "remove",
      id: firstItem.id,
    })

    expect(removed.items).toEqual([secondItem])
    expect(discoveryCartReducer(removed, { type: "clear" })).toBe(
      EMPTY_DISCOVERY_CART
    )
  })

  it("seeds only a development preview and defaults production to empty", () => {
    expect(getDevelopmentCartInitialItems("en", "development")).toHaveLength(1)
    expect(getDevelopmentCartInitialItems("en", "production")).toEqual([])
    expect(getDevelopmentCartInitialItems("ar", "production")).toEqual([])
  })

  it("contains no network, browser persistence, provider, or managed-commerce adapter", () => {
    const source = [
      "features/discovery-cart/cart-store.ts",
      "features/discovery-cart/cart-provider.tsx",
      "features/discovery-cart/cart-button.tsx",
      "features/discovery-cart/cart-page.tsx",
    ]
      .map((path) => readFileSync(path, "utf8"))
      .join("\n")

    expect(source).not.toMatch(
      /fetch\(|axios|localStorage|sessionStorage|document\.cookie|\/api\/|mongodb|stripe|checkout|payment|shipping method|order creation|escrow|refund|payout/i
    )
  })
})
