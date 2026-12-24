import { MongoServerError, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { CAPABILITY_GRANT_PROJECTION } from "@/lib/db/repositories/capability-grant-document"
import {
  mapProviderProfileOwnerProjectionToDomain,
  resolvePersistedProviderServiceTypeScopes,
} from "@/lib/db/repositories/provider-profile-document"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { RoleAssignmentRepository } from "@/lib/db/repositories/role-assignment.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { buildProviderActivationReadinessProof } from "@/lib/domain/providers/provider-readiness"
import {
  PROVIDER_READINESS_EVALUATOR_VERSION,
  type ProviderActivationReadinessProof,
} from "@/lib/domain/providers/types"
import {
  createCompleteProviderContent,
  FIXED_TIME,
  GRANT_ID,
  OTHER_USER_ID,
  OWNER_ID,
  PROVIDER_PROFILE_ID,
  ROLE_ASSIGNMENT_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

const baseContext: RepositoryContext = Object.freeze({
  requestId: "request-provider",
  correlationId: "correlation-provider",
  actorUserId: OWNER_ID,
  securityVersion: 1,
})

const operatorContext: RepositoryContext = Object.freeze({
  requestId: "request-operator",
  correlationId: "correlation-operator",
  actorUserId: OTHER_USER_ID,
  securityVersion: 1,
})

function buildTrustedActivationProof() {
  return buildProviderActivationReadinessProof({
    principalUserId: OWNER_ID,
    readinessInput: {
      accountState: "enabled",
      profile: {
        providerProfileId: PROVIDER_PROFILE_ID,
        ownerUserId: OWNER_ID,
        state: "draft",
        publicHandle: null,
        publicVisibility: false,
        content: createCompleteProviderContent(),
        version: 1,
      },
      phoneVerification: { verified: true },
      agreements: { allRequiredAccepted: true },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
      firstPrivateGigDraftPresent: true,
      evaluatedAt: FIXED_TIME,
    },
  })!
}

function fakeDb(collection: object): Db {
  return { collection: () => collection } as unknown as Db
}

function duplicateKeyError(): MongoServerError {
  const error = new MongoServerError({ message: "duplicate key" })
  error.code = 11000
  return error
}

describe("provider profile repository", () => {
  it("rejects malformed providerProfileId before insert", async () => {
    const insertOne = vi.fn()
    const repository = new ProviderProfileRepository({
      db: fakeDb({ insertOne }),
      now: () => FIXED_TIME,
    })

    await expect(
      repository.createDraftProfile(baseContext, {
        providerProfileId: "not-a-uuid",
        userId: OWNER_ID,
      })
    ).rejects.toThrow(/Invalid provider profile id/)
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("creates one owned draft profile per user", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ insertOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.createDraftProfile(baseContext, {
      providerProfileId: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.userId).toBe(OWNER_ID)
      expect(result.value.state).toBe("draft")
      expect(result.value.version).toBe(1)
    }
  })

  it("returns stable conflict on concurrent create", async () => {
    const existing = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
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
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }
    const insertOne = vi.fn().mockRejectedValue(duplicateKeyError())
    const findOne = vi.fn().mockResolvedValue(existing)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ insertOne, findOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.createDraftProfile(baseContext, {
      providerProfileId: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("STATE_CONFLICT")
    }
  })

  it("scopes owner lookup to the exact owner user id", async () => {
    const findOne = vi.fn().mockResolvedValue(null)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOne }),
    })

    await repository.findByOwner(baseContext, { ownerUserId: OWNER_ID })
    expect(findOne).toHaveBeenCalledWith(
      { userId: OWNER_ID },
      expect.objectContaining({
        projection: expect.objectContaining({ userId: 1 }),
      })
    )
  })

  it("denies cross-user profile updates via owner predicate", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.updateByOwner(
      baseContext,
      { ownerUserId: OTHER_USER_ID },
      1,
      { publicTitle: "forged" }
    )
    expect(result.ok).toBe(false)
    const [filter] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toEqual({
      userId: OTHER_USER_ID,
      version: 1,
      state: { $ne: "archived" },
    })
  })

  it("uses expected-version CAS and increments once", async () => {
    const returned = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
      publicHandle: null,
      publicVisibility: false,
      providerType: null,
      categoryCodes: [],
      serviceTypeScopes: [],
      deliveryMode: null,
      regionCode: null,
      city: null,
      serviceAreaSummary: null,
      publicTitle: "Title",
      publicSummary: null,
      skills: [],
      languages: [],
      workExperience: [],
      education: [],
      credentials: [],
      portfolio: [],
      availabilitySummary: null,
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 2,
    }
    const findOneAndUpdate = vi.fn().mockResolvedValue(returned)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.updateByOwner(
      baseContext,
      { ownerUserId: OWNER_ID },
      1,
      { publicTitle: "Title" }
    )
    expect(result.ok).toBe(true)
    const [, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(update.$set.version).toBe(2)
  })

  it("63. retires the legacy service-type key in the same CAS write", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      version: 2,
    })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    await repository.updateByOwner(baseContext, { ownerUserId: OWNER_ID }, 1, {
      serviceTypeScopes: [
        {
          categoryKey: "graphics-design.ui-ux-design",
          groupKey: "dev-scope",
          valueKeys: ["web-app"],
        },
      ],
    })

    const [, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(update.$unset).toEqual({ serviceTypeCodes: "" })
    expect(update.$set.serviceTypeScopes).toEqual([
      {
        categoryKey: "graphics-design.ui-ux-design",
        groupKey: "dev-scope",
        valueKeys: ["web-app"],
      },
    ])
    expect(findOneAndUpdate).toHaveBeenCalledTimes(1)
  })

  it("leaves the legacy key untouched when the write carries no service types", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      version: 2,
    })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    await repository.updateByOwner(baseContext, { ownerUserId: OWNER_ID }, 1, {
      publicTitle: "Title",
    })

    const [, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(update).not.toHaveProperty("$unset")
  })

  it("canonicalizes persisted service-type scopes before the write", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      version: 2,
    })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    await repository.updateByOwner(baseContext, { ownerUserId: OWNER_ID }, 1, {
      serviceTypeScopes: [
        {
          categoryKey: "programming-tech.ecommerce-development",
          groupKey: "dev-scope",
          valueKeys: ["ecommerce"],
        },
        {
          categoryKey: "graphics-design.ui-ux-design",
          groupKey: "dev-scope",
          valueKeys: ["web-app", "landing-site"],
        },
      ],
    })

    const [, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(update.$set.serviceTypeScopes).toEqual([
      {
        categoryKey: "graphics-design.ui-ux-design",
        groupKey: "dev-scope",
        valueKeys: ["landing-site", "web-app"],
      },
      {
        categoryKey: "programming-tech.ecommerce-development",
        groupKey: "dev-scope",
        valueKeys: ["ecommerce"],
      },
    ])
  })

  it("rejects a duplicated category scope before the write", async () => {
    const findOneAndUpdate = vi.fn()
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    await expect(
      repository.updateByOwner(baseContext, { ownerUserId: OWNER_ID }, 1, {
        serviceTypeScopes: [
          {
            categoryKey: "graphics-design.ui-ux-design",
            groupKey: "dev-scope",
            valueKeys: ["web-app"],
          },
          {
            categoryKey: "graphics-design.ui-ux-design",
            groupKey: "dev-scope",
            valueKeys: ["landing-site"],
          },
        ],
      })
    ).rejects.toThrow()
    expect(findOneAndUpdate).not.toHaveBeenCalled()
  })

  it("rejects stale version updates", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.updateByOwner(
      baseContext,
      { ownerUserId: OWNER_ID },
      99,
      { publicTitle: "stale" }
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("VERSION_CONFLICT")
    }
  })

  it("blocks archived profile updates", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate }),
    })
    const result = await repository.updateByOwner(
      baseContext,
      { ownerUserId: OWNER_ID },
      1,
      { publicTitle: "blocked" }
    )
    expect(result.ok).toBe(false)
    const [filter] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter.state).toEqual({ $ne: "archived" })
  })

  it("normalizes public handle lookup to lowercase", async () => {
    const findOne = vi.fn().mockResolvedValue(null)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOne }),
    })

    await repository.findActivePublicByHandle(baseContext, "Designer-1")
    expect(findOne.mock.calls[0]?.[0]).toEqual({
      publicHandle: "designer-1",
      state: "active",
      publicVisibility: true,
    })
  })

  it("rejects publicHandle and publicVisibility in owner content updates", async () => {
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOneAndUpdate: vi.fn() }),
      now: () => FIXED_TIME,
    })

    for (const patch of [
      { publicHandle: "designer-1" },
      { publicHandle: "!!bad!!" },
      { publicVisibility: true },
    ]) {
      await expect(
        repository.updateByOwner(
          baseContext,
          { ownerUserId: OWNER_ID },
          1,
          patch as never
        )
      ).rejects.toThrow(/Unexpected provider profile patch field/)
    }
  })

  it("enforces eligible state transitions with CAS and audit intent", async () => {
    const current = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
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
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }
    const findOne = vi
      .fn()
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({
        ...current,
        state: "active",
        version: 2,
      })
    const findOneAndUpdate = vi.fn().mockResolvedValue({
      ...current,
      state: "active",
      version: 2,
    })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOne, findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.transitionStateByOwner(
      baseContext,
      { ownerUserId: OWNER_ID },
      1,
      {
        nextState: "active",
        reasonCode: "onboarding-complete",
        activationProof: buildTrustedActivationProof(),
      }
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.profile.state).toBe("active")
      expect(result.value.auditIntent.reasonCode).toBe("onboarding-complete")
      expect(result.value.auditIntent.evaluatorVersion).toBe(
        PROVIDER_READINESS_EVALUATOR_VERSION
      )
      expect(result.value.auditIntent.requestId).toBe("request-provider")
      expect(result.value.auditIntent.correlationId).toBe("correlation-provider")
      expect(result.value.auditIntent.actorPrincipalId).toBe(OWNER_ID)
      expect(result.value.auditIntent.targetOwnerUserId).toBe(OWNER_ID)
      expect(result.value.auditIntent.timestamp).toEqual(FIXED_TIME)
    }
    const [filter] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toEqual({
      userId: OWNER_ID,
      version: 1,
      state: "draft",
    })
  })

  it("records operator actor separately from target owner in audit intent", async () => {
    const current = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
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
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }
    const findOne = vi.fn().mockResolvedValue(current)
    const findOneAndUpdate = vi.fn().mockResolvedValue({
      ...current,
      state: "active",
      version: 2,
    })
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOne, findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.transitionStateByOwner(
      operatorContext,
      { ownerUserId: OWNER_ID },
      1,
      {
        nextState: "active",
        reasonCode: "operator-activation",
        activationProof: buildTrustedActivationProof(),
      }
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.auditIntent.actorPrincipalId).toBe(OTHER_USER_ID)
      expect(result.value.auditIntent.targetOwnerUserId).toBe(OWNER_ID)
    }
  })

  it("rejects forged activation proof for draft to active transitions", async () => {
    const current = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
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
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }
    const findOne = vi.fn().mockResolvedValue(current)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.transitionStateByOwner(
      baseContext,
      { ownerUserId: OWNER_ID },
      1,
      {
        nextState: "active",
        reasonCode: "forged-proof",
        activationProof: {
          providerProfileId: PROVIDER_PROFILE_ID,
          ownerUserId: OWNER_ID,
          expectedProfileVersion: 1,
          evaluatorVersion: PROVIDER_READINESS_EVALUATOR_VERSION,
          evaluatedAt: FIXED_TIME,
        } as unknown as ProviderActivationReadinessProof,
      }
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("STATE_CONFLICT")
    }
  })

  it("requires activation proof for draft to active transitions", async () => {
    const current = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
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
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }
    const findOne = vi.fn().mockResolvedValue(current)
    const repository = new ProviderProfileRepository({
      db: fakeDb({ findOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.transitionStateByOwner(
      baseContext,
      { ownerUserId: OWNER_ID },
      1,
      { nextState: "active", reasonCode: "missing-proof" }
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("STATE_CONFLICT")
    }
  })
})

describe("legacy service-type compatibility at the persistence boundary", () => {
  function persisted(overrides: Record<string, unknown> = {}) {
    return { serviceTypeScopes: [], ...overrides }
  }

  it("55. maps a missing legacy key and missing scopes to no scopes", () => {
    expect(resolvePersistedProviderServiceTypeScopes({})).toEqual([])
  })

  it.each([
    ["an empty legacy array", []],
    ["an explicit null", null],
    ["an explicit undefined", undefined],
  ])("56. maps %s to no scopes", (_name, serviceTypeCodes) => {
    expect(
      resolvePersistedProviderServiceTypeScopes(
        persisted({ serviceTypeCodes })
      )
    ).toEqual([])
  })

  it("57. prefers valid scopes when an empty legacy array is also present", () => {
    expect(
      resolvePersistedProviderServiceTypeScopes({
        serviceTypeCodes: [],
        serviceTypeScopes: [
          {
            categoryKey: "graphics-design.ui-ux-design",
            groupKey: "dev-scope",
            valueKeys: ["web-app"],
          },
        ],
      })
    ).toEqual([
      {
        categoryKey: "graphics-design.ui-ux-design",
        groupKey: "dev-scope",
        valueKeys: ["web-app"],
      },
    ])
  })

  it.each([
    ["a single value", ["web-app"]],
    ["multiple values", ["web-app", "landing-site"]],
  ])("refuses to guess a distribution for %s", (_name, serviceTypeCodes) => {
    expect(() =>
      resolvePersistedProviderServiceTypeScopes(persisted({ serviceTypeCodes }))
    ).toThrow(/explicit development cleanup/i)
  })

  it("never echoes the ambiguous legacy values", () => {
    try {
      resolvePersistedProviderServiceTypeScopes(
        persisted({ serviceTypeCodes: ["secret-value"] })
      )
      throw new Error("expected a data-integrity failure")
    } catch (error) {
      expect((error as Error).message).not.toContain("secret-value")
    }
  })

  it.each([
    ["a string", "web-app"],
    ["a number", 7],
    ["an object", { web: "app" }],
  ])("refuses %s as a legacy value", (_name, serviceTypeCodes) => {
    expect(() =>
      resolvePersistedProviderServiceTypeScopes(persisted({ serviceTypeCodes }))
    ).toThrow(/malformed/i)
  })

  it("canonicalizes a valid persisted scope list", () => {
    expect(
      resolvePersistedProviderServiceTypeScopes({
        serviceTypeScopes: [
          {
            categoryKey: "programming-tech.ecommerce-development",
            groupKey: "dev-scope",
            valueKeys: ["ecommerce"],
          },
          {
            categoryKey: "graphics-design.ui-ux-design",
            groupKey: "dev-scope",
            valueKeys: ["web-app", "landing-site"],
          },
        ],
      })
    ).toEqual([
      {
        categoryKey: "graphics-design.ui-ux-design",
        groupKey: "dev-scope",
        valueKeys: ["landing-site", "web-app"],
      },
      {
        categoryKey: "programming-tech.ecommerce-development",
        groupKey: "dev-scope",
        valueKeys: ["ecommerce"],
      },
    ])
  })

  it("surfaces the legacy failure through the owner-projection mapper", () => {
    const projection = {
      _id: PROVIDER_PROFILE_ID,
      userId: OWNER_ID,
      state: "draft" as const,
      publicHandle: null,
      publicVisibility: false,
      providerType: null,
      categoryCodes: [],
      serviceTypeScopes: [],
      serviceTypeCodes: ["web-app"],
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
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }

    expect(() =>
      mapProviderProfileOwnerProjectionToDomain(projection)
    ).toThrow()
    expect(
      mapProviderProfileOwnerProjectionToDomain({
        ...projection,
        serviceTypeCodes: [],
      }).content.serviceTypeScopes
    ).toEqual([])
  })
})

describe("capability grant repository", () => {
  it("issues and revokes grants with expected version CAS", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const repository = new CapabilityGrantRepository({
      db: fakeDb({ insertOne }),
      now: () => FIXED_TIME,
    })

    const issued = await repository.issueGrant(baseContext, {
      grantId: GRANT_ID,
      userId: OWNER_ID,
      capabilityCode: "provider.review",
      scopeType: "platform",
      scopeId: null,
      sourceType: "manual",
      sourceId: "case-1",
      issuedBy: OWNER_ID,
      effectiveFrom: FIXED_TIME,
      effectiveUntil: null,
      policyVersion: "v1",
    })
    expect(issued.ok).toBe(true)

    const findOneAndUpdate = vi.fn().mockResolvedValue({
      _id: GRANT_ID,
      userId: OWNER_ID,
      capabilityCode: "provider.review",
      scopeType: "platform",
      scopeId: null,
      status: "revoked",
      sourceType: "manual",
      sourceId: "case-1",
      effectiveFrom: FIXED_TIME,
      effectiveUntil: null,
      version: 2,
    })
    const revokeRepository = new CapabilityGrantRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const revoked = await revokeRepository.revokeGrant(baseContext, {
      grantId: GRANT_ID,
      userId: OWNER_ID,
      expectedVersion: 1,
      revokedBy: OWNER_ID,
      revokeReasonCode: "policy",
    })
    expect(revoked.ok).toBe(true)
  })

  it("queries active grants by exact scope and expiry", async () => {
    const findOne = vi.fn().mockResolvedValue(null)
    const repository = new CapabilityGrantRepository({
      db: fakeDb({ findOne }),
      now: () => FIXED_TIME,
    })
    await repository.findActiveByScope(
      baseContext,
      {
        userId: OWNER_ID,
        capabilityCode: "provider.review",
        scopeType: "platform",
        scopeId: null,
      },
      FIXED_TIME
    )
    expect(findOne.mock.calls[0]?.[0]).toEqual({
      userId: OWNER_ID,
      capabilityCode: "provider.review",
      scopeType: "platform",
      scopeId: null,
      status: "active",
      effectiveFrom: { $lte: FIXED_TIME },
      $or: [{ effectiveUntil: null }, { effectiveUntil: { $gt: FIXED_TIME } }],
    })
  })

  it("lists only currently effective active grants for the trusted user", async () => {
    const toArray = vi.fn().mockResolvedValue([])
    const find = vi.fn().mockReturnValue({ toArray })
    const repository = new CapabilityGrantRepository({ db: fakeDb({ find }) })

    await repository.listActiveForUser(baseContext, OWNER_ID, FIXED_TIME)

    expect(find).toHaveBeenCalledWith(
      {
        userId: OWNER_ID,
        status: "active",
        effectiveFrom: { $lte: FIXED_TIME },
        $or: [
          { effectiveUntil: null },
          { effectiveUntil: { $gt: FIXED_TIME } },
        ],
      },
      {
        projection: CAPABILITY_GRANT_PROJECTION,
        session: baseContext.session,
      }
    )
    expect(toArray).toHaveBeenCalledOnce()
  })
})

