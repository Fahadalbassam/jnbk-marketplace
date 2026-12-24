export const SHOP_SELL_CAPABILITY = "shop.sell" as const
export const LISTING_CREATE_CAPABILITY = "listing.create" as const
export const LISTING_MANAGE_CAPABILITY = "listing.manage" as const
export const LISTING_PUBLISH_CAPABILITY = "listing.publish" as const

export const SHOP_CAPABILITY_CODES = Object.freeze([
  SHOP_SELL_CAPABILITY,
  LISTING_CREATE_CAPABILITY,
  LISTING_MANAGE_CAPABILITY,
  LISTING_PUBLISH_CAPABILITY,
] as const)

export type ShopCapabilityCode = (typeof SHOP_CAPABILITY_CODES)[number]
export type ShopCapabilityClassification = "workspace" | "action"

export type ShopCapabilityMetadata = Readonly<{
  code: ShopCapabilityCode
  classification: ShopCapabilityClassification
  workspace: "shop_seller"
}>

export const SHOP_CAPABILITY_REGISTRY = Object.freeze({
  [SHOP_SELL_CAPABILITY]: Object.freeze({
    code: SHOP_SELL_CAPABILITY,
    classification: "workspace",
    workspace: "shop_seller",
  }),
  [LISTING_CREATE_CAPABILITY]: Object.freeze({
    code: LISTING_CREATE_CAPABILITY,
    classification: "action",
    workspace: "shop_seller",
  }),
  [LISTING_MANAGE_CAPABILITY]: Object.freeze({
    code: LISTING_MANAGE_CAPABILITY,
    classification: "action",
    workspace: "shop_seller",
  }),
  [LISTING_PUBLISH_CAPABILITY]: Object.freeze({
    code: LISTING_PUBLISH_CAPABILITY,
    classification: "action",
    workspace: "shop_seller",
  }),
} as const satisfies Readonly<Record<ShopCapabilityCode, ShopCapabilityMetadata>>)

export function isShopCapabilityCode(
  value: unknown
): value is ShopCapabilityCode {
  return (
    typeof value === "string" &&
    (SHOP_CAPABILITY_CODES as readonly string[]).includes(value)
  )
}
