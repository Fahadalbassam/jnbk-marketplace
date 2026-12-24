// @vitest-environment node

import { describe, expect, it, vi } from "vitest"

import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"
import {
  evaluatePublicServiceLiveAuthority,
  type PublicServiceLiveAuthorityDependencies,
} from "@/lib/db/repositories/public-service-live-authority"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { createPublicReadRepositoryContext } from "@/lib/db/repositories/public-read-context"
import {
  getCurrentProviderAgreementEligibilityForPublicProjection,
  getCurrentProviderAgreementReadiness,
} from "@/lib/providers/agreement/readiness"
import {
  OWNER_ID,
  PROVIDER_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createCompleteProviderContent } from "@/tests/unit/domain/providers/test-fixtures"

const NOW = new Date("2026-09-09T12:00:00.000Z")
const context: RepositoryContext = createPublicReadRepositoryContext({
  requestId: "public-service-authority-test",
  correlationId: "public-service-authority-test",
})
const agreementContent = {
  en: "Synthetic provider agreement",
  ar: "اتفاقية مزود تجريبية",
}
const agreementVersion = {
  _id: "agreement-test-v1",
  agreementKey: "PROVIDER_AGREEMENT" as const,
  version: "agreement-test-v1",
  publicationState: "PUBLISHED" as const,
  effectiveAt: NOW,
  contentByLocale: agreementContent,
  contentHash: hashProviderAgreementContent(agreementContent),
  createdAt: NOW,
}

function agreementAcceptance(
  overrides: Readonly<Record<string, unknown>> = {}
) {
  return {
    _id: "00000000-0000-4000-8000-000000000301",
    acceptanceId: "00000000-0000-4000-8000-000000000301",
    schemaVersion: 1 as const,
    ownerUserId: OWNER_ID,
    providerCandidateId: PROVIDER_ID,
    agreementKey: "PROVIDER_AGREEMENT" as const,
    agreementVersion: agreementVersion.version,
    agreementContentHash: agreementVersion.contentHash,
    acceptedAt: NOW,
    localePresented: "en" as const,
    requestId: "fixture",
    correlationId: "fixture",
    networkDigest: null,
    createdAt: NOW,
    ...overrides,
  }
}

function dependencies(): PublicServiceLiveAuthorityDependencies {
  return {
    users: {
      findByUserId: vi.fn<
        PublicServiceLiveAuthorityDependencies["users"]["findByUserId"]
      >(async () =>
        repositorySuccess({
          _id: OWNER_ID,
          accountState: "enabled",
          onboardingState: "completed",
          defaultLocale: "en",
          securityVersion: 1,
          version: 1,
        })
      ),
    },
    profiles: {
      findByOwner: vi.fn<
        PublicServiceLiveAuthorityDependencies["profiles"]["findByOwner"]
      >(async () =>
        repositorySuccess({
          _id: PROVIDER_ID,
          userId: OWNER_ID,
          state: "active",
          publicHandle: "synthetic-studio",
          publicVisibility: true,
          ...createCompleteProviderContent(),
          categoryCodes: [...createCompleteProviderContent().categoryCodes],
          createdAt: NOW,
          updatedAt: NOW,
          version: 3,
        })
      ),
    },
    restrictions: {
      findByOwner: vi.fn<
        PublicServiceLiveAuthorityDependencies["restrictions"]["findByOwner"]
      >(async () =>
        repositorySuccess({
          ownerUserId: OWNER_ID,
          providerProfileId: parseProviderProfileId(PROVIDER_ID),
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
          version: 1,
        })
      ),
    },
    grants: {
      listActiveForUser: vi.fn<
        PublicServiceLiveAuthorityDependencies["grants"]["listActiveForUser"]
      >(async (_ctx, userId) =>
        repositorySuccess(
          (["services.provider", "service.publish"] as const).map(
            (capabilityCode, index) => ({
              _id: `00000000-0000-4000-8000-00000000020${index + 1}`,
              userId,
              capabilityCode,
              scopeType: "account",
              scopeId: null,
              status: "active" as const,
              sourceType: "test",
              sourceId: "test",
              effectiveFrom: NOW,
              effectiveUntil: null,
              version: 1,
            })
          )
        )
      ),
    },
    phones: {
      findCurrentByOwnerPurpose: vi.fn<
        PublicServiceLiveAuthorityDependencies["phones"]["findCurrentByOwnerPurpose"]
      >(async () =>
        repositorySuccess({
          evidenceId: "00000000-0000-4000-8000-000000000603",
          challengeId: "00000000-0000-4000-8000-000000000604",
          ownerUserId: OWNER_ID,
          purpose: "ACCOUNT_PRIMARY_PHONE",
          canonicalPhoneDigest: "a".repeat(64),
          phoneDigestVersion: 1,
          maskedPhone: "+9665****4567",
          source: "authentica",
          credentialBinding: {
            type: "WEB_SESSION",
            referenceDigest: "b".repeat(64),
          },
          status: "CURRENT",
          verifiedAt: NOW,
          evidenceVersion: 1,
          version: 1,
        })
      ),
    },
    versions: {
      findCurrent: vi.fn(async () => repositorySuccess(agreementVersion)),
    },
    acceptances: {
      findExact: vi.fn<
        PublicServiceLiveAuthorityDependencies["acceptances"]["findExact"]
      >(async () => repositorySuccess(agreementAcceptance())),
    },
  }
}