describe("role assignment repository", () => {
  it("issues scoped role assignments and revokes with CAS", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const repository = new RoleAssignmentRepository({
      db: fakeDb({ insertOne }),
      now: () => FIXED_TIME,
    })
    const issued = await repository.issueAssignment(baseContext, {
      assignmentId: ROLE_ASSIGNMENT_ID,
      userId: OWNER_ID,
      roleCode: "provider.reviewer",
      scopeType: "queue",
      scopeId: "default",
      issuedBy: OWNER_ID,
      effectiveFrom: FIXED_TIME,
      effectiveUntil: null,
      policyVersion: "v1",
    })
    expect(issued.ok).toBe(true)

    const findOneAndUpdate = vi.fn().mockResolvedValue({
      _id: ROLE_ASSIGNMENT_ID,
      userId: OWNER_ID,
      roleCode: "provider.reviewer",
      scopeType: "queue",
      scopeId: "default",
      status: "revoked",
      effectiveFrom: FIXED_TIME,
      effectiveUntil: null,
      version: 2,
    })
    const revokeRepository = new RoleAssignmentRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const revoked = await revokeRepository.revokeAssignment(baseContext, {
      assignmentId: ROLE_ASSIGNMENT_ID,
      userId: OWNER_ID,
      expectedVersion: 1,
      revokedBy: OWNER_ID,
      revokeReasonCode: "rotation",
    })
    expect(revoked.ok).toBe(true)
  })
})
