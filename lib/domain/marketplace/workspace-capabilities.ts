import {
  PROVIDER_CAPABILITY_CODES,
  type AccountStateProjection,
  type ProviderCapabilityCode,
} from "@/lib/domain/providers/types"
import {
  LISTING_CREATE_CAPABILITY,
  LISTING_MANAGE_CAPABILITY,
  LISTING_PUBLISH_CAPABILITY,
  SHOP_CAPABILITY_CODES,
  SHOP_SELL_CAPABILITY,
  type ShopCapabilityCode,
} from "@/lib/domain/shop/capabilities"

export const MARKETPLACE_ACCOUNT_SCOPE = Object.freeze({
  scopeType: "account",
  scopeId: null,
} as const)

export const MARKETPLACE_CAPABILITY_CODES = Object.freeze([
  ...SHOP_CAPABILITY_CODES,
  ...PROVIDER_CAPABILITY_CODES,
] as const)

export type MarketplaceCapabilityCode =
  (typeof MARKETPLACE_CAPABILITY_CODES)[number]

export type MarketplaceCapabilitySourceStatus =
  | "AVAILABLE"
  | "UNAVAILABLE"
  | "INVALID"

export type ShopSellerWorkspaceState =
  | "NOT_ACTIVATED"
  | "ACTIVE"
  | "ACCOUNT_BLOCKED"
  | "POLICY_UNAVAILABLE"

export type ShopSellerWorkspaceAuthority = Readonly<{
  state: ShopSellerWorkspaceState
  workspaceGranted: boolean
  canCreateListing: boolean
  canManageListing: boolean
  canPublishListing: boolean
}>

export type ServicesProviderWorkspaceState =
  | "NOT_ACTIVATED"
  | "CANDIDATE"
  | "ACTIVE"
  | "ACCOUNT_BLOCKED"
  | "POLICY_SOURCE_UNAVAILABLE"
  | "RESTRICTED"

export type ProviderReadinessAvailability =
  | "NOT_EVALUATED"
  | "AVAILABLE"
  | "SOURCE_NOT_IMPLEMENTED"
  | "SOURCE_UNAVAILABLE"
  | "SOURCE_INVALID"

export type ServicesProviderWorkspaceAuthority = Readonly<{
  state: ServicesProviderWorkspaceState
  workspaceGranted: boolean
  canAttemptPublishService: boolean
  readinessAvailability: ProviderReadinessAvailability
}>

export type MarketplaceWorkspaceAuthoritySnapshot = Readonly<{
  buyerClient: Readonly<{ available: true }>
  shopSeller: ShopSellerWorkspaceAuthority
  servicesProvider: ServicesProviderWorkspaceAuthority
}>

export function isMarketplaceCapabilityCode(
  value: unknown
): value is MarketplaceCapabilityCode {
  return (
    typeof value === "string" &&
    (MARKETPLACE_CAPABILITY_CODES as readonly string[]).includes(value)
  )
}

export function isShopMarketplaceCapability(
  value: MarketplaceCapabilityCode
): value is ShopCapabilityCode {
  return (SHOP_CAPABILITY_CODES as readonly string[]).includes(value)
}

export function isProviderMarketplaceCapability(
  value: MarketplaceCapabilityCode
): value is ProviderCapabilityCode {
  return (PROVIDER_CAPABILITY_CODES as readonly string[]).includes(value)
}

export function hasMarketplaceCapability(
  capabilityCodes: readonly MarketplaceCapabilityCode[],
  capabilityCode: MarketplaceCapabilityCode
): boolean {
  return capabilityCodes.includes(capabilityCode)
}

export function evaluateShopSellerWorkspaceAuthority(input: Readonly<{
  accountState: AccountStateProjection
  capabilitySourceStatus: MarketplaceCapabilitySourceStatus
  capabilityCodes: readonly MarketplaceCapabilityCode[]
}>): ShopSellerWorkspaceAuthority {
  if (input.capabilitySourceStatus !== "AVAILABLE") {
    return Object.freeze({
      state: "POLICY_UNAVAILABLE",
      workspaceGranted: false,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  }

  if (!hasMarketplaceCapability(input.capabilityCodes, SHOP_SELL_CAPABILITY)) {
    return Object.freeze({
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  }

  if (input.accountState !== "enabled") {
    return Object.freeze({
      state: "ACCOUNT_BLOCKED",
      workspaceGranted: false,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  }

  return Object.freeze({
    state: "ACTIVE",
    workspaceGranted: true,
    canCreateListing: hasMarketplaceCapability(
      input.capabilityCodes,
      LISTING_CREATE_CAPABILITY
    ),
    canManageListing: hasMarketplaceCapability(
      input.capabilityCodes,
      LISTING_MANAGE_CAPABILITY
    ),
    canPublishListing: hasMarketplaceCapability(
      input.capabilityCodes,
      LISTING_PUBLISH_CAPABILITY
    ),
  })
}

export function policyUnavailableMarketplaceWorkspaceAuthority(
  providerReadinessAvailability: ProviderReadinessAvailability =
    "SOURCE_UNAVAILABLE"
): MarketplaceWorkspaceAuthoritySnapshot {
  return Object.freeze({
    buyerClient: Object.freeze({ available: true }),
    shopSeller: evaluateShopSellerWorkspaceAuthority({
      accountState: "enabled",
      capabilitySourceStatus: "UNAVAILABLE",
      capabilityCodes: Object.freeze([]),
    }),
    servicesProvider: Object.freeze({
      state: "POLICY_SOURCE_UNAVAILABLE",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: providerReadinessAvailability,
    }),
  })
}
