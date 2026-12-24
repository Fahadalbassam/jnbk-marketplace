import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  loadMarketplaceWorkspaceSummaryV1,
  projectMarketplaceWorkspaceSummaryV1,
  type MarketplaceWorkspaceSummaryDependencies,
  type WorkspaceAccountFactsV1,
} from "@/lib/account/marketplace-workspace-summary"
import type { AccountApiContextResult } from "@/lib/api/v1/account-route-context"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { BASE_PROFILE_DEFAULT_DISPLAY_NAME } from "@/lib/auth/base-profile-completeness"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { AccountApiRepositories } from "@/lib/api/v1/account-route-context"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { MarketplaceWorkspaceAuthoritySnapshot } from "@/lib/domain/marketplace/workspace-capabilities"

const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000641")
const OTHER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000642")

const PRINCIPAL: JnbkPrincipal = Object.freeze({
  userId: OWNER_ID,
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link-private-value",
  authenticatedAt: new Date("2026-08-16T00:00:00.000Z"),
})

const REPOSITORY_CONTEXT: RepositoryContext = Object.freeze({
  requestId: "workspace-summary-request",
  correlationId: "workspace-summary-correlation",
  actorUserId: OWNER_ID,
  securityVersion: 4,
})

const ORDINARY_AUTHORITY: MarketplaceWorkspaceAuthoritySnapshot = Object.freeze({
  buyerClient: Object.freeze({ available: true }),
  shopSeller: Object.freeze({
    state: "NOT_ACTIVATED",
    workspaceGranted: false,
    canCreateListing: false,
    canManageListing: false,
    canPublishListing: false,
  }),
  servicesProvider: Object.freeze({
    state: "NOT_ACTIVATED",
    workspaceGranted: false,
    canAttemptPublishService: false,
    readinessAvailability: "NOT_EVALUATED",
  }),
})

const COMPLETE_ACCOUNT: WorkspaceAccountFactsV1 = Object.freeze({
  profile: Object.freeze({
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    displayName: "Chosen display name",
    avatarUrl: null,
  }),
  credential: Object.freeze({
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    method: "google",
    canUsePasswordLogin: false,
    canAddPasswordLogin: true,
  }),
  notificationPreferences: Object.freeze({
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    persisted: true,
  }),
  buyerAddress: Object.freeze({
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    ready: true,
  }),
})

function project(
  authority: MarketplaceWorkspaceAuthoritySnapshot = ORDINARY_AUTHORITY,
  account: WorkspaceAccountFactsV1 = COMPLETE_ACCOUNT
) {
  return projectMarketplaceWorkspaceSummaryV1({
    locale: "en",
    authority,
    account,
  })
}

