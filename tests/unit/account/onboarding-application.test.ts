import type { ClientSession } from "mongodb"
import { describe, expect, it } from "vitest"

import {
  completeOwnerOnboarding,
  loadOwnerOnboardingDto,
  type OwnerOnboardingCompletionDependencies,
  type OwnerOnboardingContext,
} from "@/lib/account/onboarding/application"
import { createOnboardingPreferencesV1 } from "@/lib/account/onboarding/preferences"
import { createPrincipal } from "@/lib/auth/principal"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { ProfileSelfProjection } from "@/lib/db/repositories/profile-document"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import type { UserOnboardingProjection } from "@/lib/db/repositories/user-document"
import { USER_PROJECTION } from "@/lib/db/repositories/user-document"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000101")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000202")
const NOW = new Date("2026-08-16T09:00:00.000Z")

function onboardingContext(): OwnerOnboardingContext {
  return Object.freeze({
    principal: createPrincipal({
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "not_started",
      locale: "en",
      identityLinkId: "identity-link",
      authenticatedAt: NOW,
    }),
    repositoryContext: Object.freeze({
      requestId: "onboarding-request",
      correlationId: "onboarding-correlation",
      actorUserId: OTHER_OWNER,
      securityVersion: 3,
    }),
  })
}

function initialUser(): UserOnboardingProjection {
  return Object.freeze({
    _id: OWNER,
    accountState: "enabled",
    onboardingState: "not_started",
    defaultLocale: "en",
    securityVersion: 3,
    version: 4,
  })
}

function initialProfile(): ProfileSelfProjection {
  return Object.freeze({
    _id: "00000000-0000-4000-8000-000000000303",
    userId: OWNER,
    displayName: "Member",
    bio: "",
    avatarUploadId: null,
    locale: "en",
    state: "active",
    createdAt: NOW,
    updatedAt: NOW,
    version: 7,
  })
}

const validInput = Object.freeze({
  expectedUserVersion: 4,
  expectedProfileVersion: 7,
  displayName: "  Hana Al Noor  ",
  bio: "  Marketplace member  ",
  locale: "ar" as const,
  intents: ["provide_services", "buy_products"] as const,
})

type ForcedOutcome = "NONE" | "UNKNOWN_COMMIT"

function createHarness() {
  let committedUser = initialUser()
  let committedProfile: ProfileSelfProjection | null = initialProfile()
  let workingUser: UserOnboardingProjection | null = null
  let workingProfile: ProfileSelfProjection | null = null
  let forcedOutcome: ForcedOutcome = "NONE"
  let failUserCas = false
  let transactionCalls = 0
  const reads: string[] = []
  const writes: string[] = []
  const owners: string[] = []

  const currentUser = () => workingUser ?? committedUser
  const currentProfile = () =>
    workingUser === null ? committedProfile : workingProfile

  const users: OwnerOnboardingCompletionDependencies["users"] = {
    async findOnboardingByUserId(_context, userId) {
      reads.push("user")
      owners.push(userId)
      return repositorySuccess(currentUser())
    },
    async completeOnboardingCas(_context, input) {
      writes.push("user.complete")
      owners.push(input.ownerUserId)
      if (failUserCas) {
        return repositoryFailure("VERSION_CONFLICT", "simulated CAS race")
      }
      const user = currentUser()
      if (
        user._id !== input.ownerUserId ||
        user.version !== input.expectedVersion ||
        user.securityVersion !== input.expectedSecurityVersion ||
        user.accountState !== "enabled" ||
        (user.onboardingState !== "not_started" &&
          user.onboardingState !== "in_progress")
      ) {
        return repositoryFailure("VERSION_CONFLICT", "CAS conflict")
      }
      workingUser = Object.freeze({
        ...user,
        onboardingState: "completed",
        defaultLocale: input.locale,
        onboardingPreferences: input.preferences,
        version: user.version + 1,
      })
      return repositorySuccess(workingUser)
    },
  }

  const profiles: OwnerOnboardingCompletionDependencies["profiles"] = {
    async findByOwner(_context, owner) {
      reads.push("profile")
      owners.push(owner.ownerUserId)
      return repositorySuccess(currentProfile())
    },
    async updateByOwner(_context, owner, expectedVersion, patch) {
      writes.push("profile.update")
      owners.push(owner.ownerUserId)
      const profile = currentProfile()
      if (
        !profile ||
        profile.userId !== owner.ownerUserId ||
        profile.version !== expectedVersion
      ) {
        return repositoryFailure("VERSION_CONFLICT", "Profile CAS conflict")
      }
      workingProfile = Object.freeze({
        ...profile,
        displayName: patch.displayName ?? profile.displayName,
        bio: patch.bio ?? profile.bio,
        locale: patch.locale ?? profile.locale,
        version: profile.version + 1,
      })
      return repositorySuccess(workingProfile)
    },
  }

  const runTransaction: OwnerOnboardingCompletionDependencies["runTransaction"] =
    async (repositoryContext, run) => {
      transactionCalls += 1
      workingUser = Object.freeze({ ...committedUser })
      workingProfile = committedProfile
        ? Object.freeze({ ...committedProfile })
        : null
      const candidate = await run({
        ...repositoryContext,
        session: {} as ClientSession,
        transactionAttemptIdentity:
          createRepositoryTransactionAttemptIdentity(),
      })
      if (!candidate.ok) {
        workingUser = null
        workingProfile = null
        return Object.freeze({
          ok: false as const,
          code: "BUSINESS_OPERATION_REJECTED" as const,
          mayHaveCommitted: false,
          retryBusinessCommand: false as const,
          failure: candidate,
        })
      }
      committedUser = workingUser!
      committedProfile = workingProfile
      workingUser = null
      workingProfile = null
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
    dependencies: { users, profiles, runTransaction },
    reads,
    writes,
    owners,
    transactionCalls: () => transactionCalls,
    user: () => committedUser,
    profile: () => committedProfile,
    setUser: (user: UserOnboardingProjection) => {
      committedUser = user
    },
    setProfile: (profile: ProfileSelfProjection | null) => {
      committedProfile = profile
    },
    failNextUserCas: () => {
      failUserCas = true
    },
    forceUnknownCommit: () => {
      forcedOutcome = "UNKNOWN_COMMIT"
    },
  }
}

