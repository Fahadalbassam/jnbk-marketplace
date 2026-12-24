import type { ClientSession } from "mongodb"
import { describe, expect, it } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import type { ProviderAgreementAcceptanceEvidenceDocument } from "@/lib/db/repositories/provider-agreement-acceptance-document"
import type { ProviderAgreementVersionDocument } from "@/lib/db/repositories/provider-agreement-version-document"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import type { ProviderProfileOwnerProjection } from "@/lib/db/repositories/provider-profile-document"
import type { UserProjection } from "@/lib/db/repositories/user-document"
import type { ProviderProfileId } from "@/lib/domain/providers/types"
import {
  hashProviderAgreementContent,
  PROVIDER_AGREEMENT_KEY,
} from "@/lib/domain/providers/provider-agreement"
import {
  acceptCurrentProviderAgreement,
  type ProviderAgreementAcceptanceCommandContext,
  type ProviderAgreementAcceptanceCommandDependencies,
} from "@/lib/providers/agreement/application"
import { getCurrentProviderAgreementReadiness } from "@/lib/providers/agreement/readiness"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000101")
const PROFILE_ID = "10000000-0000-4000-8000-000000000001"
const NOW = new Date("2026-08-23T09:00:00.000Z")

function profile(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROFILE_ID,
    userId: OWNER,
    state: "draft",
    publicHandle: null,
    publicVisibility: false,
    providerType: "individual",
    categoryCodes: ["graphics-design.logo-design"],
    serviceTypeScopes: [],
    deliveryMode: "remote",
    regionCode: "sa-riyadh",
    city: "Riyadh",
    serviceAreaSummary: "Greater Riyadh",
    publicTitle: "Professional logo designer",
    publicSummary: "Bilingual logo delivery.",
    skills: [{ skillId: "skill.brand-identity" }],
    languages: [{ code: "en" }],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: "Weekdays",
    createdAt: NOW,
    updatedAt: NOW,
    version: 3,
    ...overrides,
  })
}

function grant(): CapabilityGrantProjection {
  return Object.freeze({
    _id: "20000000-0000-4000-8000-000000000001",
    userId: OWNER,
    capabilityCode: "services.provider",
    scopeType: "account",
    scopeId: null,
    status: "active",
    sourceType: "provider_onboarding_start",
    sourceId: PROFILE_ID,
    effectiveFrom: new Date(NOW.getTime() - 60_000),
    effectiveUntil: null,
    version: 1,
  })
}

function user(): UserProjection {
  return Object.freeze({
    _id: OWNER,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
    securityVersion: 7,
    version: 1,
  })
}

function version(
  versionValue: string,
  englishContent: string
): ProviderAgreementVersionDocument {
  const contentByLocale = Object.freeze({
    en: englishContent,
    ar: `Arabic fixture for ${versionValue}`,
  })
  return Object.freeze({
    _id: `agreement-${versionValue}`,
    agreementKey: PROVIDER_AGREEMENT_KEY,
    version: versionValue,
    publicationState: "PUBLISHED",
    effectiveAt: NOW,
    contentByLocale,
    contentHash: hashProviderAgreementContent(contentByLocale),
    createdAt: NOW,
  })
}

function context(): ProviderAgreementAcceptanceCommandContext {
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
      requestId: "agreement-request",
      correlationId: "agreement-correlation",
      actorUserId: OWNER,
      securityVersion: 7,
    }),
    networkDigest: "a".repeat(64),
    localePresented: "en",
  })
}

function readinessInput(): Parameters<
  typeof getCurrentProviderAgreementReadiness
>[0] {
  return {
    ownerUserId: OWNER,
    providerCandidateId: PROFILE_ID,
    repositoryContext: context().repositoryContext,
    evaluatedAt: NOW,
  }
}

function acceptanceKey(
  evidence: Pick<
    ProviderAgreementAcceptanceEvidenceDocument,
    | "ownerUserId"
    | "providerCandidateId"
    | "agreementVersion"
    | "agreementContentHash"
  >
): string {
  return [
    evidence.ownerUserId,
    evidence.providerCandidateId,
    evidence.agreementVersion,
    evidence.agreementContentHash,
  ].join("|")
}

