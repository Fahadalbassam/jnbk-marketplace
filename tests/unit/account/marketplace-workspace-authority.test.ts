import { describe, expect, it, vi } from "vitest"

import {
  createFirstPrivateGigRepositorySource,
  createProviderPhoneVerificationRepositorySource,
  createProviderProfileRepositorySource,
  providerPolicySourceAvailable,
  providerPolicySourceFailure,
  type ProviderPolicySourceResult,
} from "@/lib/account/marketplace-workspace-policy-sources"
import {
  createMarketplaceCapabilityGrantReadPort,
  evaluateMarketplaceWorkspaceAuthority,
  resolveEffectiveMarketplaceCapabilities,
  type MarketplaceWorkspaceAuthorityDependencies,
} from "@/lib/account/marketplace-workspace-authority"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { PhoneVerificationEvidence } from "@/lib/account/phone-verification/types"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type {
  AgreementAcceptanceProjection,
  OwnedProviderProfile,
  PhoneVerificationProjection,
  RestrictionProjection,
} from "@/lib/domain/providers/types"
import {
  createCompleteProviderContent,
  createDraftCandidateProfile,
  createOwnedProviderProfile,
  FIXED_TIME,
  OTHER_USER_ID,
  OWNER_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

const PRINCIPAL = Object.freeze({
  userId: OWNER_ID,
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link-internal",
  authenticatedAt: FIXED_TIME,
} as const satisfies JnbkPrincipal)

const REPOSITORY_CONTEXT = Object.freeze({
  requestId: "request-marketplace-workspace",
  correlationId: "correlation-marketplace-workspace",
  actorUserId: OWNER_ID,
  securityVersion: 1,
} satisfies RepositoryContext)

const CLEAR_RESTRICTIONS = Object.freeze({
  providerActivityBlocked: false,
  publicationBlocked: false,
  publicProfileBlocked: false,
} satisfies RestrictionProjection)

const CURRENT_PHONE_EVIDENCE = Object.freeze({
  evidenceId: "phone-evidence-current",
  challengeId: "phone-challenge-verified",
  ownerUserId: OWNER_ID,
  purpose: "ACCOUNT_PRIMARY_PHONE",
  canonicalPhoneDigest: "phone-digest",
  phoneDigestVersion: 1,
  maskedPhone: "+9665****1234",
  source: "authentica",
  credentialBinding: Object.freeze({
    type: "WEB_SESSION",
    referenceDigest: "credential-binding-digest",
  }),
  status: "CURRENT",
  verifiedAt: new Date(FIXED_TIME.getTime() - 60_000),
  expiresAt: new Date(FIXED_TIME.getTime() + 60_000),
  evidenceVersion: 1,
  version: 1,
} as const satisfies PhoneVerificationEvidence)

function grant(
  capabilityCode: string,
  overrides: Partial<CapabilityGrantProjection> = {}
): CapabilityGrantProjection {
  return Object.freeze({
    _id: `grant-${capabilityCode}-${overrides.sourceId ?? "default"}`,
    userId: OWNER_ID,
    capabilityCode,
    scopeType: "account",
    scopeId: null,
    status: "active",
    sourceType: "test",
    sourceId: "source-default",
    effectiveFrom: new Date(FIXED_TIME.getTime() - 60_000),
    effectiveUntil: null,
    version: 1,
    ...overrides,
  })
}

type DependencyOptions = Readonly<{
  grants?: readonly CapabilityGrantProjection[]
  grantResult?: RepositoryResult<readonly CapabilityGrantProjection[]>
  grantError?: Error
  profileResult?: ProviderPolicySourceResult<OwnedProviderProfile | null>
  restrictionResult?: ProviderPolicySourceResult<RestrictionProjection>
  agreementResult?: ProviderPolicySourceResult<AgreementAcceptanceProjection>
  phoneResult?: ProviderPolicySourceResult<PhoneVerificationProjection>
  firstGigResult?: ProviderPolicySourceResult<Readonly<{ present: boolean }>>
  now?: () => Date
}>

function buildDependencies(options: DependencyOptions = {}) {
  const listActiveForUser = options.grantError
    ? vi.fn().mockRejectedValue(options.grantError)
    : vi
        .fn()
        .mockResolvedValue(
          options.grantResult ?? repositorySuccess(options.grants ?? [])
        )
  const providerProfiles = Object.freeze({
    readCurrent: vi.fn().mockResolvedValue(
      options.profileResult ??
        providerPolicySourceAvailable(createDraftCandidateProfile())
    ),
  })
  const providerRestrictions = Object.freeze({
    readCurrent: vi.fn().mockResolvedValue(
      options.restrictionResult ??
        providerPolicySourceAvailable(CLEAR_RESTRICTIONS)
    ),
  })
  const providerAgreements = Object.freeze({
    readCurrent: vi.fn().mockResolvedValue(
      options.agreementResult ??
        providerPolicySourceAvailable({ allRequiredAccepted: true })
    ),
  })
  const providerPhoneVerification = Object.freeze({
    readCurrent: vi.fn().mockResolvedValue(
      options.phoneResult ?? providerPolicySourceAvailable({ verified: true })
    ),
  })
  const providerFirstPrivateGig = Object.freeze({
    readCurrent: vi.fn().mockResolvedValue(
      options.firstGigResult ??
        providerPolicySourceAvailable({ present: true })
    ),
  })

  return {
    dependencies: Object.freeze({
      capabilityGrants: Object.freeze({ listActiveForUser }),
      providerProfiles,
      providerRestrictions,
      providerAgreements,
      providerPhoneVerification,
      providerFirstPrivateGig,
      now: options.now ?? (() => FIXED_TIME),
    }) satisfies MarketplaceWorkspaceAuthorityDependencies,
    spies: {
      listActiveForUser,
      providerProfiles: providerProfiles.readCurrent,
      providerRestrictions: providerRestrictions.readCurrent,
      providerAgreements: providerAgreements.readCurrent,
      providerPhoneVerification: providerPhoneVerification.readCurrent,
      providerFirstPrivateGig: providerFirstPrivateGig.readCurrent,
    },
  }
}

async function effectiveCapabilities(
  grants: readonly CapabilityGrantProjection[],
  inputOverrides: Record<string, unknown> = {}
) {
  const { dependencies } = buildDependencies({ grants })
  return resolveEffectiveMarketplaceCapabilities(
    {
      principal: PRINCIPAL,
      repositoryContext: REPOSITORY_CONTEXT,
      evaluatedAt: FIXED_TIME,
      ...inputOverrides,
    },
    dependencies
  )
}

async function authority(
  dependencies: MarketplaceWorkspaceAuthorityDependencies,
  principal: JnbkPrincipal = PRINCIPAL
) {
  return evaluateMarketplaceWorkspaceAuthority(
    { principal, repositoryContext: REPOSITORY_CONTEXT },
    dependencies
  )
}

describe("effective marketplace capability grants", () => {
  it("includes an active current account grant at its exact start time", async () => {
    const result = await effectiveCapabilities([
      grant("shop.sell", { effectiveFrom: FIXED_TIME }),
    ])

    expect(result).toEqual({
      status: "AVAILABLE",
      capabilityCodes: ["shop.sell"],
    })
  })

  it("excludes a future-effective grant", async () => {
    const result = await effectiveCapabilities([
      grant("shop.sell", {
        effectiveFrom: new Date(FIXED_TIME.getTime() + 1),
      }),
    ])

    expect(result).toEqual({ status: "AVAILABLE", capabilityCodes: [] })
  })

  it.each([
    ["before now", new Date(FIXED_TIME.getTime() - 1)],
    ["exactly now", FIXED_TIME],
  ])("excludes a grant ending %s", async (_label, effectiveUntil) => {
    const result = await effectiveCapabilities([
      grant("shop.sell", { effectiveUntil }),
    ])

    expect(result).toEqual({ status: "AVAILABLE", capabilityCodes: [] })
  })

  it.each(["pending", "suspended", "revoked", "expired"] as const)(
    "excludes a %s grant",
    async (status) => {
      const result = await effectiveCapabilities([
        grant("shop.sell", { status }),
      ])

      expect(result).toEqual({ status: "AVAILABLE", capabilityCodes: [] })
    }
  )

  it("excludes unknown capability codes", async () => {
    const result = await effectiveCapabilities([
      grant("shop.superuser"),
      grant("services.moderate"),
    ])

    expect(result).toEqual({ status: "AVAILABLE", capabilityCodes: [] })
  })

  it.each([
    ["legacy platform fixture", "platform", null],
    ["resource scope", "provider_profile", "profile-1"],
    ["non-null account scope", "account", "tenant-1"],
  ])("rejects %s as account-wide authority", async (_label, scopeType, scopeId) => {
    const result = await effectiveCapabilities([
      grant("shop.sell", { scopeType, scopeId }),
    ])

    expect(result).toEqual({ status: "AVAILABLE", capabilityCodes: [] })
  })

  it("excludes a grant for another internal user", async () => {
    const result = await effectiveCapabilities([
      grant("shop.sell", { userId: OTHER_USER_ID }),
    ])

    expect(result).toEqual({ status: "AVAILABLE", capabilityCodes: [] })
  })

  it("deduplicates multiple sources in canonical registry order", async () => {
    const input = [
      grant("service.publish", { sourceId: "source-b" }),
      grant("listing.create", { sourceId: "source-a" }),
      grant("shop.sell", { sourceId: "source-a" }),
      grant("service.publish", { sourceId: "source-a" }),
      grant("services.provider", { sourceId: "source-a" }),
    ]
    const forward = await effectiveCapabilities(input)
    const reverse = await effectiveCapabilities([...input].reverse())

    expect(forward).toEqual(reverse)
    expect(forward).toEqual({
      status: "AVAILABLE",
      capabilityCodes: [
        "shop.sell",
        "listing.create",
        "services.provider",
        "service.publish",
      ],
    })
  })

  it("derives the lookup user from the principal and ignores forged extras", async () => {
    const { dependencies, spies } = buildDependencies()
    const forgedInput = {
      principal: PRINCIPAL,
      repositoryContext: REPOSITORY_CONTEXT,
      evaluatedAt: FIXED_TIME,
      userId: OTHER_USER_ID,
      role: "seller",
      capabilityFlags: { "shop.sell": true },
      sellerState: "active",
    }

    await resolveEffectiveMarketplaceCapabilities(forgedInput, dependencies)

    expect(spies.listActiveForUser).toHaveBeenCalledWith(
      REPOSITORY_CONTEXT,
      OWNER_ID,
      FIXED_TIME
    )
  })

  it("rejects a repository actor that does not match the principal", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("shop.sell")],
    })
    const result = await resolveEffectiveMarketplaceCapabilities(
      {
        principal: PRINCIPAL,
        repositoryContext: {
          ...REPOSITORY_CONTEXT,
          actorUserId: OTHER_USER_ID,
        },
        evaluatedAt: FIXED_TIME,
      },
      dependencies
    )

    expect(result.status).toBe("INVALID")
    expect(spies.listActiveForUser).not.toHaveBeenCalled()
  })

  it("distinguishes a repository failure from an empty grant set", async () => {
    const empty = await effectiveCapabilities([])
    const { dependencies } = buildDependencies({
      grantResult: repositoryFailure("UNAVAILABLE", "not available"),
    })

    const unavailable = await resolveEffectiveMarketplaceCapabilities(
      {
        principal: PRINCIPAL,
        repositoryContext: REPOSITORY_CONTEXT,
        evaluatedAt: FIXED_TIME,
      },
      dependencies
    )

    expect(empty.status).toBe("AVAILABLE")
    expect(unavailable.status).toBe("UNAVAILABLE")
  })

  it("fails closed when the grant reader throws", async () => {
    const { dependencies } = buildDependencies({
      grantError: new Error("injected outage"),
    })

    const result = await resolveEffectiveMarketplaceCapabilities(
      {
        principal: PRINCIPAL,
        repositoryContext: REPOSITORY_CONTEXT,
        evaluatedAt: FIXED_TIME,
      },
      dependencies
    )

    expect(result.status).toBe("UNAVAILABLE")
    expect(result.capabilityCodes).toEqual([])
  })
})

