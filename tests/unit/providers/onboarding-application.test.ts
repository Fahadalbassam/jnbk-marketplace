import type { ClientSession } from "mongodb"
import { describe, expect, it } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { ProviderProfileOwnerProjection } from "@/lib/db/repositories/provider-profile-document"
import type { ProviderRestrictionProjection } from "@/lib/db/repositories/provider-restriction-document"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import type { UserProjection } from "@/lib/db/repositories/user-document"
import {
  loadOwnedProviderCandidateState,
  startProviderCandidate,
  type ProviderCandidateStartContext,
  type ProviderCandidateStartDependencies,
} from "@/lib/providers/onboarding/application"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000101")
const ACTOR = parseInternalUserId("00000000-0000-4000-8000-000000000202")
const PROFILE_ID = "10000000-0000-4000-8000-000000000001"
const NOW = new Date("2026-08-18T09:00:00.000Z")

function candidateContext(): ProviderCandidateStartContext {
  return Object.freeze({
    principal: createPrincipal({
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link",
      authenticatedAt: NOW,
    }),
    repositoryContext: Object.freeze({
      requestId: "onboarding-start-request",
      correlationId: "onboarding-start-correlation",
      actorUserId: ACTOR,
      securityVersion: 3,
    }),
  })
}

function initialUser(): UserProjection {
  return Object.freeze({
    _id: OWNER,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
    securityVersion: 3,
    version: 4,
  })
}

type ForcedOutcome = "NONE" | "UNKNOWN_COMMIT"
type ForcedFailure =
  | "NONE"
  | "PROFILE_UNCERTAIN"
  | "RESTRICTION_UNCERTAIN"
  | "GRANT_UNCERTAIN"
  | "AUDIT_UNCERTAIN"
  | "PROFILE_INVALID_STATE"