async function evaluate(deps: PublicServiceLiveAuthorityDependencies) {
  return evaluatePublicServiceLiveAuthority(
    context,
    { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
    NOW,
    deps
  )
}

describe("public Service live authority", () => {
  it("allows the exact current provider authority without consulting beneficiary state", async () => {
    const deps = dependencies()
    expect(context.actorUserId).not.toBe(OWNER_ID)
    await expect(evaluate(deps)).resolves.toEqual({
      eligible: true,
      dependencyUnavailable: false,
    })
    expect(deps.users.findByUserId).toHaveBeenCalledOnce()
    expect(deps.profiles.findByOwner).toHaveBeenCalledOnce()
    expect(deps.restrictions.findByOwner).toHaveBeenCalledOnce()
    expect(deps.phones.findCurrentByOwnerPurpose).toHaveBeenCalledOnce()
    expect(deps.versions.findCurrent).toHaveBeenCalledOnce()
    expect(deps.acceptances.findExact).toHaveBeenCalledOnce()
    expect(deps.grants.listActiveForUser).toHaveBeenCalledOnce()
  })

  it("keeps the anonymous actor for every public Agreement repository read", async () => {
    const deps = dependencies()

    await expect(evaluate(deps)).resolves.toEqual({
      eligible: true,
      dependencyUnavailable: false,
    })

    expect(deps.versions.findCurrent).toHaveBeenCalledWith(
      context,
      "PROVIDER_AGREEMENT",
      NOW
    )
    expect(deps.acceptances.findExact).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        ownerUserId: OWNER_ID,
        providerCandidateId: PROVIDER_ID,
      })
    )
  })

  it("fails closed when there is no current Agreement", async () => {
    const deps = dependencies()
    vi.mocked(deps.versions.findCurrent).mockResolvedValue(
      repositorySuccess(null)
    )

    await expect(evaluate(deps)).resolves.toEqual({
      eligible: false,
      dependencyUnavailable: false,
    })
    expect(deps.acceptances.findExact).not.toHaveBeenCalled()
  })

  it.each([
    [
      "acceptance owner",
      { ownerUserId: "00000000-0000-4000-8000-000000000102" },
    ],
    [
      "provider candidate",
      { providerCandidateId: "00000000-0000-4000-8000-000000000103" },
    ],
    ["Agreement version", { agreementVersion: "agreement-test-v2" }],
    ["Agreement hash", { agreementContentHash: "f".repeat(64) }],
    [
      "future acceptedAt",
      {
        acceptedAt: new Date(NOW.getTime() + 1),
        createdAt: new Date(NOW.getTime() + 1),
      },
    ],
  ])("fails closed for a mismatched %s", async (_field, override) => {
    const deps = dependencies()
    vi.mocked(deps.acceptances.findExact).mockResolvedValue(
      repositorySuccess(agreementAcceptance(override))
    )

    await expect(evaluate(deps)).resolves.toEqual({
      eligible: false,
      dependencyUnavailable: false,
    })
  })

  it("reports an Agreement dependency failure as unavailable", async () => {
    const deps = dependencies()
    vi.mocked(deps.versions.findCurrent).mockResolvedValue(
      repositoryFailure("UNAVAILABLE", "test outage")
    )

    await expect(evaluate(deps)).resolves.toEqual({
      eligible: false,
      dependencyUnavailable: true,
    })
  })

  it("fails closed for corrupt current Agreement authority", async () => {
    const deps = dependencies()
    vi.mocked(deps.versions.findCurrent).mockResolvedValue(
      repositorySuccess({ ...agreementVersion, contentHash: "not-a-hash" })
    )

    await expect(evaluate(deps)).resolves.toEqual({
      eligible: false,
      dependencyUnavailable: false,
    })
  })

  it("keeps owner readiness owner-scoped while public eligibility is read-only and evidence-free", async () => {
    const findCurrent = vi.fn(async () => repositorySuccess(agreementVersion))
    const findExact = vi.fn(async () =>
      repositorySuccess(agreementAcceptance())
    )
    const createVersion = vi.fn()
    const createAcceptance = vi.fn()
    const readOnlyDependencies = {
      versions: { findCurrent, create: createVersion },
      acceptances: { findExact, create: createAcceptance },
    }
    const input = {
      ownerUserId: OWNER_ID,
      providerCandidateId: PROVIDER_ID,
      repositoryContext: context,
      evaluatedAt: NOW,
    }

    await expect(
      getCurrentProviderAgreementReadiness(input, readOnlyDependencies)
    ).resolves.toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    expect(findCurrent).not.toHaveBeenCalled()
    expect(findExact).not.toHaveBeenCalled()

    const ownerReadiness = await getCurrentProviderAgreementReadiness(
      {
        ...input,
        repositoryContext: Object.freeze({
          ...context,
          actorUserId: OWNER_ID,
        }),
      },
      readOnlyDependencies
    )
    expect(ownerReadiness).toMatchObject({
      ok: true,
      value: { state: "CURRENT_ACCEPTED" },
    })

    const publicEligibility =
      await getCurrentProviderAgreementEligibilityForPublicProjection(
        input,
        readOnlyDependencies
      )
    expect(publicEligibility).toEqual({ ok: true, value: { eligible: true } })
    expect(JSON.stringify(publicEligibility)).not.toMatch(
      /acceptance|contentHash|ownerUserId|providerCandidateId/u
    )
    expect(createVersion).not.toHaveBeenCalled()
    expect(createAcceptance).not.toHaveBeenCalled()
  })

  it("fails unavailable instead of disguising an account dependency failure as absence", async () => {
    const deps = dependencies()
    vi.mocked(deps.users.findByUserId).mockResolvedValue(
      repositoryFailure("UNAVAILABLE", "test outage")
    )
    await expect(evaluate(deps)).resolves.toEqual({
      eligible: false,
      dependencyUnavailable: true,
    })
  })

  it.each([
    ["account public-ineligible", "account"],
    ["inactive provider", "inactive-provider"],
    ["provider publicVisibility false", "hidden-provider"],
    ["provider identity mismatch", "provider-identity"],
    ["providerActivityBlocked", "provider-activity"],
    ["publicationBlocked", "publication"],
    ["publicProfileBlocked", "public-profile"],
    ["services.provider capability absent", "services-capability"],
    ["service.publish capability absent", "publish-capability"],
    ["current phone authority invalid", "phone"],
    ["current Provider Agreement authority invalid", "agreement"],
  ])("suppresses %s", async (_reason, mode) => {
    const deps = dependencies()
    if (mode === "account") {
      vi.mocked(deps.users.findByUserId).mockResolvedValue(
        repositorySuccess({
          _id: OWNER_ID,
          accountState: "suspended",
          onboardingState: "completed",
          defaultLocale: "en",
          securityVersion: 1,
          version: 1,
        })
      )
    } else if (mode === "inactive-provider" || mode === "hidden-provider") {
      const current = await deps.profiles.findByOwner(context, {
        ownerUserId: OWNER_ID,
      })
      if (!current.ok || !current.value) throw new Error("invalid fixture")
      vi.mocked(deps.profiles.findByOwner).mockResolvedValue(
        repositorySuccess({
          ...current.value,
          ...(mode === "inactive-provider"
            ? { state: "archived" as const }
            : { publicVisibility: false }),
        })
      )
    } else if (mode === "provider-identity") {
      const current = await deps.profiles.findByOwner(context, {
        ownerUserId: OWNER_ID,
      })
      if (!current.ok || !current.value) throw new Error("invalid fixture")
      vi.mocked(deps.profiles.findByOwner).mockResolvedValue(
        repositorySuccess({
          ...current.value,
          _id: "99999999-9999-4999-8999-999999999999",
        })
      )
    } else if (
      mode === "provider-activity" ||
      mode === "publication" ||
      mode === "public-profile"
    ) {
      const current = await deps.restrictions.findByOwner(context, OWNER_ID)
      if (!current.ok || !current.value) throw new Error("invalid fixture")
      const key =
        mode === "provider-activity"
          ? "providerActivityBlocked"
          : mode === "publication"
            ? "publicationBlocked"
            : "publicProfileBlocked"
      vi.mocked(deps.restrictions.findByOwner).mockResolvedValue(
        repositorySuccess({ ...current.value, [key]: true })
      )
    } else if (
      mode === "services-capability" ||
      mode === "publish-capability"
    ) {
      vi.mocked(deps.grants.listActiveForUser).mockImplementation(
        async (_ctx, userId) =>
          repositorySuccess([
            {
              _id: "00000000-0000-4000-8000-000000000202",
              userId,
              capabilityCode:
                mode === "services-capability"
                  ? "service.publish"
                  : "services.provider",
              scopeType: "account",
              scopeId: null,
              status: "active",
              sourceType: "test",
              sourceId: "test",
              effectiveFrom: NOW,
              effectiveUntil: null,
              version: 1,
            },
          ])
      )
    } else if (mode === "phone") {
      vi.mocked(deps.phones.findCurrentByOwnerPurpose).mockResolvedValue(
        repositorySuccess(null)
      )
    } else if (mode === "agreement") {
      vi.mocked(deps.acceptances.findExact).mockResolvedValue(
        repositorySuccess(null)
      )
    }

    await expect(evaluate(deps)).resolves.toEqual({
      eligible: false,
      dependencyUnavailable: false,
    })
  })
})