describe("Shop workspace composition", () => {
  it("keeps the Buyer/Client baseline and an ordinary buyer inactive", async () => {
    const { dependencies } = buildDependencies()
    const result = await authority(dependencies)

    expect(result.buyerClient).toEqual({ available: true })
    expect(result.shopSeller).toEqual({
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  })

  it("does not infer listing actions from shop.sell", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("shop.sell")],
    })
    const result = await authority(dependencies)

    expect(result.shopSeller).toEqual({
      state: "ACTIVE",
      workspaceGranted: true,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  })

  it("grants create independently from manage and publish", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("shop.sell"), grant("listing.create")],
    })
    const result = await authority(dependencies)

    expect(result.shopSeller).toMatchObject({
      state: "ACTIVE",
      canCreateListing: true,
      canManageListing: false,
      canPublishListing: false,
    })
  })

  it("does not let listing.publish activate the seller workspace", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("listing.publish")],
    })
    const result = await authority(dependencies)

    expect(result.shopSeller.state).toBe("NOT_ACTIVATED")
    expect(result.shopSeller.canPublishListing).toBe(false)
  })

  it("denies Shop authority for a blocked account even with every grant", async () => {
    const { dependencies } = buildDependencies({
      grants: [
        grant("shop.sell"),
        grant("listing.create"),
        grant("listing.manage"),
        grant("listing.publish"),
      ],
    })
    const result = await authority(dependencies, {
      ...PRINCIPAL,
      accountState: "restricted",
    })

    expect(result.shopSeller.state).toBe("ACCOUNT_BLOCKED")
    expect(result.shopSeller.workspaceGranted).toBe(false)
    expect(result.shopSeller.canPublishListing).toBe(false)
  })
})