describe("WorkspaceSummaryV1 projection", () => {
  it("derives ordered account setup without resource counts or unsupported actions", () => {
    const account: WorkspaceAccountFactsV1 = Object.freeze({
      profile: Object.freeze({
        availability: "AVAILABLE",
        completionState: "NEEDS_SETUP",
        displayName: BASE_PROFILE_DEFAULT_DISPLAY_NAME,
        avatarUrl: null,
      }),
      credential: COMPLETE_ACCOUNT.credential,
      notificationPreferences: Object.freeze({
        availability: "AVAILABLE",
        completionState: "AVAILABLE",
        persisted: false,
      }),
      buyerAddress: Object.freeze({
        availability: "AVAILABLE",
        completionState: "NEEDS_SETUP",
        ready: false,
      }),
    })

    const summary = project(ORDINARY_AUTHORITY, account)

    expect(summary.setupProgress).toEqual({
      availability: "AVAILABLE",
      completed: 2,
      total: 4,
      percentage: 50,
    })
    expect(summary.needsAttention).toEqual([
      {
        id: "COMPLETE_PROFILE",
        action: { id: "OPEN_PROFILE", href: "/en/dashboard/profile" },
      },
      {
        id: "ADD_BUYER_ADDRESS",
        action: {
          id: "OPEN_BUYER_ADDRESSES",
          href: "/en/dashboard/settings/addresses",
        },
      },
    ])
    expect(summary.quickActions.map((entry) => entry.id)).toEqual([
      "OPEN_PROFILE",
      "OPEN_BUYER_ADDRESSES",
      "BROWSE_PRODUCTS",
      "BROWSE_SERVICES",
    ])
    expect(JSON.stringify(summary)).not.toMatch(
      /sellerOrigin|count|orders|inbox|listing.create|service.publish/i
    )
  })

  it("does not turn an unavailable account fact into incomplete progress", () => {
    const account: WorkspaceAccountFactsV1 = Object.freeze({
      ...COMPLETE_ACCOUNT,
      buyerAddress: Object.freeze({
        availability: "UNAVAILABLE",
        completionState: "UNAVAILABLE",
        ready: null,
      }),
    })

    const summary = project(ORDINARY_AUTHORITY, account)

    expect(summary.setupProgress).toEqual({
      availability: "UNAVAILABLE",
      completed: null,
      total: 4,
      percentage: null,
    })
    expect(summary.needsAttention).toEqual([])
  })

  it("keeps Shop workspace, action capability, and route surface truth separate", () => {
    const authority: MarketplaceWorkspaceAuthoritySnapshot = Object.freeze({
      ...ORDINARY_AUTHORITY,
      shopSeller: Object.freeze({
        state: "ACTIVE",
        workspaceGranted: true,
        canCreateListing: true,
        canManageListing: false,
        canPublishListing: false,
      }),
    })

    expect(project(authority).shopSeller).toEqual({
      authority: "AVAILABLE",
      surface: "NOT_IMPLEMENTED",
      createListing: {
        authority: "AVAILABLE",
        surface: "NOT_IMPLEMENTED",
      },
      manageListings: {
        authority: "REQUIRES_CAPABILITY",
        surface: "NOT_IMPLEMENTED",
      },
      publishListing: {
        authority: "REQUIRES_CAPABILITY",
        surface: "NOT_IMPLEMENTED",
      },
    })
  })

  it.each([
    [
      {
        state: "CANDIDATE",
        workspaceGranted: false,
        canAttemptPublishService: false,
        readinessAvailability: "NOT_EVALUATED",
      },
      "NEEDS_SETUP",
      "NEEDS_SETUP",
    ],
    [
      {
        state: "ACTIVE",
        workspaceGranted: true,
        canAttemptPublishService: false,
        readinessAvailability: "NOT_EVALUATED",
      },
      "AVAILABLE",
      "REQUIRES_CAPABILITY",
    ],
    [
      {
        state: "ACTIVE",
        workspaceGranted: true,
        canAttemptPublishService: false,
        readinessAvailability: "AVAILABLE",
      },
      "AVAILABLE",
      "NEEDS_SETUP",
    ],
    [
      {
        state: "ACTIVE",
        workspaceGranted: true,
        canAttemptPublishService: false,
        readinessAvailability: "SOURCE_NOT_IMPLEMENTED",
      },
      "AVAILABLE",
      "NOT_IMPLEMENTED",
    ],
    [
      {
        state: "POLICY_SOURCE_UNAVAILABLE",
        workspaceGranted: false,
        canAttemptPublishService: false,
        readinessAvailability: "SOURCE_UNAVAILABLE",
      },
      "UNAVAILABLE",
      "UNAVAILABLE",
    ],
  ] as const)(
    "projects provider authority and readiness independently",
    (servicesProvider, expectedAuthority, expectedReadiness) => {
      const authority: MarketplaceWorkspaceAuthoritySnapshot = Object.freeze({
        ...ORDINARY_AUTHORITY,
        servicesProvider: Object.freeze(servicesProvider),
      })
      const summary = project(authority)

      expect(summary.servicesProvider.authority).toBe(expectedAuthority)
      expect(summary.servicesProvider.readiness).toBe(expectedReadiness)
      expect(summary.servicesProvider.surface).toBe("NOT_IMPLEMENTED")
      expect(summary.servicesProvider.publishService.surface).toBe(
        "NOT_IMPLEMENTED"
      )
    }
  )
})