function createHarness() {
  let committedUser: UserProjection = initialUser()
  let committedProfile: ProviderProfileOwnerProjection | null = null
  let committedRestriction: ProviderRestrictionProjection | null = null
  let committedGrant: CapabilityGrantProjection | null = null
  let forcedOutcome: ForcedOutcome = "NONE"
  let forcedFailure: ForcedFailure = "NONE"
  let transactionCalls = 0
  const writes: string[] = []
  const reads: string[] = []
  const restrictionInputs: Array<{ sourceType: string; sourceId: string }> = []
  const grantInputs: Array<{
    capabilityCode: string
    scopeType: string
    scopeId: string | null
  }> = []
  const auditInputs: Array<{ providerProfileId: string; ownerUserId: string }> =
    []

  const users: ProviderCandidateStartDependencies["users"] = {
    async findByUserId(_ctx, userId) {
      reads.push("user")
      return repositorySuccess(
        committedUser._id === userId ? committedUser : null
      )
    },
  }

  const providerProfiles: ProviderCandidateStartDependencies["providerProfiles"] =
    {
      async findByOwner(_ctx, owner) {
        reads.push("profile")
        return repositorySuccess(
          committedProfile && committedProfile.userId === owner.ownerUserId
            ? committedProfile
            : null
        )
      },
      async createDraftProfile(_ctx, input) {
        writes.push("profile.create")
        if (forcedFailure === "PROFILE_UNCERTAIN") {
          return repositoryFailure("UNCERTAIN_WRITE", "simulated")
        }
        const created: ProviderProfileOwnerProjection = Object.freeze({
          _id: input.providerProfileId,
          userId: input.userId,
          state: forcedFailure === "PROFILE_INVALID_STATE" ? "active" : "draft",
          publicHandle: null,
          publicVisibility: false,
          providerType: null,
          categoryCodes: [],
          serviceTypeScopes: [],
          deliveryMode: null,
          regionCode: null,
          city: null,
          serviceAreaSummary: null,
          publicTitle: null,
          publicSummary: null,
          skills: [],
          languages: [],
          workExperience: [],
          education: [],
          credentials: [],
          portfolio: [],
          availabilitySummary: null,
          createdAt: NOW,
          updatedAt: NOW,
          version: 1,
        })
        committedProfile = created
        return repositorySuccess(created)
      },
    }

  const providerRestrictions: ProviderCandidateStartDependencies["providerRestrictions"] =
    {
      async findByOwner(_ctx, ownerUserId) {
        reads.push("restriction")
        return repositorySuccess(
          committedRestriction && committedRestriction.ownerUserId === ownerUserId
            ? committedRestriction
            : null
        )
      },
      async createBaseline(_ctx, input) {
        writes.push("restriction.create")
        restrictionInputs.push({
          sourceType: input.sourceType,
          sourceId: input.sourceId,
        })
        if (forcedFailure === "RESTRICTION_UNCERTAIN") {
          return repositoryFailure("UNCERTAIN_WRITE", "simulated")
        }
        const created: ProviderRestrictionProjection = Object.freeze({
          ownerUserId: input.ownerUserId,
          providerProfileId: input.providerProfileId,
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
          version: 1,
        })
        committedRestriction = created
        return repositorySuccess(created)
      },
    }

  const capabilityGrants: ProviderCandidateStartDependencies["capabilityGrants"] =
    {
      async findActiveByScope(_ctx, filter) {
        reads.push("grant")
        return repositorySuccess(
          committedGrant &&
            committedGrant.userId === filter.userId &&
            committedGrant.capabilityCode === filter.capabilityCode &&
            committedGrant.scopeType === filter.scopeType &&
            committedGrant.scopeId === filter.scopeId
            ? committedGrant
            : null
        )
      },
      async issueGrant(_ctx, input) {
        writes.push("grant.issue")
        grantInputs.push({
          capabilityCode: input.capabilityCode,
          scopeType: input.scopeType,
          scopeId: input.scopeId,
        })
        if (forcedFailure === "GRANT_UNCERTAIN") {
          return repositoryFailure("UNCERTAIN_WRITE", "simulated")
        }
        const created: CapabilityGrantProjection = Object.freeze({
          _id: input.grantId,
          userId: input.userId,
          capabilityCode: input.capabilityCode,
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          status: "active",
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          effectiveFrom: input.effectiveFrom,
          effectiveUntil: input.effectiveUntil,
          version: 1,
        })
        committedGrant = created
        return repositorySuccess(created)
      },
    }

  const onboardingAudit: ProviderCandidateStartDependencies["onboardingAudit"] =
    {
      async appendOnboardingStarted(_ctx, input) {
        writes.push("audit.append")
        auditInputs.push({
          providerProfileId: input.providerProfileId,
          ownerUserId: input.ownerUserId,
        })
        if (forcedFailure === "AUDIT_UNCERTAIN") {
          return repositoryFailure("UNCERTAIN_WRITE", "simulated")
        }
        return repositorySuccess({ eventId: input.eventId })
      },
    }

  const runTransaction: ProviderCandidateStartDependencies["runTransaction"] =
    async (repositoryContext, run) => {
      transactionCalls += 1
      const snapshotProfile = committedProfile
      const snapshotRestriction = committedRestriction
      const snapshotGrant = committedGrant
      const candidate = await run({
        ...repositoryContext,
        session: {} as ClientSession,
        transactionAttemptIdentity:
          createRepositoryTransactionAttemptIdentity(),
      })
      if (!candidate.ok) {
        committedProfile = snapshotProfile
        committedRestriction = snapshotRestriction
        committedGrant = snapshotGrant
        return Object.freeze({
          ok: false as const,
          code: "BUSINESS_OPERATION_REJECTED" as const,
          mayHaveCommitted: false,
          retryBusinessCommand: false as const,
          failure: candidate,
        })
      }
      if (forcedOutcome === "UNKNOWN_COMMIT") {
        forcedOutcome = "NONE"
        return Object.freeze({
          ok: false as const,
          code: "UNKNOWN_COMMIT_RESULT" as const,
          mayHaveCommitted: true,
          retryBusinessCommand: false as const,
        })
      }
      return Object.freeze({ ok: true as const, value: candidate.value })
    }

  return {
    dependencies: {
      users,
      providerProfiles,
      providerRestrictions,
      capabilityGrants,
      onboardingAudit,
      runTransaction,
    },
    writes,
    reads,
    restrictionInputs,
    grantInputs,
    auditInputs,
    transactionCalls: () => transactionCalls,
    profile: () => committedProfile,
    restriction: () => committedRestriction,
    grant: () => committedGrant,
    setUser: (user: UserProjection) => {
      committedUser = user
    },
    setProfile: (profile: ProviderProfileOwnerProjection | null) => {
      committedProfile = profile
    },
    setRestriction: (restriction: ProviderRestrictionProjection | null) => {
      committedRestriction = restriction
    },
    setGrant: (grant: CapabilityGrantProjection | null) => {
      committedGrant = grant
    },
    forceFailure: (failure: ForcedFailure) => {
      forcedFailure = failure
    },
    forceUnknownCommit: () => {
      forcedOutcome = "UNKNOWN_COMMIT"
    },
  }
}