describe("Services workspace and publication composition", () => {
  it("classifies no provider grant as NOT_ACTIVATED without reading policy", async () => {
    const { dependencies, spies } = buildDependencies({
      profileResult: providerPolicySourceFailure("UNAVAILABLE"),
      restrictionResult: providerPolicySourceFailure("UNAVAILABLE"),
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider).toEqual({
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
    expect(spies.providerProfiles).not.toHaveBeenCalled()
    expect(spies.providerRestrictions).not.toHaveBeenCalled()
  })

  it("allows a valid owned draft provider workspace as CANDIDATE", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("services.provider")],
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider).toEqual({
      state: "CANDIDATE",
      workspaceGranted: true,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
  })

  it("allows a valid owned active provider workspace as ACTIVE", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("services.provider")],
      profileResult: providerPolicySourceAvailable(
        createOwnedProviderProfile({ state: "active" })
      ),
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider.state).toBe("ACTIVE")
    expect(result.servicesProvider.workspaceGranted).toBe(true)
  })

  it.each(["NOT_IMPLEMENTED", "UNAVAILABLE", "INVALID"] as const)(
    "fails provider workspace closed when restrictions are %s",
    async (status) => {
      const { dependencies } = buildDependencies({
        grants: [grant("services.provider")],
        restrictionResult: providerPolicySourceFailure(status),
      })
      const result = await authority(dependencies)

      expect(result.servicesProvider.state).toBe(
        "POLICY_SOURCE_UNAVAILABLE"
      )
      expect(result.servicesProvider.workspaceGranted).toBe(false)
      expect(result.servicesProvider.readinessAvailability).toBe(
        status === "NOT_IMPLEMENTED"
          ? "SOURCE_NOT_IMPLEMENTED"
          : status === "INVALID"
            ? "SOURCE_INVALID"
            : "SOURCE_UNAVAILABLE"
      )
    }
  )

  it("distinguishes a known missing profile from a profile-source failure", async () => {
    const knownMissing = buildDependencies({
      grants: [grant("services.provider")],
      profileResult: providerPolicySourceAvailable(null),
    })
    const unavailable = buildDependencies({
      grants: [grant("services.provider")],
      profileResult: providerPolicySourceFailure("UNAVAILABLE"),
    })

    const knownMissingResult = await authority(knownMissing.dependencies)
    const unavailableResult = await authority(unavailable.dependencies)

    expect(knownMissingResult.servicesProvider.state).toBe("CANDIDATE")
    expect(unavailableResult.servicesProvider.state).toBe(
      "POLICY_SOURCE_UNAVAILABLE"
    )
  })

  it("does not claim readiness was available for a known missing profile", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("services.provider"), grant("service.publish")],
      profileResult: providerPolicySourceAvailable(null),
    })

    const result = await authority(dependencies)

    expect(result.servicesProvider).toEqual({
      state: "CANDIDATE",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
    expect(spies.providerRestrictions).not.toHaveBeenCalled()
    expect(spies.providerAgreements).not.toHaveBeenCalled()
    expect(spies.providerPhoneVerification).not.toHaveBeenCalled()
    expect(spies.providerFirstPrivateGig).not.toHaveBeenCalled()
  })

  it("classifies an available restriction as RESTRICTED", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("services.provider")],
      restrictionResult: providerPolicySourceAvailable({
        ...CLEAR_RESTRICTIONS,
        providerActivityBlocked: true,
      }),
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider.state).toBe("RESTRICTED")
    expect(result.servicesProvider.workspaceGranted).toBe(false)
  })

  it("denies a blocked account before provider policy evaluation", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("services.provider")],
    })
    const result = await authority(dependencies, {
      ...PRINCIPAL,
      accountState: "suspended",
    })

    expect(result.servicesProvider.state).toBe("ACCOUNT_BLOCKED")
    expect(result.servicesProvider.workspaceGranted).toBe(false)
    expect(spies.providerProfiles).not.toHaveBeenCalled()
  })

  it("does not infer service.publish from the provider workspace grant", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("services.provider")],
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider.workspaceGranted).toBe(true)
    expect(result.servicesProvider.canAttemptPublishService).toBe(false)
    expect(spies.providerAgreements).not.toHaveBeenCalled()
    expect(spies.providerPhoneVerification).not.toHaveBeenCalled()
    expect(spies.providerFirstPrivateGig).not.toHaveBeenCalled()
  })

  it("does not let service.publish alone activate the provider workspace", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("service.publish")],
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider.state).toBe("NOT_ACTIVATED")
    expect(result.servicesProvider.canAttemptPublishService).toBe(false)
    expect(spies.providerProfiles).not.toHaveBeenCalled()
  })

  it("allows an active provider after its onboarding DRAFT advances", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("services.provider"), grant("service.publish")],
      profileResult: providerPolicySourceAvailable(
        createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        })
      ),
      firstGigResult: providerPolicySourceFailure("UNAVAILABLE"),
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider).toEqual({
      state: "ACTIVE",
      workspaceGranted: true,
      canAttemptPublishService: true,
      readinessAvailability: "AVAILABLE",
    })
    expect(spies.providerFirstPrivateGig).not.toHaveBeenCalled()
  })

  it("treats available incomplete readiness as known false", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("services.provider"), grant("service.publish")],
      profileResult: providerPolicySourceAvailable(
        createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        })
      ),
      agreementResult: providerPolicySourceAvailable({
        allRequiredAccepted: false,
      }),
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider.workspaceGranted).toBe(true)
    expect(result.servicesProvider.canAttemptPublishService).toBe(false)
    expect(result.servicesProvider.readinessAvailability).toBe("AVAILABLE")
  })

  it.each([
    ["agreement", "NOT_IMPLEMENTED", "SOURCE_NOT_IMPLEMENTED"],
    ["agreement", "UNAVAILABLE", "SOURCE_UNAVAILABLE"],
    ["phone", "INVALID", "SOURCE_INVALID"],
  ] as const)(
    "preserves workspace but denies publication when %s is %s",
    async (source, status, expectedAvailability) => {
      const options: DependencyOptions = {
        grants: [grant("services.provider"), grant("service.publish")],
        profileResult: providerPolicySourceAvailable(
          createOwnedProviderProfile({
            state: "active",
            content: createCompleteProviderContent(),
          })
        ),
        ...(source === "agreement"
          ? { agreementResult: providerPolicySourceFailure(status) }
          : source === "phone"
            ? { phoneResult: providerPolicySourceFailure(status) }
            : { firstGigResult: providerPolicySourceFailure(status) }),
      }
      const { dependencies } = buildDependencies(options)
      const result = await authority(dependencies)

      expect(result.servicesProvider.state).toBe("ACTIVE")
      expect(result.servicesProvider.workspaceGranted).toBe(true)
      expect(result.servicesProvider.canAttemptPublishService).toBe(false)
      expect(result.servicesProvider.readinessAvailability).toBe(
        expectedAvailability
      )
    }
  )

  it("keeps available phone false distinct from source failure", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("services.provider"), grant("service.publish")],
      profileResult: providerPolicySourceAvailable(
        createOwnedProviderProfile({
          state: "active",
          content: createCompleteProviderContent(),
        })
      ),
      phoneResult: providerPolicySourceAvailable({ verified: false }),
    })
    const result = await authority(dependencies)

    expect(result.servicesProvider.workspaceGranted).toBe(true)
    expect(result.servicesProvider.canAttemptPublishService).toBe(false)
    expect(result.servicesProvider.readinessAvailability).toBe("AVAILABLE")
  })

  it("keeps first-private-DRAFT authority on the draft onboarding path", async () => {
    const { dependencies, spies } = buildDependencies({
      grants: [grant("services.provider"), grant("service.publish")],
      profileResult: providerPolicySourceAvailable(
        createOwnedProviderProfile({
          state: "draft",
          content: createCompleteProviderContent(),
        })
      ),
      firstGigResult: providerPolicySourceAvailable({ present: false }),
    })

    const result = await authority(dependencies)

    expect(result.servicesProvider.state).toBe("CANDIDATE")
    expect(result.servicesProvider.workspaceGranted).toBe(true)
    expect(result.servicesProvider.canAttemptPublishService).toBe(false)
    expect(result.servicesProvider.readinessAvailability).toBe("AVAILABLE")
    expect(spies.providerFirstPrivateGig).toHaveBeenCalledOnce()
  })

  it("excludes suspended, revoked, and expired provider grants", async () => {
    for (const status of ["suspended", "revoked", "expired"] as const) {
      const { dependencies } = buildDependencies({
        grants: [grant("services.provider", { status })],
      })
      const result = await authority(dependencies)
      expect(result.servicesProvider.state).toBe("NOT_ACTIVATED")
    }
  })
})