describe("WorkspaceSummaryV1 authenticated loader", () => {
  function buildLoaderFixture(options: {
    profileFailure?: boolean
    notificationPersisted?: boolean
  } = {}) {
    const profiles = {
      findByOwner: vi.fn().mockResolvedValue(
        options.profileFailure
          ? repositoryFailure("UNAVAILABLE", "private database detail")
          : repositorySuccess({
              userId: OWNER_ID,
              displayName: BASE_PROFILE_DEFAULT_DISPLAY_NAME,
              bio: "",
              state: "active",
            } as never)
      ),
    }
    const identityLinks = {
      findByLinkId: vi.fn().mockResolvedValue(
        repositorySuccess({
          userId: OWNER_ID,
          status: "active",
          connection: "google-oauth2",
        } as never)
      ),
    }
    const notificationPreferences = {
      findByOwner: vi.fn().mockResolvedValue(
        repositorySuccess(
          options.notificationPersisted === false
            ? null
            : ({ ownerUserId: OWNER_ID } as never)
        )
      ),
      createDefaults: vi.fn(),
    }
    const addresses = {
      listByOwnerAndPurpose: vi
        .fn()
        .mockResolvedValue(repositorySuccess([])),
    }
    const repositories = {
      profiles,
      identityLinks,
      notificationPreferences,
      addresses,
    } as unknown as AccountApiRepositories
    const authenticatedContext: AccountApiContextResult = {
      ok: true,
      config: { mongodb: { dbName: "jnbk-test" } } as AppConfig,
      repositories,
      repositoryContext: REPOSITORY_CONTEXT,
      principal: PRINCIPAL,
      securityVersion: 4,
      webSessionRef: "opaque-session-reference",
      webSession: {} as never,
    }
    const evaluateAuthority = vi.fn().mockResolvedValue(ORDINARY_AUTHORITY)
    const createAuthorityDependencies = vi.fn(
      () => ({}) as MarketplaceWorkspaceSummaryDependencies extends Readonly<{
        createAuthorityDependencies: (db: Db) => infer T
      }>
        ? T
        : never
    )
    const dependencies: MarketplaceWorkspaceSummaryDependencies = {
      getAuthenticatedContext: vi.fn().mockResolvedValue(authenticatedContext),
      getDatabase: vi.fn().mockResolvedValue({} as Db),
      createAuthorityDependencies,
      evaluateAuthority,
    }

    return {
      dependencies,
      evaluateAuthority,
      profiles,
      identityLinks,
      notificationPreferences,
      addresses,
    }
  }

  it("uses the authenticated actor context and performs only read-only owner queries", async () => {
    const fixture = buildLoaderFixture({ notificationPersisted: false })
    const summary = await loadMarketplaceWorkspaceSummaryV1(
      "ar",
      fixture.dependencies
    )

    expect(fixture.evaluateAuthority).toHaveBeenCalledWith(
      {
        principal: PRINCIPAL,
        repositoryContext: REPOSITORY_CONTEXT,
      },
      expect.any(Object)
    )
    expect(REPOSITORY_CONTEXT.actorUserId).toBe(PRINCIPAL.userId)
    expect(fixture.profiles.findByOwner).toHaveBeenCalledWith(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER_ID }
    )
    expect(fixture.identityLinks.findByLinkId).toHaveBeenCalledWith(
      REPOSITORY_CONTEXT,
      PRINCIPAL.identityLinkId
    )
    expect(fixture.addresses.listByOwnerAndPurpose).toHaveBeenCalledWith(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER_ID },
      "buyer_destination"
    )
    expect(fixture.addresses.listByOwnerAndPurpose).toHaveBeenCalledTimes(1)
    expect(fixture.notificationPreferences.createDefaults).not.toHaveBeenCalled()
    expect(summary.profile.displayName).toBeNull()
    expect(summary.profile.completionState).toBe("NEEDS_SETUP")
    expect(summary.notificationPreferences.completionState).toBe("AVAILABLE")
    expect(summary.notificationPreferences.persisted).toBe(false)
    expect(summary.quickActions).toContainEqual({
      id: "BROWSE_PRODUCTS",
      href: "/ar/shop",
    })

    const serialized = JSON.stringify(summary)
    expect(serialized).not.toContain(OWNER_ID)
    expect(serialized).not.toContain(PRINCIPAL.identityLinkId)
    expect(serialized).not.toContain(BASE_PROFILE_DEFAULT_DISPLAY_NAME)
    expect(serialized).not.toMatch(
      /grant|denial|phone|sellerOrigin|correlation|securityVersion|session/i
    )
  })

  it("classifies an account repository failure as unavailable", async () => {
    const fixture = buildLoaderFixture({ profileFailure: true })
    const summary = await loadMarketplaceWorkspaceSummaryV1(
      "en",
      fixture.dependencies
    )

    expect(summary.profile).toEqual({
      availability: "UNAVAILABLE",
      completionState: "UNAVAILABLE",
      displayName: null,
      avatarUrl: null,
    })
    expect(summary.setupProgress.availability).toBe("UNAVAILABLE")
    expect(summary.needsAttention.map((task) => task.id)).not.toContain(
      "COMPLETE_PROFILE"
    )
  })

  it("fails marketplace authority closed when its database setup is unavailable", async () => {
    const fixture = buildLoaderFixture()
    const summary = await loadMarketplaceWorkspaceSummaryV1("en", {
      ...fixture.dependencies,
      getDatabase: vi.fn().mockRejectedValue(new Error("private database")),
    })

    expect(summary.buyerClient.authority).toBe("AVAILABLE")
    expect(summary.shopSeller.authority).toBe("UNAVAILABLE")
    expect(summary.servicesProvider.authority).toBe("UNAVAILABLE")
    expect(summary.servicesProvider.readiness).toBe("UNAVAILABLE")
    expect(JSON.stringify(summary)).not.toContain("private database")
  })

  it("rejects an unauthenticated runtime context before database reads", async () => {
    const getDatabase = vi.fn()
    const fixture = buildLoaderFixture()

    await expect(
      loadMarketplaceWorkspaceSummaryV1("en", {
        ...fixture.dependencies,
        getAuthenticatedContext: vi.fn().mockResolvedValue({
          ok: false,
          requestId: "guest",
          code: "AUTHENTICATION_REQUIRED",
          message: "Authentication is required.",
          status: 401,
        }),
        getDatabase,
      })
    ).rejects.toThrow("Marketplace workspace summary could not be loaded.")
    expect(getDatabase).not.toHaveBeenCalled()
  })

  it("does not rewrite a foreign actor context before A0 evaluates it", async () => {
    const fixture = buildLoaderFixture()
    const foreignContext = Object.freeze({
      ...REPOSITORY_CONTEXT,
      actorUserId: OTHER_ID,
    })
    const authenticated = await fixture.dependencies.getAuthenticatedContext()
    if (!authenticated.ok) throw new Error("Expected authenticated fixture")

    await loadMarketplaceWorkspaceSummaryV1("en", {
      ...fixture.dependencies,
      getAuthenticatedContext: vi.fn().mockResolvedValue({
        ...authenticated,
        repositoryContext: foreignContext,
      }),
    })

    expect(fixture.evaluateAuthority).toHaveBeenCalledWith(
      expect.objectContaining({ repositoryContext: foreignContext }),
      expect.any(Object)
    )
    expect(foreignContext.actorUserId).toBe(OTHER_ID)
  })
})
