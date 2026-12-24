import "server-only"

import { cache } from "react"

import type { Db } from "mongodb"

import {
  buildCredentialMethodSummary,
  buildUnknownCredentialMethodSummary,
  type CredentialMethod,
} from "@/lib/account/credential-method"
import {
  createMarketplaceWorkspaceAuthorityDependencies,
  evaluateMarketplaceWorkspaceAuthority,
  type MarketplaceWorkspaceAuthorityDependencies,
} from "@/lib/account/marketplace-workspace-authority"
import {
  getAuthenticatedAccountApiContext,
  type AccountApiContextResult,
  type AuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import type { AppConfig } from "@/lib/config/schema"
import { connectMongo } from "@/lib/db/client"
import type { AddressProjection } from "@/lib/db/repositories/address-document"
import type { IdentityLinkLookupProjection } from "@/lib/db/repositories/identity-link-document"
import type { NotificationPreferencesProjection } from "@/lib/db/repositories/notification-preferences-document"
import type { ProfileSelfProjection } from "@/lib/db/repositories/profile-document"
import { toSafeProfileDisplayName } from "@/lib/profile/display-name"
import type { RepositoryResult } from "@/lib/db/repositories/repository.types"
import {
  policyUnavailableMarketplaceWorkspaceAuthority,
  type MarketplaceWorkspaceAuthoritySnapshot,
  type ServicesProviderWorkspaceAuthority,
  type ShopSellerWorkspaceAuthority,
} from "@/lib/domain/marketplace/workspace-capabilities"
import type { Locale } from "@/lib/i18n/locales"

export const WORKSPACE_SUMMARY_AVAILABILITIES = Object.freeze([
  "AVAILABLE",
  "UNAVAILABLE",
  "NOT_IMPLEMENTED",
  "NOT_ACTIVATED",
  "REQUIRES_CAPABILITY",
  "NEEDS_SETUP",
] as const)

export type WorkspaceSummaryAvailabilityV1 =
  (typeof WORKSPACE_SUMMARY_AVAILABILITIES)[number]

export type WorkspaceActionSummaryV1 = Readonly<{
  authority: WorkspaceSummaryAvailabilityV1
  surface: WorkspaceSummaryAvailabilityV1
}>

export type WorkspaceProfileSummaryV1 = Readonly<{
  availability: "AVAILABLE" | "UNAVAILABLE"
  completionState: "AVAILABLE" | "NEEDS_SETUP" | "UNAVAILABLE"
  displayName: string | null
  avatarUrl: string | null
}>

export type WorkspaceCredentialSummaryV1 = Readonly<{
  availability: "AVAILABLE" | "UNAVAILABLE"
  completionState: "AVAILABLE" | "NEEDS_SETUP" | "UNAVAILABLE"
  method: CredentialMethod
  canUsePasswordLogin: boolean
  canAddPasswordLogin: boolean
}>

export type WorkspaceNotificationSummaryV1 = Readonly<{
  availability: "AVAILABLE" | "UNAVAILABLE"
  completionState: "AVAILABLE" | "NEEDS_SETUP" | "UNAVAILABLE"
  persisted: boolean | null
}>

export type WorkspaceBuyerAddressSummaryV1 = Readonly<{
  availability: "AVAILABLE" | "UNAVAILABLE"
  completionState: "AVAILABLE" | "NEEDS_SETUP" | "UNAVAILABLE"
  ready: boolean | null
}>

export type WorkspaceSetupProgressV1 =
  | Readonly<{
      availability: "AVAILABLE"
      completed: number
      total: 4
      percentage: number
    }>
  | Readonly<{
      availability: "UNAVAILABLE"
      completed: null
      total: 4
      percentage: null
    }>

export type WorkspaceRouteActionIdV1 =
  | "OPEN_PROFILE"
  | "OPEN_SECURITY"
  | "OPEN_BUYER_ADDRESSES"
  | "OPEN_NOTIFICATIONS"
  | "BROWSE_PRODUCTS"
  | "BROWSE_SERVICES"

export type WorkspaceRouteHrefV1 =
  | `/${Locale}/dashboard/profile`
  | `/${Locale}/dashboard/settings/security`
  | `/${Locale}/dashboard/settings/addresses`
  | `/${Locale}/dashboard/settings/notifications`
  | `/${Locale}/shop`
  | `/${Locale}/services`

export type WorkspaceRouteActionV1 = Readonly<{
  id: WorkspaceRouteActionIdV1
  href: WorkspaceRouteHrefV1
}>

export type WorkspaceAttentionTaskIdV1 =
  | "COMPLETE_PROFILE"
  | "REVIEW_CREDENTIAL"
  | "ADD_BUYER_ADDRESS"
  | "SET_NOTIFICATION_PREFERENCES"

export type WorkspaceAttentionTaskV1 = Readonly<{
  id: WorkspaceAttentionTaskIdV1
  action: WorkspaceRouteActionV1
}>

export type WorkspaceSummaryV1 = Readonly<{
  version: 1
  profile: WorkspaceProfileSummaryV1
  credential: WorkspaceCredentialSummaryV1
  notificationPreferences: WorkspaceNotificationSummaryV1
  buyerAddress: WorkspaceBuyerAddressSummaryV1
  setupProgress: WorkspaceSetupProgressV1
  needsAttention: readonly WorkspaceAttentionTaskV1[]
  quickActions: readonly WorkspaceRouteActionV1[]
  buyerClient: Readonly<{
    authority: "AVAILABLE"
    surface: "AVAILABLE"
  }>
  shopSeller: Readonly<{
    authority: WorkspaceSummaryAvailabilityV1
    surface: "NOT_IMPLEMENTED"
    createListing: WorkspaceActionSummaryV1
    manageListings: WorkspaceActionSummaryV1
    publishListing: WorkspaceActionSummaryV1
  }>
  servicesProvider: Readonly<{
    authority: WorkspaceSummaryAvailabilityV1
    surface: "NOT_IMPLEMENTED"
    readiness: WorkspaceSummaryAvailabilityV1
    publishService: WorkspaceActionSummaryV1
  }>
}>

export type MarketplaceWorkspaceSummaryDependencies = Readonly<{
  getAuthenticatedContext: () => Promise<AccountApiContextResult>
  getDatabase: (config: AppConfig) => Promise<Db>
  createAuthorityDependencies: (
    db: Db
  ) => MarketplaceWorkspaceAuthorityDependencies
  evaluateAuthority: typeof evaluateMarketplaceWorkspaceAuthority
}>

export type WorkspaceAccountFactsV1 = Readonly<{
  profile: WorkspaceProfileSummaryV1
  credential: WorkspaceCredentialSummaryV1
  notificationPreferences: WorkspaceNotificationSummaryV1
  buyerAddress: WorkspaceBuyerAddressSummaryV1
}>

const NOT_IMPLEMENTED_SURFACE = "NOT_IMPLEMENTED" as const
const SETUP_TOTAL = 4 as const

function freezeAction(
  authority: WorkspaceSummaryAvailabilityV1
): WorkspaceActionSummaryV1 {
  return Object.freeze({
    authority,
    surface: NOT_IMPLEMENTED_SURFACE,
  })
}

function projectShopAuthority(
  shop: ShopSellerWorkspaceAuthority
): WorkspaceSummaryAvailabilityV1 {
  if (shop.state === "ACTIVE" && shop.workspaceGranted) return "AVAILABLE"
  if (shop.state === "NOT_ACTIVATED") return "NOT_ACTIVATED"
  return "UNAVAILABLE"
}

function projectShopAction(
  shop: ShopSellerWorkspaceAuthority,
  allowed: boolean
): WorkspaceSummaryAvailabilityV1 {
  const workspaceAuthority = projectShopAuthority(shop)
  if (workspaceAuthority !== "AVAILABLE") return workspaceAuthority
  return allowed ? "AVAILABLE" : "REQUIRES_CAPABILITY"
}

function projectProviderAuthority(
  provider: ServicesProviderWorkspaceAuthority
): WorkspaceSummaryAvailabilityV1 {
  if (provider.state === "NOT_ACTIVATED") return "NOT_ACTIVATED"
  if (provider.state === "CANDIDATE") return "NEEDS_SETUP"
  if (provider.state === "ACTIVE" && provider.workspaceGranted) {
    return "AVAILABLE"
  }
  return "UNAVAILABLE"
}

function projectProviderReadiness(
  provider: ServicesProviderWorkspaceAuthority
): WorkspaceSummaryAvailabilityV1 {
  const workspaceAuthority = projectProviderAuthority(provider)
  if (
    workspaceAuthority === "NOT_ACTIVATED" ||
    workspaceAuthority === "UNAVAILABLE"
  ) {
    if (provider.readinessAvailability === "SOURCE_NOT_IMPLEMENTED") {
      return "NOT_IMPLEMENTED"
    }
    return workspaceAuthority
  }

  if (provider.readinessAvailability === "SOURCE_NOT_IMPLEMENTED") {
    return "NOT_IMPLEMENTED"
  }
  if (
    provider.readinessAvailability === "SOURCE_UNAVAILABLE" ||
    provider.readinessAvailability === "SOURCE_INVALID"
  ) {
    return "UNAVAILABLE"
  }
  if (provider.readinessAvailability === "AVAILABLE") {
    return provider.canAttemptPublishService ? "AVAILABLE" : "NEEDS_SETUP"
  }

  return provider.workspaceGranted ? "REQUIRES_CAPABILITY" : "NEEDS_SETUP"
}

async function safeRepositoryRead<T>(
  read: () => Promise<RepositoryResult<T>>
): Promise<RepositoryResult<T> | null> {
  try {
    return await read()
  } catch {
    return null
  }
}

function unavailableProfile(): WorkspaceProfileSummaryV1 {
  return Object.freeze({
    availability: "UNAVAILABLE",
    completionState: "UNAVAILABLE",
    displayName: null,
    avatarUrl: null,
  })
}

function projectProfile(
  result: RepositoryResult<ProfileSelfProjection | null> | null,
  ownerUserId: string
): WorkspaceProfileSummaryV1 {
  if (!result?.ok) return unavailableProfile()
  if (result.value?.userId !== undefined && result.value.userId !== ownerUserId) {
    return unavailableProfile()
  }

  const profile = result.value
  const displayName = toSafeProfileDisplayName(profile?.displayName)
  const complete = Boolean(
      profile &&
      profile.state === "active" &&
      displayName &&
      profile.bio.trim().length > 0
  )
  const usable = !profile || profile.state === "draft" || profile.state === "active"

  return Object.freeze({
    availability: "AVAILABLE",
    completionState: usable
      ? complete
        ? "AVAILABLE"
        : "NEEDS_SETUP"
      : "UNAVAILABLE",
    displayName,
    // No current read authority resolves an upload identifier to a safe URL.
    avatarUrl: null,
  })
}

function unavailableCredential(): WorkspaceCredentialSummaryV1 {
  const unknown = buildUnknownCredentialMethodSummary()
  return Object.freeze({
    availability: "UNAVAILABLE",
    completionState: "UNAVAILABLE",
    method: unknown.credentialMethod,
    canUsePasswordLogin: unknown.canUsePasswordLogin,
    canAddPasswordLogin: unknown.canAddPasswordLogin,
  })
}

function projectCredential(
  result: RepositoryResult<IdentityLinkLookupProjection | null> | null,
  ownerUserId: string
): WorkspaceCredentialSummaryV1 {
  if (!result?.ok) return unavailableCredential()
  if (result.value && result.value.userId !== ownerUserId) {
    return unavailableCredential()
  }

  const method =
    result.value?.status === "active"
      ? buildCredentialMethodSummary(result.value.connection)
      : buildUnknownCredentialMethodSummary()
  const complete =
    result.value?.status === "active" && method.credentialMethod !== "unknown"

  return Object.freeze({
    availability: "AVAILABLE",
    completionState: complete ? "AVAILABLE" : "NEEDS_SETUP",
    method: method.credentialMethod,
    canUsePasswordLogin: method.canUsePasswordLogin,
    canAddPasswordLogin: method.canAddPasswordLogin,
  })
}

function projectNotifications(
  result: RepositoryResult<NotificationPreferencesProjection | null> | null,
  ownerUserId: string
): WorkspaceNotificationSummaryV1 {
  if (!result?.ok || (result.value && result.value.ownerUserId !== ownerUserId)) {
    return Object.freeze({
      availability: "UNAVAILABLE",
      completionState: "UNAVAILABLE",
      persisted: null,
    })
  }

  const persisted = result.value !== null
  return Object.freeze({
    availability: "AVAILABLE",
    // Version-0 defaults are the effective, ready preference state until the
    // owner explicitly changes them. Persistence remains separately visible.
    completionState: "AVAILABLE",
    persisted,
  })
}

function projectBuyerAddress(
  result: RepositoryResult<readonly AddressProjection[]> | null,
  ownerUserId: string
): WorkspaceBuyerAddressSummaryV1 {
  if (
    !result?.ok ||
    !Array.isArray(result.value) ||
    result.value.some(
      (address) =>
        address.ownerUserId !== ownerUserId ||
        address.purpose !== "buyer_destination"
    )
  ) {
    return Object.freeze({
      availability: "UNAVAILABLE",
      completionState: "UNAVAILABLE",
      ready: null,
    })
  }

  const ready = result.value.length > 0
  return Object.freeze({
    availability: "AVAILABLE",
    completionState: ready ? "AVAILABLE" : "NEEDS_SETUP",
    ready,
  })
}

async function readSafeAccountFacts(
  context: AuthenticatedAccountApiContext
): Promise<WorkspaceAccountFactsV1> {
  const owner = { ownerUserId: context.principal.userId } as const
  const [profile, credential, notificationPreferences, buyerAddresses] =
    await Promise.all([
      safeRepositoryRead(() =>
        context.repositories.profiles.findByOwner(
          context.repositoryContext,
          owner
        )
      ),
      safeRepositoryRead(() =>
        context.repositories.identityLinks.findByLinkId(
          context.repositoryContext,
          context.principal.identityLinkId
        )
      ),
      safeRepositoryRead(() =>
        context.repositories.notificationPreferences.findByOwner(
          context.repositoryContext,
          owner
        )
      ),
      safeRepositoryRead(() =>
        context.repositories.addresses.listByOwnerAndPurpose(
          context.repositoryContext,
          owner,
          "buyer_destination"
        )
      ),
    ])

  return Object.freeze({
    profile: projectProfile(profile, context.principal.userId),
    credential: projectCredential(credential, context.principal.userId),
    notificationPreferences: projectNotifications(
      notificationPreferences,
      context.principal.userId
    ),
    buyerAddress: projectBuyerAddress(
      buyerAddresses,
      context.principal.userId
    ),
  })
}

function projectSetupProgress(
  facts: WorkspaceAccountFactsV1
): WorkspaceSetupProgressV1 {
  const completionStates = [
    facts.profile.completionState,
    facts.credential.completionState,
    facts.notificationPreferences.completionState,
    facts.buyerAddress.completionState,
  ] as const

  if (completionStates.includes("UNAVAILABLE")) {
    return Object.freeze({
      availability: "UNAVAILABLE",
      completed: null,
      total: SETUP_TOTAL,
      percentage: null,
    })
  }

  const completed = completionStates.filter(
    (state) => state === "AVAILABLE"
  ).length
  return Object.freeze({
    availability: "AVAILABLE",
    completed,
    total: SETUP_TOTAL,
    percentage: Math.round((completed / SETUP_TOTAL) * 100),
  })
}

function action(
  locale: Locale,
  id: WorkspaceRouteActionIdV1
): WorkspaceRouteActionV1 {
  const hrefs: Record<WorkspaceRouteActionIdV1, WorkspaceRouteHrefV1> = {
    OPEN_PROFILE: `/${locale}/dashboard/profile`,
    OPEN_SECURITY: `/${locale}/dashboard/settings/security`,
    OPEN_BUYER_ADDRESSES: `/${locale}/dashboard/settings/addresses`,
    OPEN_NOTIFICATIONS: `/${locale}/dashboard/settings/notifications`,
    BROWSE_PRODUCTS: `/${locale}/shop`,
    BROWSE_SERVICES: `/${locale}/services`,
  }
  return Object.freeze({ id, href: hrefs[id] })
}

function projectNeedsAttention(
  locale: Locale,
  facts: WorkspaceAccountFactsV1
): readonly WorkspaceAttentionTaskV1[] {
  const tasks: WorkspaceAttentionTaskV1[] = []

  if (facts.profile.completionState === "NEEDS_SETUP") {
    tasks.push(
      Object.freeze({
        id: "COMPLETE_PROFILE",
        action: action(locale, "OPEN_PROFILE"),
      })
    )
  }
  if (facts.credential.completionState === "NEEDS_SETUP") {
    tasks.push(
      Object.freeze({
        id: "REVIEW_CREDENTIAL",
        action: action(locale, "OPEN_SECURITY"),
      })
    )
  }
  if (facts.buyerAddress.completionState === "NEEDS_SETUP") {
    tasks.push(
      Object.freeze({
        id: "ADD_BUYER_ADDRESS",
        action: action(locale, "OPEN_BUYER_ADDRESSES"),
      })
    )
  }
  if (facts.notificationPreferences.completionState === "NEEDS_SETUP") {
    tasks.push(
      Object.freeze({
        id: "SET_NOTIFICATION_PREFERENCES",
        action: action(locale, "OPEN_NOTIFICATIONS"),
      })
    )
  }

  return Object.freeze(tasks)
}

function projectQuickActions(
  locale: Locale,
  needsAttention: readonly WorkspaceAttentionTaskV1[]
): readonly WorkspaceRouteActionV1[] {
  const unique = new Map<WorkspaceRouteActionIdV1, WorkspaceRouteActionV1>()
  for (const task of needsAttention) {
    unique.set(task.action.id, task.action)
  }
  for (const id of ["BROWSE_PRODUCTS", "BROWSE_SERVICES"] as const) {
    unique.set(id, action(locale, id))
  }
  return Object.freeze([...unique.values()])
}

export function projectMarketplaceWorkspaceSummaryV1(input: Readonly<{
  locale: Locale
  authority: MarketplaceWorkspaceAuthoritySnapshot
  account: WorkspaceAccountFactsV1
}>): WorkspaceSummaryV1 {
  const shopAuthority = projectShopAuthority(input.authority.shopSeller)
  const providerAuthority = projectProviderAuthority(
    input.authority.servicesProvider
  )
  const providerReadiness = projectProviderReadiness(
    input.authority.servicesProvider
  )
  const needsAttention = projectNeedsAttention(input.locale, input.account)

  return Object.freeze({
    version: 1,
    profile: input.account.profile,
    credential: input.account.credential,
    notificationPreferences: input.account.notificationPreferences,
    buyerAddress: input.account.buyerAddress,
    setupProgress: projectSetupProgress(input.account),
    needsAttention,
    quickActions: projectQuickActions(input.locale, needsAttention),
    buyerClient: Object.freeze({
      authority: "AVAILABLE",
      surface: "AVAILABLE",
    }),
    shopSeller: Object.freeze({
      authority: shopAuthority,
      surface: NOT_IMPLEMENTED_SURFACE,
      createListing: freezeAction(
        projectShopAction(
          input.authority.shopSeller,
          input.authority.shopSeller.canCreateListing
        )
      ),
      manageListings: freezeAction(
        projectShopAction(
          input.authority.shopSeller,
          input.authority.shopSeller.canManageListing
        )
      ),
      publishListing: freezeAction(
        projectShopAction(
          input.authority.shopSeller,
          input.authority.shopSeller.canPublishListing
        )
      ),
    }),
    servicesProvider: Object.freeze({
      authority: providerAuthority,
      surface: NOT_IMPLEMENTED_SURFACE,
      readiness: providerReadiness,
      publishService: freezeAction(providerReadiness),
    }),
  })
}

const defaultDependencies: MarketplaceWorkspaceSummaryDependencies = {
  getAuthenticatedContext: () => getAuthenticatedAccountApiContext(),
  getDatabase: async (config) => {
    const client = await connectMongo()
    return client.db(config.mongodb.dbName)
  },
  createAuthorityDependencies: createMarketplaceWorkspaceAuthorityDependencies,
  evaluateAuthority: evaluateMarketplaceWorkspaceAuthority,
}

async function readAuthority(
  context: AuthenticatedAccountApiContext,
  dependencies: MarketplaceWorkspaceSummaryDependencies
): Promise<MarketplaceWorkspaceAuthoritySnapshot> {
  try {
    const db = await dependencies.getDatabase(context.config)
    return await dependencies.evaluateAuthority(
      {
        principal: context.principal,
        repositoryContext: context.repositoryContext,
      },
      dependencies.createAuthorityDependencies(db)
    )
  } catch {
    return policyUnavailableMarketplaceWorkspaceAuthority()
  }
}

export async function loadMarketplaceWorkspaceSummaryV1(
  locale: Locale,
  dependencies: MarketplaceWorkspaceSummaryDependencies = defaultDependencies
): Promise<WorkspaceSummaryV1> {
  const context = await dependencies.getAuthenticatedContext()
  if (!context.ok) {
    throw new Error("Marketplace workspace summary could not be loaded.")
  }

  const [authority, account] = await Promise.all([
    readAuthority(context, dependencies),
    readSafeAccountFacts(context),
  ])

  return projectMarketplaceWorkspaceSummaryV1({ locale, authority, account })
}

export const getMarketplaceWorkspaceSummaryV1 = cache((locale: Locale) =>
  loadMarketplaceWorkspaceSummaryV1(locale)
)