function fullGrant(): CapabilityGrantProjection {
  return Object.freeze({
    _id: "20000000-0000-4000-8000-000000000001",
    userId: OWNER,
    capabilityCode: "services.provider",
    scopeType: "account",
    scopeId: null,
    status: "active",
    sourceType: "provider_onboarding_start",
    sourceId: PROFILE_ID,
    effectiveFrom: NOW,
    effectiveUntil: null,
    version: 1,
  })
}

function fullProfile(
  state: ProviderProfileOwnerProjection["state"] = "draft"
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROFILE_ID,
    userId: OWNER,
    state,
    publicHandle: null,
    publicVisibility: false,
    providerType: null,
    categoryCodes: [],
    serviceTypeScopes: [],
    deliveryMode: null,
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: null,
    publicSummary: null,
    skills: [],
    languages: [],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
  })
}

function fullRestriction(): ProviderRestrictionProjection {
  return Object.freeze({
    ownerUserId: OWNER,
    providerProfileId: parseProviderProfileId(PROFILE_ID),
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    version: 1,
  })
}

describe("startProviderCandidate", () => {
  it("atomically creates a draft profile, restriction baseline, account-scoped grant, and sanitized audit event", async () => {
    const harness = createHarness()

    const result = await startProviderCandidate(
      candidateContext(),
      PROFILE_ID,
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: { profileState: "DRAFT", publicVisibility: false, idempotent: false },
    })
    expect(harness.writes).toEqual([
      "profile.create",
      "restriction.create",
      "grant.issue",
      "audit.append",
    ])
    expect(harness.profile()).toMatchObject({ state: "draft", publicVisibility: false })
    expect(harness.restriction()).toMatchObject({
      providerActivityBlocked: false,
      publicationBlocked: false,
      publicProfileBlocked: false,
    })
    expect(harness.grantInputs).toEqual([
      { capabilityCode: "services.provider", scopeType: "account", scopeId: null },
    ])
    expect(harness.auditInputs).toEqual([
      { providerProfileId: PROFILE_ID, ownerUserId: OWNER },
    ])
    expect(Object.keys(result.ok ? result.value : {})).toEqual([
      "profileState",
      "publicVisibility",
      "idempotent",
    ])
  })

  it("rejects an invalid provider profile id before opening a transaction", async () => {
    const harness = createHarness()

    const result = await startProviderCandidate(
      candidateContext(),
      "not-a-uuid",
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.transactionCalls()).toBe(0)
    expect(harness.writes).toEqual([])
  })

  it("denies a disabled account without writing anything", async () => {
    const harness = createHarness()
    const context = Object.freeze({
      ...candidateContext(),
      principal: createPrincipal({
        userId: OWNER,
        accountState: "suspended",
        onboardingState: "completed",
        locale: "en",
        identityLinkId: "identity-link",
        authenticatedAt: NOW,
      }),
    })

    const result = await startProviderCandidate(
      context,
      PROFILE_ID,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "ACCOUNT_STATE_DENIED" })
    expect(harness.writes).toEqual([])
  })

  it("denies when base onboarding is not completed", async () => {
    const harness = createHarness()
    harness.setUser(
      Object.freeze({ ...initialUser(), onboardingState: "in_progress" })
    )

    const result = await startProviderCandidate(
      candidateContext(),
      PROFILE_ID,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "ACCOUNT_STATE_DENIED" })
    expect(harness.writes).toEqual([])
  })

  it.each([
    ["profile", () => undefined],
    ["restriction", () => undefined],
    ["grant", () => undefined],
  ])(
    "fails closed with a conflict when a pre-existing %s is found",
    async (kind) => {
      const harness = createHarness()
      if (kind === "profile") harness.setProfile(fullProfile())
      if (kind === "restriction") harness.setRestriction(fullRestriction())
      if (kind === "grant") harness.setGrant(fullGrant())

      const result = await startProviderCandidate(
        candidateContext(),
        PROFILE_ID,
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "PROVIDER_AUTHORITY_CONFLICT" })
      expect(harness.writes).toEqual([])
    }
  )

  it.each([
    ["profile create", "PROFILE_UNCERTAIN"],
    ["restriction create", "RESTRICTION_UNCERTAIN"],
    ["grant issue", "GRANT_UNCERTAIN"],
    ["audit append", "AUDIT_UNCERTAIN"],
  ] as const)(
    "reports write-outcome uncertainty when %s is uncertain",
    async (_label, failure) => {
      const harness = createHarness()
      harness.forceFailure(failure)

      const result = await startProviderCandidate(
        candidateContext(),
        PROFILE_ID,
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    }
  )

  it("reports data integrity failure when the created profile authority is invalid", async () => {
    const harness = createHarness()
    harness.forceFailure("PROFILE_INVALID_STATE")

    const result = await startProviderCandidate(
      candidateContext(),
      PROFILE_ID,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  })

  it("treats an unknown commit result as write-outcome uncertain", async () => {
    const harness = createHarness()
    harness.forceUnknownCommit()

    const result = await startProviderCandidate(
      candidateContext(),
      PROFILE_ID,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
  })

  it("maps a transaction runner exception to a dependency-unavailable failure", async () => {
    const harness = createHarness()
    const dependencies: ProviderCandidateStartDependencies = {
      ...harness.dependencies,
      runTransaction: async () => {
        throw new Error("mongodb://private-host/onboarding-secret")
      },
    }

    const result = await startProviderCandidate(
      candidateContext(),
      PROFILE_ID,
      dependencies
    )

    expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  })

  it("never issues service.publish or any capability other than services.provider", async () => {
    const harness = createHarness()

    await startProviderCandidate(candidateContext(), PROFILE_ID, harness.dependencies)

    expect(harness.grantInputs).toHaveLength(1)
    expect(harness.grantInputs[0]?.capabilityCode).toBe("services.provider")
    expect(harness.grantInputs.some((g) => g.capabilityCode === "service.publish")).toBe(
      false
    )
  })
})

describe("loadOwnedProviderCandidateState", () => {
  it("returns null when no provider authority exists for the owner", async () => {
    const harness = createHarness()

    const result = await loadOwnedProviderCandidateState(
      candidateContext(),
      harness.dependencies,
      candidateContext().repositoryContext
    )

    expect(result).toEqual({ ok: true, value: null })
  })

  it("returns an idempotent DRAFT projection for a fully-established candidate", async () => {
    const harness = createHarness()
    harness.setProfile(fullProfile())
    harness.setRestriction(fullRestriction())
    harness.setGrant(fullGrant())

    const result = await loadOwnedProviderCandidateState(
      candidateContext(),
      harness.dependencies,
      candidateContext().repositoryContext
    )

    expect(result).toEqual({
      ok: true,
      value: { profileState: "DRAFT", publicVisibility: false, idempotent: true },
    })
  })

  it("fails closed with STATE_CONFLICT on partial provider authority", async () => {
    const harness = createHarness()
    harness.setProfile(fullProfile())

    const result = await loadOwnedProviderCandidateState(
      candidateContext(),
      harness.dependencies,
      candidateContext().repositoryContext
    )

    expect(result).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })

  it("fails closed with STATE_CONFLICT when the profile is not in draft state", async () => {
    const harness = createHarness()
    harness.setProfile(fullProfile("active"))
    harness.setRestriction(fullRestriction())
    harness.setGrant(fullGrant())

    const result = await loadOwnedProviderCandidateState(
      candidateContext(),
      harness.dependencies,
      candidateContext().repositoryContext
    )

    expect(result).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })
})
