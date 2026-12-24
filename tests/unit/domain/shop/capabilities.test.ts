import { describe, expect, it } from "vitest"

import {
  LISTING_CREATE_CAPABILITY,
  LISTING_MANAGE_CAPABILITY,
  LISTING_PUBLISH_CAPABILITY,
  SHOP_CAPABILITY_CODES,
  SHOP_CAPABILITY_REGISTRY,
  SHOP_SELL_CAPABILITY,
  isShopCapabilityCode,
} from "@/lib/domain/shop/capabilities"

describe("Shop capability registry", () => {
  it("publishes the exact executable v1 capability codes", () => {
    expect(SHOP_SELL_CAPABILITY).toBe("shop.sell")
    expect(LISTING_CREATE_CAPABILITY).toBe("listing.create")
    expect(LISTING_MANAGE_CAPABILITY).toBe("listing.manage")
    expect(LISTING_PUBLISH_CAPABILITY).toBe("listing.publish")
    expect(SHOP_CAPABILITY_CODES).toEqual([
      "shop.sell",
      "listing.create",
      "listing.manage",
      "listing.publish",
    ])
  })

  it("classifies only shop.sell as workspace authority", () => {
    expect(SHOP_CAPABILITY_REGISTRY).toEqual({
      "shop.sell": {
        code: "shop.sell",
        classification: "workspace",
        workspace: "shop_seller",
      },
      "listing.create": {
        code: "listing.create",
        classification: "action",
        workspace: "shop_seller",
      },
      "listing.manage": {
        code: "listing.manage",
        classification: "action",
        workspace: "shop_seller",
      },
      "listing.publish": {
        code: "listing.publish",
        classification: "action",
        workspace: "shop_seller",
      },
    })

    expect(
      Object.values(SHOP_CAPABILITY_REGISTRY).filter(
        (entry) => entry.classification === "workspace"
      )
    ).toEqual([SHOP_CAPABILITY_REGISTRY[SHOP_SELL_CAPABILITY]])
  })

  it("keeps the finite registry and its entries immutable", () => {
    expect(Object.isFrozen(SHOP_CAPABILITY_CODES)).toBe(true)
    expect(Object.isFrozen(SHOP_CAPABILITY_REGISTRY)).toBe(true)

    for (const code of SHOP_CAPABILITY_CODES) {
      expect(Object.isFrozen(SHOP_CAPABILITY_REGISTRY[code])).toBe(true)
      expect(SHOP_CAPABILITY_REGISTRY[code].code).toBe(code)
    }
  })

  it("recognizes every registered literal", () => {
    for (const code of SHOP_CAPABILITY_CODES) {
      expect(isShopCapabilityCode(code)).toBe(true)
    }
  })

  it.each([
    "",
    "shop",
    "shop.sell ",
    "Shop.sell",
    "shop.admin",
    "listing.create.all",
    "services.provider",
    null,
    undefined,
    1,
    {},
    ["shop.sell"],
  ])("fails closed for an unregistered value: %j", (value) => {
    expect(isShopCapabilityCode(value)).toBe(false)
  })
})
