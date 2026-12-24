import { describe, expect, it } from "vitest"

import {
  MARKETPLACE_ACCOUNT_SCOPE,
  MARKETPLACE_CAPABILITY_CODES,
  evaluateShopSellerWorkspaceAuthority,
  hasMarketplaceCapability,
  isMarketplaceCapabilityCode,
  isProviderMarketplaceCapability,
  isShopMarketplaceCapability,
  policyUnavailableMarketplaceWorkspaceAuthority,
  type MarketplaceCapabilityCode,
  type MarketplaceCapabilitySourceStatus,
} from "@/lib/domain/marketplace/workspace-capabilities"
import {
  LISTING_CREATE_CAPABILITY,
  LISTING_MANAGE_CAPABILITY,
  LISTING_PUBLISH_CAPABILITY,
  SHOP_SELL_CAPABILITY,
} from "@/lib/domain/shop/capabilities"

const ALL_SHOP_CAPABILITIES = Object.freeze([
  SHOP_SELL_CAPABILITY,
  LISTING_CREATE_CAPABILITY,
  LISTING_MANAGE_CAPABILITY,
  LISTING_PUBLISH_CAPABILITY,
] as const)

function evaluateShop(input?: {
  accountState?:
    | "pending"
    | "enabled"
    | "restricted"
    | "suspended"
    | "deletion_pending"
    | "deleted"
  capabilitySourceStatus?: MarketplaceCapabilitySourceStatus
  capabilityCodes?: readonly MarketplaceCapabilityCode[]
}) {
  return evaluateShopSellerWorkspaceAuthority({
    accountState: input?.accountState ?? "enabled",
    capabilitySourceStatus: input?.capabilitySourceStatus ?? "AVAILABLE",
    capabilityCodes: input?.capabilityCodes ?? Object.freeze([]),
  })
}

function expectAllShopAuthorityDenied(
  result: ReturnType<typeof evaluateShopSellerWorkspaceAuthority>
) {
  expect(result).toMatchObject({
    workspaceGranted: false,
    canCreateListing: false,
    canManageListing: false,
    canPublishListing: false,
  })
}

describe("marketplace capability registry and account scope", () => {
  it("defines one exact account-wide marketplace scope", () => {
    expect(MARKETPLACE_ACCOUNT_SCOPE).toEqual({
      scopeType: "account",
      scopeId: null,
    })
    expect(Object.isFrozen(MARKETPLACE_ACCOUNT_SCOPE)).toBe(true)
  })

  it("combines only the finite Shop and Services capability codes", () => {
    expect(MARKETPLACE_CAPABILITY_CODES).toEqual([
      "shop.sell",
      "listing.create",
      "listing.manage",
      "listing.publish",
      "services.provider",
      "service.publish",
    ])
    expect(Object.isFrozen(MARKETPLACE_CAPABILITY_CODES)).toBe(true)
  })

  it("partitions registered marketplace codes by domain", () => {
    for (const code of MARKETPLACE_CAPABILITY_CODES) {
      expect(isMarketplaceCapabilityCode(code)).toBe(true)
      expect(
        isShopMarketplaceCapability(code) !==
          isProviderMarketplaceCapability(code)
      ).toBe(true)
    }

    expect(isShopMarketplaceCapability("shop.sell")).toBe(true)
    expect(isShopMarketplaceCapability("services.provider")).toBe(false)
    expect(isProviderMarketplaceCapability("services.provider")).toBe(true)
    expect(isProviderMarketplaceCapability("listing.publish")).toBe(false)
  })

  it.each([
    "",
    "shop.sell ",
    "SHOP.SELL",
    "shop.admin",
    "listing.delete",
    "services.moderate",
    "provider.review",
    null,
    undefined,
    false,
    {},
  ])("fails closed for an unknown marketplace code: %j", (value) => {
    expect(isMarketplaceCapabilityCode(value)).toBe(false)
  })

  it("uses exact membership without capability implication", () => {
    expect(
      hasMarketplaceCapability(
        [SHOP_SELL_CAPABILITY],
        SHOP_SELL_CAPABILITY
      )
    ).toBe(true)
    expect(
      hasMarketplaceCapability(
        [SHOP_SELL_CAPABILITY],
        LISTING_PUBLISH_CAPABILITY
      )
    ).toBe(false)
  })
})