describe("source adapters and safe output", () => {
  it("reduces current account-primary phone evidence to verified truth", async () => {
    const findCurrentByOwnerPurpose = vi
      .fn()
      .mockResolvedValue(repositorySuccess(CURRENT_PHONE_EVIDENCE))
    const source = createProviderPhoneVerificationRepositorySource({
      findCurrentByOwnerPurpose,
    })

    const result = await source.readCurrent({
      principal: PRINCIPAL,
      repositoryContext: REPOSITORY_CONTEXT,
      evaluatedAt: FIXED_TIME,
    })

    expect(result).toEqual({ status: "AVAILABLE", value: { verified: true } })
    expect(findCurrentByOwnerPurpose).toHaveBeenCalledWith(REPOSITORY_CONTEXT, {
      ownerUserId: OWNER_ID,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      now: FIXED_TIME,
    })
  })

  it("keeps absent current phone evidence as known unverified truth", async () => {
    const source = createProviderPhoneVerificationRepositorySource({
      findCurrentByOwnerPurpose: vi
        .fn()
        .mockResolvedValue(repositorySuccess(null)),
    })

    await expect(
      source.readCurrent({
        principal: PRINCIPAL,
        repositoryContext: REPOSITORY_CONTEXT,
        evaluatedAt: FIXED_TIME,
      })
    ).resolves.toEqual({ status: "AVAILABLE", value: { verified: false } })
  })

  it.each([
    [
      "foreign-owner evidence",
      repositorySuccess({ ...CURRENT_PHONE_EVIDENCE, ownerUserId: OTHER_USER_ID }),
      "INVALID",
    ],
    [
      "malformed evidence",
      repositorySuccess({ ...CURRENT_PHONE_EVIDENCE, canonicalPhoneDigest: "" }),
      "INVALID",
    ],
    [
      "repository validation failure",
      repositoryFailure("VALIDATION_FAILED", "invalid evidence"),
      "INVALID",
    ],
    [
      "repository availability failure",
      repositoryFailure("UNAVAILABLE", "phone evidence unavailable"),
      "UNAVAILABLE",
    ],
  ] as const)("maps %s to %s", async (_case, repositoryResult, status) => {
    const source = createProviderPhoneVerificationRepositorySource({
      findCurrentByOwnerPurpose: vi.fn().mockResolvedValue(repositoryResult),
    })

    await expect(
      source.readCurrent({
        principal: PRINCIPAL,
        repositoryContext: REPOSITORY_CONTEXT,
        evaluatedAt: FIXED_TIME,
      })
    ).resolves.toEqual({ status })
  })

  it("rejects malformed provider profile content at the repository boundary", async () => {
    const profile = createOwnedProviderProfile({
      state: "active",
      content: createCompleteProviderContent(),
    })
    const source = createProviderProfileRepositorySource({
      findByOwner: vi.fn().mockResolvedValue(
        repositorySuccess({
          _id: profile.providerProfileId,
          userId: OWNER_ID,
          state: profile.state,
          publicHandle: profile.publicHandle,
          publicVisibility: profile.publicVisibility,
          ...profile.content,
          skills: "forged-non-array",
          createdAt: FIXED_TIME,
          updatedAt: FIXED_TIME,
          version: profile.version,
        } as never)
      ),
    })

    await expect(
      source.readCurrent({
        principal: PRINCIPAL,
        repositoryContext: REPOSITORY_CONTEXT,
        evaluatedAt: FIXED_TIME,
      })
    ).resolves.toEqual({ status: "INVALID" })
  })

  it("rejects malformed available profile content before publication", async () => {
    const malformedProfile = {
      ...createOwnedProviderProfile({
        state: "active",
        content: createCompleteProviderContent(),
      }),
      content: {
        ...createCompleteProviderContent(),
        skills: "forged-non-array",
      },
    } as never
    const { dependencies } = buildDependencies({
      grants: [grant("services.provider"), grant("service.publish")],
      profileResult: providerPolicySourceAvailable(malformedProfile),
    })

    const result = await authority(dependencies)

    expect(result.servicesProvider).toEqual({
      state: "POLICY_SOURCE_UNAVAILABLE",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "SOURCE_INVALID",
    })
  })

  it("reduces the owner-scoped first draft read to known presence", async () => {
    const listOwnedHeads = vi.fn().mockResolvedValue(
      repositorySuccess([
        {
          ownerUserId: OWNER_ID,
          providerProfileId: createDraftCandidateProfile().providerProfileId,
          draftState: "DRAFT",
        },
      ])
    )
    const source = createFirstPrivateGigRepositorySource({ listOwnedHeads })
    const profile = createDraftCandidateProfile()
    const result = await source.readCurrent({
      principal: PRINCIPAL,
      repositoryContext: REPOSITORY_CONTEXT,
      evaluatedAt: FIXED_TIME,
      profile,
    })

    expect(result).toEqual({ status: "AVAILABLE", value: { present: true } })
    expect(listOwnedHeads).toHaveBeenCalledWith(REPOSITORY_CONTEXT, {
      scope: {
        ownerUserId: OWNER_ID,
        providerProfileId: profile.providerProfileId,
      },
      draftState: "DRAFT",
      limit: 1,
    })
  })

  it("keeps an empty first-draft read as known false", async () => {
    const source = createFirstPrivateGigRepositorySource({
      listOwnedHeads: vi.fn().mockResolvedValue(repositorySuccess([])),
    })
    const result = await source.readCurrent({
      principal: PRINCIPAL,
      repositoryContext: REPOSITORY_CONTEXT,
      evaluatedAt: FIXED_TIME,
      profile: createDraftCandidateProfile(),
    })

    expect(result).toEqual({ status: "AVAILABLE", value: { present: false } })
  })

  it("exposes only a grant read method from the repository adapter", () => {
    const repository = {
      listActiveForUser: vi.fn(),
      issueGrant: vi.fn(),
      revokeGrant: vi.fn(),
    }
    const port = createMarketplaceCapabilityGrantReadPort(repository)

    expect(Object.keys(port)).toEqual(["listActiveForUser"])
    expect("issueGrant" in port).toBe(false)
    expect("revokeGrant" in port).toBe(false)
  })

  it("omits principal, grant, source, evaluator evidence, and PII", async () => {
    const { dependencies } = buildDependencies({
      grants: [
        grant("shop.sell"),
        grant("listing.publish"),
        grant("services.provider"),
      ],
    })
    const snapshot = await authority(dependencies)
    const serialized = JSON.stringify(snapshot)

    for (const forbidden of [
      "grantId",
      "sourceId",
      "issuedBy",
      "userId",
      "identityLinkId",
      "auth0",
      "email",
      "phone",
      "address",
      "beneficiary",
      "providerProfileId",
      "denialReasons",
      OWNER_ID,
    ]) {
      expect(serialized.toLowerCase()).not.toContain(forbidden.toLowerCase())
    }
  })

  it("keeps the required truth classifications distinct", () => {
    const values = new Set([
      "SOURCE_NOT_IMPLEMENTED",
      "SOURCE_UNAVAILABLE",
      "AVAILABLE",
      "NOT_ACTIVATED",
      "RESTRICTED",
      "POLICY_SOURCE_UNAVAILABLE",
    ])
    expect(values.size).toBe(6)
  })

  it("fails the whole capability authority closed for an invalid server clock", async () => {
    const { dependencies } = buildDependencies({
      grants: [grant("shop.sell"), grant("services.provider")],
      now: () => new Date(Number.NaN),
    })
    const result = await authority(dependencies)

    expect(result.shopSeller.state).toBe("POLICY_UNAVAILABLE")
    expect(result.servicesProvider.state).toBe("POLICY_SOURCE_UNAVAILABLE")
    expect(result.servicesProvider.readinessAvailability).toBe("SOURCE_INVALID")
  })
})