function createHarness(
  currentVersion: ProviderAgreementVersionDocument | null
) {
  let current = currentVersion
  let profileState: ProviderProfileOwnerProjection["state"] = "draft"
  let profileVersion = 3
  const evidenceByKey = new Map<
    string,
    ProviderAgreementAcceptanceEvidenceDocument
  >()
  const auditInputs: Array<Record<string, unknown>> = []
  let createCalls = 0

  const dependencies: ProviderAgreementAcceptanceCommandDependencies = {
    users: {
      async findByUserId() {
        return repositorySuccess(user())
      },
    },
    providerProfiles: {
      async findByOwner() {
        return repositorySuccess(
          profile({ state: profileState, version: profileVersion })
        )
      },
      async transitionStateByOwner(_ctx, _query, expectedVersion) {
        profileState = "active"
        profileVersion = expectedVersion + 1
        return repositorySuccess({
          profile: profile({
            state: "active",
            version: profileVersion,
          }),
          auditIntent: {
            actorPrincipalId: OWNER,
            targetOwnerUserId: OWNER,
            providerProfileId: PROFILE_ID as ProviderProfileId,
            priorState: "draft" as const,
            nextState: "active" as const,
            priorVersion: expectedVersion,
            resultVersion: expectedVersion + 1,
            reasonCode: "provider-onboarding-complete",
            evaluatorVersion: "provider-readiness-v2",
            requestId: "agreement-request",
            correlationId: "agreement-correlation",
            timestamp: NOW,
          },
        })
      },
    },
    providerRestrictions: {
      async findByOwner() {
        return repositorySuccess({
          ownerUserId: OWNER,
          providerProfileId: PROFILE_ID as ProviderProfileId,
          providerActivityBlocked: false,
          publicationBlocked: false,
          publicProfileBlocked: false,
          version: 1,
        })
      },
    },
    providerFirstPrivateGig: {
      async listOwnedHeads() {
        return repositorySuccess(
          Object.freeze([
            Object.freeze({
              serviceId: "gig-1",
              ownerUserId: OWNER,
              providerProfileId: PROFILE_ID,
              draftState: "DRAFT" as const,
            }),
          ]) as never
        )
      },
    },
    capabilityGrants: {
      async findActiveByScope() {
        return repositorySuccess(grant())
      },
    },
    versions: {
      async findCurrent() {
        return repositorySuccess(current)
      },
    },
    acceptances: {
      async findExact(_ctx, lookup) {
        return repositorySuccess(
          evidenceByKey.get(acceptanceKey(lookup)) ?? null
        )
      },
      async create(_ctx, evidence) {
        createCalls += 1
        const key = acceptanceKey(evidence)
        if (evidenceByKey.has(key)) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "acceptance already exists"
          )
        }
        evidenceByKey.set(key, evidence)
        return repositorySuccess(evidence)
      },
    },
    audit: {
      async appendAgreementAccepted(_ctx, input) {
        auditInputs.push({ ...input })
        return repositorySuccess({ eventId: input.eventId })
      },
    },
    onboardingAudit: {
      async appendActivationCompleted(_ctx, input) {
        return repositorySuccess({ eventId: input.eventId })
      },
    },
    runTransaction: async (ctx, run) => {
      const result = await run({
        ...ctx,
        session: {} as ClientSession,
        transactionAttemptIdentity:
          createRepositoryTransactionAttemptIdentity(),
      })
      return result.ok
        ? { ok: true as const, value: result.value }
        : {
            ok: false as const,
            code: "BUSINESS_OPERATION_REJECTED" as const,
            mayHaveCommitted: false,
            retryBusinessCommand: false as const,
            failure: result,
          }
    },
    now: () => NOW,
  }

  return {
    dependencies,
    setCurrent(value: ProviderAgreementVersionDocument | null) {
      current = value
    },
    evidenceByKey,
    auditInputs,
    createCalls: () => createCalls,
  }
}

function acceptInput(value: ProviderAgreementVersionDocument, suffix: string) {
  return {
    version: value.version,
    contentHash: value.contentHash,
    acceptanceId: `30000000-0000-4000-8000-000000000${suffix}`,
    auditEventId: `40000000-0000-4000-8000-000000000${suffix}`,
    activationAuditEventId: `50000000-0000-4000-8000-000000000${suffix}`,
  }
}