describe("owner onboarding application", () => {
  it("loads only page-safe owner data and sanitizes the Member sentinel", async () => {
    const harness = createHarness()
    const result = await loadOwnerOnboardingDto(
      onboardingContext(),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: {
        displayName: "",
        bio: "",
        locale: "en",
        intents: [],
        expectedUserVersion: 4,
        expectedProfileVersion: 7,
      },
    })
    expect(harness.owners).toEqual([OWNER, OWNER])
    expect(Object.keys(result.ok ? result.value : {})).toEqual([
      "displayName",
      "bio",
      "locale",
      "intents",
      "expectedUserVersion",
      "expectedProfileVersion",
    ])
    expect(JSON.stringify(result)).not.toMatch(
      new RegExp(`${OWNER}|${OTHER_OWNER}|email|userId|profileId`, "i")
    )
  })

  it("updates the existing profile before the final user CAS and commits atomically", async () => {
    const harness = createHarness()
    const result = await completeOwnerOnboarding(
      onboardingContext(),
      validInput,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      value: {
        onboardingState: "completed",
        displayName: "Hana Al Noor",
        bio: "Marketplace member",
        locale: "ar",
        intents: ["buy_products", "provide_services"],
        expectedUserVersion: 5,
        expectedProfileVersion: 8,
        idempotent: false,
      },
    })
    expect(harness.writes).toEqual(["profile.update", "user.complete"])
    expect(harness.user()).toMatchObject({
      onboardingState: "completed",
      defaultLocale: "ar",
      onboardingPreferences: {
        version: 1,
        intents: ["buy_products", "provide_services"],
      },
    })
    expect(harness.profile()).toMatchObject({
      displayName: "Hana Al Noor",
      bio: "Marketplace member",
      locale: "ar",
    })
    expect(harness.owners.every((owner) => owner === OWNER)).toBe(true)
  })

  it("rolls back the profile update when the final user CAS loses a race", async () => {
    const harness = createHarness()
    harness.failNextUserCas()

    const result = await completeOwnerOnboarding(
      onboardingContext(),
      validInput,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.writes).toEqual(["profile.update", "user.complete"])
    expect(harness.user()).toEqual(initialUser())
    expect(harness.profile()).toEqual(initialProfile())
  })

  it("accepts exact completed replay with stale versions and performs no writes", async () => {
    const harness = createHarness()
    expect(
      (
        await completeOwnerOnboarding(
          onboardingContext(),
          validInput,
          harness.dependencies
        )
      ).ok
    ).toBe(true)
    harness.writes.splice(0)

    const replay = await completeOwnerOnboarding(
      onboardingContext(),
      { ...validInput, expectedUserVersion: 1, expectedProfileVersion: 1 },
      harness.dependencies
    )

    expect(replay).toMatchObject({
      ok: true,
      value: {
        idempotent: true,
        expectedUserVersion: 5,
        expectedProfileVersion: 8,
      },
    })
    expect(harness.writes).toEqual([])
  })

  it("conflicts on a differing completed replay without writing", async () => {
    const harness = createHarness()
    await completeOwnerOnboarding(
      onboardingContext(),
      validInput,
      harness.dependencies
    )
    harness.writes.splice(0)

    const replay = await completeOwnerOnboarding(
      onboardingContext(),
      { ...validInput, displayName: "A Different Name" },
      harness.dependencies
    )

    expect(replay).toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect(harness.writes).toEqual([])
  })

  it("rejects stale initial versions before either write", async () => {
    const harness = createHarness()
    const result = await completeOwnerOnboarding(
      onboardingContext(),
      { ...validInput, expectedUserVersion: 3 },
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.writes).toEqual([])
  })

  it("rejects a durable suspended account even with a stale enabled principal", async () => {
    const harness = createHarness()
    harness.setUser(
      Object.freeze({ ...initialUser(), accountState: "suspended" })
    )

    const result = await completeOwnerOnboarding(
      onboardingContext(),
      validInput,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "ACCOUNT_STATE_DENIED" })
    expect(harness.writes).toEqual([])
  })

  it("never auto-seeds a missing compatibility profile", async () => {
    const harness = createHarness()
    harness.setProfile(null)

    const result = await completeOwnerOnboarding(
      onboardingContext(),
      validInput,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    expect(harness.writes).toEqual([])
  })

  it("reconciles an unknown commit from the exact durable completed state", async () => {
    const harness = createHarness()
    harness.forceUnknownCommit()

    const result = await completeOwnerOnboarding(
      onboardingContext(),
      validInput,
      harness.dependencies
    )

    expect(result).toMatchObject({ ok: true, value: { idempotent: true } })
    expect(harness.user().onboardingState).toBe("completed")
    expect(harness.writes).toEqual(["profile.update", "user.complete"])
    expect(harness.reads).toEqual(["user", "profile", "user", "profile"])
  })

  it.each([
    ["bootstrap sentinel", "Member"],
    ["case-folded sentinel", " member "],
    ["email-shaped display name", "person@example.test"],
    ["control characters", "Bad\u0000Name"],
    ["bidi override characters", "Bad\u202eName"],
    ["bidi isolate characters", "Bad\u2066Name"],
    ["overlength display name", "x".repeat(81)],
  ])("rejects %s before opening a transaction", async (_case, displayName) => {
    const harness = createHarness()
    const result = await completeOwnerOnboarding(
      onboardingContext(),
      { ...validInput, displayName },
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.transactionCalls()).toBe(0)
    expect(harness.reads).toEqual([])
    expect(harness.writes).toEqual([])
  })

  it("rejects client authority fields and keeps intents out of principals/capability reads", async () => {
    const harness = createHarness()
    const result = await completeOwnerOnboarding(
      onboardingContext(),
      { ...validInput, userId: OTHER_OWNER, grants: ["seller"] },
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.transactionCalls()).toBe(0)
    expect(USER_PROJECTION).not.toHaveProperty("onboardingPreferences")
    expect(onboardingContext().principal).not.toHaveProperty("intents")
    expect(onboardingContext().principal).not.toHaveProperty("capabilities")
    expect(onboardingContext().principal).not.toHaveProperty("grants")
  })

  it("treats the finite intent selection as a strict non-empty set", async () => {
    const harness = createHarness()
    for (const intents of [[], ["buy_products", "buy_products"], ["admin"]]) {
      expect(
        await completeOwnerOnboarding(
          onboardingContext(),
          { ...validInput, intents },
          harness.dependencies
        )
      ).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    }
    expect(createOnboardingPreferencesV1(validInput.intents)).toEqual({
      version: 1,
      intents: ["buy_products", "provide_services"],
    })
    expect(harness.transactionCalls()).toBe(0)
  })
})