describe("Shop seller workspace authority", () => {
  it("keeps an ordinary buyer in the non-error NOT_ACTIVATED state", () => {
    const result = evaluateShop()

    expect(result.state).toBe("NOT_ACTIVATED")
    expectAllShopAuthorityDenied(result)
    expect(Object.isFrozen(result)).toBe(true)
  })

  it("does not let listing action grants create seller workspace authority", () => {
    const result = evaluateShop({
      capabilityCodes: [
        LISTING_CREATE_CAPABILITY,
        LISTING_MANAGE_CAPABILITY,
        LISTING_PUBLISH_CAPABILITY,
      ],
    })

    expect(result.state).toBe("NOT_ACTIVATED")
    expectAllShopAuthorityDenied(result)
  })

  it("grants only workspace access for shop.sell alone", () => {
    expect(
      evaluateShop({ capabilityCodes: [SHOP_SELL_CAPABILITY] })
    ).toEqual({
      state: "ACTIVE",
      workspaceGranted: true,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  })

  it.each([
    [LISTING_CREATE_CAPABILITY, "canCreateListing"],
    [LISTING_MANAGE_CAPABILITY, "canManageListing"],
    [LISTING_PUBLISH_CAPABILITY, "canPublishListing"],
  ] as const)("requires the separate %s grant", (capability, allowedField) => {
    const result = evaluateShop({
      capabilityCodes: [SHOP_SELL_CAPABILITY, capability],
    })

    expect(result.state).toBe("ACTIVE")
    expect(result.workspaceGranted).toBe(true)
    expect(result[allowedField]).toBe(true)

    for (const field of [
      "canCreateListing",
      "canManageListing",
      "canPublishListing",
    ] as const) {
      expect(result[field]).toBe(field === allowedField)
    }
  })

  it("grants all Shop decisions only when all four grants are present", () => {
    expect(evaluateShop({ capabilityCodes: ALL_SHOP_CAPABILITIES })).toEqual({
      state: "ACTIVE",
      workspaceGranted: true,
      canCreateListing: true,
      canManageListing: true,
      canPublishListing: true,
    })
  })

  it.each([
    "pending",
    "restricted",
    "suspended",
    "deletion_pending",
    "deleted",
  ] as const)(
    "denies every Shop decision for a %s account even with all grants",
    (accountState) => {
      const result = evaluateShop({
        accountState,
        capabilityCodes: ALL_SHOP_CAPABILITIES,
      })

      expect(result.state).toBe("ACCOUNT_BLOCKED")
      expectAllShopAuthorityDenied(result)
    }
  )

  it.each(["UNAVAILABLE", "INVALID"] as const)(
    "fails closed when the capability source is %s",
    (capabilitySourceStatus) => {
      const result = evaluateShop({
        capabilitySourceStatus,
        capabilityCodes: ALL_SHOP_CAPABILITIES,
      })

      expect(result.state).toBe("POLICY_UNAVAILABLE")
      expectAllShopAuthorityDenied(result)
    }
  )

  it("distinguishes no grant from policy-source failure", () => {
    expect(evaluateShop().state).toBe("NOT_ACTIVATED")
    expect(
      evaluateShop({ capabilitySourceStatus: "UNAVAILABLE" }).state
    ).toBe("POLICY_UNAVAILABLE")
  })

  it("does not treat provider or unknown codes as Shop authority", () => {
    const unknownCode = "shop.superuser" as MarketplaceCapabilityCode
    const result = evaluateShop({
      capabilityCodes: ["services.provider", "service.publish", unknownCode],
    })

    expect(result.state).toBe("NOT_ACTIVATED")
    expectAllShopAuthorityDenied(result)
  })

  it("keeps duplicate grants deterministic", () => {
    expect(
      evaluateShop({
        capabilityCodes: [
          SHOP_SELL_CAPABILITY,
          LISTING_CREATE_CAPABILITY,
          SHOP_SELL_CAPABILITY,
          LISTING_CREATE_CAPABILITY,
        ],
      })
    ).toEqual({
      state: "ACTIVE",
      workspaceGranted: true,
      canCreateListing: true,
      canManageListing: false,
      canPublishListing: false,
    })
  })

  it("builds a finite fail-closed marketplace snapshot", () => {
    const snapshot = policyUnavailableMarketplaceWorkspaceAuthority(
      "SOURCE_NOT_IMPLEMENTED"
    )

    expect(snapshot).toEqual({
      buyerClient: { available: true },
      shopSeller: {
        state: "POLICY_UNAVAILABLE",
        workspaceGranted: false,
        canCreateListing: false,
        canManageListing: false,
        canPublishListing: false,
      },
      servicesProvider: {
        state: "POLICY_SOURCE_UNAVAILABLE",
        workspaceGranted: false,
        canAttemptPublishService: false,
        readinessAvailability: "SOURCE_NOT_IMPLEMENTED",
      },
    })
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.buyerClient)).toBe(true)
    expect(Object.isFrozen(snapshot.shopSeller)).toBe(true)
    expect(Object.isFrozen(snapshot.servicesProvider)).toBe(true)
  })
})