describe("P2 provider agreement authority", () => {
  it("fails closed with no current version until owner-approved content exists", async () => {
    const harness = createHarness(null)

    const readiness = await getCurrentProviderAgreementReadiness(
      readinessInput(),
      {
        versions: harness.dependencies.versions,
        acceptances: harness.dependencies.acceptances,
      }
    )
    expect(readiness).toEqual({
      ok: true,
      value: {
        state: "NO_CURRENT_AGREEMENT",
        current: null,
        acceptance: null,
      },
    })

    const result = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(version("v1", "unused"), "001"),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "NO_CURRENT_AGREEMENT" })
    expect(harness.createCalls()).toBe(0)
  })

  it("binds acceptance to the exact current version and requires re-acceptance for v2", async () => {
    const v1 = version("v1", "v1 legal fixture")
    const v2 = version("v2", "v2 legal fixture")
    const harness = createHarness(v1)

    const acceptedV1 = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(v1, "002"),
      harness.dependencies
    )
    expect(acceptedV1).toMatchObject({
      ok: true,
      value: { version: "v1", alreadyAccepted: false },
    })

    const v1Readiness = await getCurrentProviderAgreementReadiness(
      readinessInput(),
      {
        versions: harness.dependencies.versions,
        acceptances: harness.dependencies.acceptances,
      }
    )
    expect(v1Readiness).toMatchObject({
      ok: true,
      value: { state: "CURRENT_ACCEPTED", current: { version: "v1" } },
    })

    harness.setCurrent(v2)
    const v2Readiness = await getCurrentProviderAgreementReadiness(
      readinessInput(),
      {
        versions: harness.dependencies.versions,
        acceptances: harness.dependencies.acceptances,
      }
    )
    expect(v2Readiness).toMatchObject({
      ok: true,
      value: { state: "CURRENT_NOT_ACCEPTED", current: { version: "v2" } },
    })

    const staleV1 = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(v1, "003"),
      harness.dependencies
    )
    expect(staleV1).toEqual({ ok: false, code: "VERSION_STALE" })

    const acceptedV2 = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(v2, "004"),
      harness.dependencies
    )
    expect(acceptedV2).toMatchObject({
      ok: true,
      value: { version: "v2", alreadyAccepted: false },
    })
    expect(harness.createCalls()).toBe(2)
    expect(harness.auditInputs).toHaveLength(2)
    expect(JSON.stringify(harness.auditInputs)).not.toContain("legal fixture")
    expect(harness.auditInputs[0]).not.toHaveProperty("networkDigest")

    const v1Evidence = harness.evidenceByKey.get(
      acceptanceKey({
        ownerUserId: OWNER,
        providerCandidateId: PROFILE_ID,
        agreementVersion: v1.version,
        agreementContentHash: v1.contentHash,
      })
    )
    expect(v1Evidence).toMatchObject({
      agreementVersion: "v1",
      agreementContentHash: v1.contentHash,
      networkDigest: "a".repeat(64),
    })
    expect(Object.isFrozen(v1Evidence)).toBe(true)
    expect(v1Evidence?.agreementVersion).toBe("v1")

    const v2Evidence = harness.evidenceByKey.get(
      acceptanceKey({
        ownerUserId: OWNER,
        providerCandidateId: PROFILE_ID,
        agreementVersion: v2.version,
        agreementContentHash: v2.contentHash,
      })
    )
    expect(v2Evidence?.agreementVersion).toBe("v2")
  })

  it("is idempotent for the exact current version and rejects a hash-mismatched view", async () => {
    const current = version("v1", "fixture")
    const harness = createHarness(current)
    const first = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(current, "005"),
      harness.dependencies
    )
    expect(first).toMatchObject({ ok: true, value: { alreadyAccepted: false } })

    const replay = await acceptCurrentProviderAgreement(
      context(),
      {
        ...acceptInput(current, "006"),
        auditEventId: "40000000-0000-4000-8000-000000000006",
      },
      harness.dependencies
    )
    expect(replay).toMatchObject({ ok: true, value: { alreadyAccepted: true } })
    expect(harness.createCalls()).toBe(1)
    expect(harness.auditInputs).toHaveLength(1)

    const staleHash = await acceptCurrentProviderAgreement(
      context(),
      {
        ...acceptInput(current, "007"),
        contentHash: "f".repeat(64),
        auditEventId: "40000000-0000-4000-8000-000000000007",
      },
      harness.dependencies
    )
    expect(staleHash).toEqual({ ok: false, code: "VERSION_STALE" })
    expect(harness.createCalls()).toBe(1)
  })

  it("keeps concurrent current-version acceptance evidence unique", async () => {
    const current = version("v1", "fixture")
    const harness = createHarness(current)

    const [first, second] = await Promise.all([
      acceptCurrentProviderAgreement(
        context(),
        acceptInput(current, "008"),
        harness.dependencies
      ),
      acceptCurrentProviderAgreement(
        context(),
        acceptInput(current, "009"),
        harness.dependencies
      ),
    ])

    expect(first.ok || second.ok).toBe(true)
    expect(
      [first, second].filter(
        (result) => result.ok && result.value.alreadyAccepted === false
      )
    ).toHaveLength(1)
    expect(harness.evidenceByKey.size).toBe(1)
    expect(harness.auditInputs).toHaveLength(1)
  })

  it("rolls back draft acceptance when activation is not ready", async () => {
    const current = version("v1", "fixture")
    const harness = createHarness(current)
    const dependencies = {
      ...harness.dependencies,
      providerProfiles: {
        ...harness.dependencies.providerProfiles,
        async findByOwner() {
          return repositorySuccess(
            profile({
              providerType: null,
              categoryCodes: [],
              publicTitle: null,
              publicSummary: null,
              skills: [],
              languages: [],
              availabilitySummary: null,
            })
          )
        },
      },
    }

    const result = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(current, "010"),
      dependencies
    )

    expect(result).toEqual({ ok: false, code: "ACCEPTANCE_CONFLICT" })
  })

  it("does not mask activation STATE_CONFLICT as agreement success when profile remains draft", async () => {
    const current = version("v1", "fixture")
    const harness = createHarness(current)
    const input = acceptInput(current, "011")
    const evidence = Object.freeze({
      _id: input.acceptanceId,
      schemaVersion: 1 as const,
      acceptanceId: input.acceptanceId,
      ownerUserId: OWNER,
      providerCandidateId: PROFILE_ID,
      agreementKey: PROVIDER_AGREEMENT_KEY,
      agreementVersion: current.version,
      agreementContentHash: current.contentHash,
      acceptedAt: NOW,
      localePresented: "en" as const,
      requestId: "agreement-request",
      correlationId: "agreement-correlation",
      networkDigest: "a".repeat(64),
      createdAt: NOW,
    })
    harness.evidenceByKey.set(acceptanceKey(evidence), evidence)
    const dependencies = {
      ...harness.dependencies,
      providerProfiles: {
        ...harness.dependencies.providerProfiles,
        async transitionStateByOwner() {
          return repositoryFailure("STATE_CONFLICT", "activation race")
        },
      },
    }

    const result = await acceptCurrentProviderAgreement(
      context(),
      input,
      dependencies
    )

    expect(result).toEqual({ ok: false, code: "ACCEPTANCE_CONFLICT" })
  })

  it("allows active provider reacceptance without reactivation", async () => {
    const current = version("v1", "fixture")
    const harness = createHarness(current)
    const dependencies = {
      ...harness.dependencies,
      providerProfiles: {
        async findByOwner() {
          return repositorySuccess(profile({ state: "active", version: 4 }))
        },
        async transitionStateByOwner() {
          throw new Error("must not reactivate active provider")
        },
      },
    }

    const result = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(current, "012"),
      dependencies
    )

    expect(result).toMatchObject({ ok: true, value: { alreadyAccepted: false } })
  })

  it("uses one command timestamp for agreement lookup and acceptance evidence", async () => {
    const current = version("v1", "fixture")
    const harness = createHarness(current)
    const observedAt: Date[] = []
    const findCurrent = harness.dependencies.versions.findCurrent
    const dependencies = {
      ...harness.dependencies,
      versions: {
        async findCurrent(
          ctx: Parameters<typeof findCurrent>[0],
          key: Parameters<typeof findCurrent>[1],
          evaluatedAt: Parameters<typeof findCurrent>[2]
        ) {
          observedAt.push(evaluatedAt)
          return findCurrent(ctx, key, evaluatedAt)
        },
      },
    }

    const result = await acceptCurrentProviderAgreement(
      context(),
      acceptInput(current, "013"),
      dependencies
    )

    expect(result.ok).toBe(true)
    expect(observedAt.every((value) => value.getTime() === NOW.getTime())).toBe(
      true
    )
    expect(
      harness.auditInputs.every(
        (entry) =>
          entry.occurredAt instanceof Date &&
          entry.occurredAt.getTime() === NOW.getTime()
      )
    ).toBe(true)
  })
})
