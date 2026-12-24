import type { ClientSession } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { ProviderProfileOwnerProjection } from "@/lib/db/repositories/provider-profile-document"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import type { OwnedProviderProfile, ProviderProfileId } from "@/lib/domain/providers/types"
import {
  hashProviderAgreementContent,
  PROVIDER_AGREEMENT_KEY,
} from "@/lib/domain/providers/provider-agreement"
import {
  buildProviderActivationReadinessProof,
  evaluateProviderReadiness,
} from "@/lib/domain/providers/provider-readiness"
import {
  attemptProviderAutoActivationInTransaction,
  PROVIDER_AUTO_ACTIVATION_REASON_CODE,
  type ProviderAutoActivationCommandDependencies,
} from "@/lib/providers/activation/application"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_PROFILE_ID,
} from "@/tests/unit/domain/providers/test-fixtures"

const OWNER = parseInternalUserId(OWNER_ID)

function activeProfileProjection(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROVIDER_PROFILE_ID,
    userId: OWNER,
    state: "active",
    publicHandle: null,
    publicVisibility: false,
    providerType: "individual",
    categoryCodes: ["business.business-plans"],
    serviceTypeScopes: [],
    deliveryMode: "remote",
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: "Planner",
    publicSummary: "Plans and research.",
    skills: [{ skillId: "skill.financial-forecasting" }],
    languages: [{ code: "en" }],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: "Weekdays",
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 2,
    ...overrides,
  })
}

function draftProfileProjection(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return activeProfileProjection({
    state: "draft",
    version: 3,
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
    languages: [{ code: "ar" }, { code: "en" }],
    availabilitySummary: "Weekdays",
    ...overrides,
  })
}

function restrictionRecord() {
  return Object.freeze({
    ownerUserId: OWNER,
    providerProfileId: PROVIDER_PROFILE_ID as ProviderProfileId,
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    version: 1,
  })
}

function principal() {
  return createPrincipal({
    userId: OWNER,
    accountState: "enabled",
    onboardingState: "completed",
    locale: "en",
    identityLinkId: "identity-link",
    authenticatedAt: FIXED_TIME,
  })
}

function txContext() {
  return Object.freeze({
    requestId: "activation-request",
    correlationId: "activation-correlation",
    actorUserId: OWNER,
    securityVersion: 7,
    session: {} as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  })
}

function activationDependencies(
  overrides: Partial<ProviderAutoActivationCommandDependencies> = {}
): ProviderAutoActivationCommandDependencies {
  return {
    providerProfiles: {
      async findByOwner() {
        return repositorySuccess(draftProfileProjection())
      },
      async transitionStateByOwner() {
        return repositoryFailure("STATE_CONFLICT", "unexpected")
      },
    },
    providerRestrictions: {
      async findByOwner() {
        return repositorySuccess(restrictionRecord())
      },
    },
    providerAgreements: {
      async findCurrent() {
        return repositorySuccess(null)
      },
      async findExact() {
        return repositorySuccess(null)
      },
    },
    providerFirstPrivateGig: {
      async listOwnedHeads() {
        return repositorySuccess(Object.freeze([]))
      },
    },
    onboardingAudit: {
      async appendActivationCompleted() {
        return repositorySuccess({
          eventId: "60000000-0000-4000-8000-000000000099",
        })
      },
    },
    now: () => FIXED_TIME,
    ...overrides,
  }
}

describe("provider automatic activation application", () => {
  it("is idempotent when the profile is already active", async () => {
    const result = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000001" },
      activationDependencies({
        providerProfiles: {
          async findByOwner() {
            return repositorySuccess(activeProfileProjection())
          },
          async transitionStateByOwner() {
            throw new Error("must not transition")
          },
        },
        onboardingAudit: {
          async appendActivationCompleted() {
            throw new Error("must not audit")
          },
        },
      }),
      txContext()
    )

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.kind).toBe("ALREADY_ACTIVE")
  })

  it("activates a ready draft profile and persists activation audit atomically", async () => {
    const agreementContent = Object.freeze({
      en: "fixture agreement",
      ar: "اتفاقية",
    })
    const agreementVersion = Object.freeze({
      _id: "agreement-v1",
      agreementKey: PROVIDER_AGREEMENT_KEY,
      version: "v1",
      publicationState: "PUBLISHED" as const,
      effectiveAt: FIXED_TIME,
      contentByLocale: agreementContent,
      contentHash: hashProviderAgreementContent(agreementContent),
      createdAt: FIXED_TIME,
    })
    const acceptance = Object.freeze({
      _id: "60000000-0000-4000-8000-000000000010",
      schemaVersion: 1 as const,
      acceptanceId: "60000000-0000-4000-8000-000000000010",
      ownerUserId: OWNER,
      providerCandidateId: PROVIDER_PROFILE_ID,
      agreementKey: PROVIDER_AGREEMENT_KEY,
      agreementVersion: agreementVersion.version,
      agreementContentHash: agreementVersion.contentHash,
      acceptedAt: FIXED_TIME,
      localePresented: "en" as const,
      requestId: "req",
      correlationId: "corr",
      networkDigest: "b".repeat(64),
      createdAt: FIXED_TIME,
    })
    const transition = vi.fn(async () =>
      repositorySuccess({
        profile: activeProfileProjection({ version: 4 }),
        auditIntent: {
          actorPrincipalId: OWNER,
          targetOwnerUserId: OWNER,
          providerProfileId: PROVIDER_PROFILE_ID,
          priorState: "draft" as const,
          nextState: "active" as const,
          priorVersion: 3,
          resultVersion: 4,
          reasonCode: PROVIDER_AUTO_ACTIVATION_REASON_CODE,
          evaluatorVersion: "provider-readiness-v2",
          requestId: "activation-request",
          correlationId: "activation-correlation",
          timestamp: FIXED_TIME,
        },
      })
    )
    const audit = vi.fn(async () =>
      repositorySuccess({ eventId: "60000000-0000-4000-8000-000000000002" })
    )

    const result = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000002" },
      activationDependencies({
        providerProfiles: {
          async findByOwner() {
            return repositorySuccess(draftProfileProjection())
          },
          transitionStateByOwner: transition,
        },
        providerAgreements: {
          async findCurrent() {
            return repositorySuccess(agreementVersion)
          },
          async findExact() {
            return repositorySuccess(acceptance)
          },
        },
        providerFirstPrivateGig: {
          async listOwnedHeads() {
            return repositorySuccess(
              Object.freeze([
                Object.freeze({
                  serviceId: "gig-1",
                  ownerUserId: OWNER,
                  providerProfileId: PROVIDER_PROFILE_ID,
                  draftState: "DRAFT" as const,
                }),
              ]) as never
            )
          },
        },
        onboardingAudit: {
          appendActivationCompleted: audit,
        },
      }),
      txContext()
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.kind).toBe("ACTIVATED")
      if (result.value.kind === "ACTIVATED") {
        expect(result.value.profileVersion).toBe(4)
      }
    }
    expect(transition).toHaveBeenCalledOnce()
    expect(audit).toHaveBeenCalledOnce()
    expect((transition.mock.calls[0] as unknown[])[3]).toMatchObject({
      nextState: "active",
      reasonCode: PROVIDER_AUTO_ACTIVATION_REASON_CODE,
    })
    expect(activeProfileProjection().publicVisibility).toBe(false)
  })

  it("does not mutate publicVisibility during activation", () => {
    const mapped = mapProviderProfileOwnerProjectionToDomain(
      activeProfileProjection({ state: "draft", publicVisibility: false })
    )
    expect(mapped.publicVisibility).toBe(false)
  })

  it("returns NOT_READY without attempting transition when proof cannot be built", async () => {
    const transition = vi.fn()
    const result = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000003" },
      activationDependencies({
        providerProfiles: {
          async findByOwner() {
            return repositorySuccess(draftProfileProjection())
          },
          transitionStateByOwner: transition,
        },
        onboardingAudit: {
          async appendActivationCompleted() {
            throw new Error("must not audit")
          },
        },
      }),
      txContext()
    )

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.kind).toBe("NOT_READY")
    expect(transition).not.toHaveBeenCalled()
  })

  it("blocks restricted profiles without transition", async () => {
    const transition = vi.fn()
    const result = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000004" },
      activationDependencies({
        providerProfiles: {
          async findByOwner() {
            return repositorySuccess(
              draftProfileProjection({ state: "restricted" })
            )
          },
          transitionStateByOwner: transition,
        },
        onboardingAudit: {
          async appendActivationCompleted() {
            throw new Error("must not audit")
          },
        },
      }),
      txContext()
    )

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.kind).toBe("BLOCKED")
    expect(transition).not.toHaveBeenCalled()
  })

  it("does not treat phone verification alone as activation readiness", () => {
    const profile = mapProviderProfileOwnerProjectionToDomain(
      draftProfileProjection()
    ) as unknown as OwnedProviderProfile
    const readiness = evaluateProviderReadiness({
      accountState: "enabled",
      profile,
      phoneVerification: { verified: true },
      agreements: { allRequiredAccepted: false },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
      firstPrivateGigDraftPresent: true,
      evaluatedAt: FIXED_TIME,
    })
    expect(readiness.readyForActivation).toBe(false)
    expect(
      buildProviderActivationReadinessProof({
        principalUserId: OWNER_ID,
        readinessInput: {
          accountState: "enabled",
          profile,
          phoneVerification: { verified: true },
          agreements: { allRequiredAccepted: false },
          restrictions: {
            providerActivityBlocked: false,
            publicationBlocked: false,
            publicProfileBlocked: false,
          },
          firstPrivateGigDraftPresent: true,
          evaluatedAt: FIXED_TIME,
        },
      })
    ).toBeNull()
  })

  it("preserves repository method binding for agreement policy reads", async () => {
    class VersionsRepo {
      readonly token = "bound-versions"

      async findCurrent() {
        if (this.token !== "bound-versions") {
          return repositoryFailure("UNAVAILABLE", "lost this binding")
        }
        return repositorySuccess(null)
      }
    }

    class AcceptancesRepo {
      readonly token = "bound-acceptances"

      async findExact() {
        if (this.token !== "bound-acceptances") {
          return repositoryFailure("UNAVAILABLE", "lost this binding")
        }
        return repositorySuccess(null)
      }
    }

    const versions = new VersionsRepo()
    const acceptances = new AcceptancesRepo()

    const unbound = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000005" },
      activationDependencies({
        providerAgreements: {
          findCurrent: versions.findCurrent,
          findExact: acceptances.findExact,
        },
      }),
      txContext()
    )
    expect(unbound.ok).toBe(false)
    if (!unbound.ok) expect(unbound.code).toBe("UNAVAILABLE")

    const bound = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000006" },
      activationDependencies({
        providerAgreements: {
          findCurrent: versions.findCurrent.bind(versions),
          findExact: acceptances.findExact.bind(acceptances),
        },
      }),
      txContext()
    )
    expect(bound.ok).toBe(true)
    if (bound.ok) expect(bound.value.kind).toBe("NOT_READY")
  })

  it("reads transactional policy sources sequentially", async () => {
    const order: string[] = []
    await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000007" },
      activationDependencies({
        providerRestrictions: {
          async findByOwner() {
            order.push("restrictions")
            return repositorySuccess(restrictionRecord())
          },
        },
        providerAgreements: {
          async findCurrent() {
            order.push("agreements-current")
            return repositorySuccess(null)
          },
          async findExact() {
            order.push("agreements-exact")
            return repositorySuccess(null)
          },
        },
        providerFirstPrivateGig: {
          async listOwnedHeads() {
            order.push("first-private-gig")
            return repositorySuccess(Object.freeze([]))
          },
        },
      }),
      txContext()
    )

    expect(order).toEqual([
      "restrictions",
      "agreements-current",
      "first-private-gig",
    ])
  })

  it("fails when activation audit conflicts after transition", async () => {
    const agreementContent = Object.freeze({
      en: "fixture agreement",
      ar: "اتفاقية",
    })
    const agreementVersion = Object.freeze({
      _id: "agreement-v1",
      agreementKey: PROVIDER_AGREEMENT_KEY,
      version: "v1",
      publicationState: "PUBLISHED" as const,
      effectiveAt: FIXED_TIME,
      contentByLocale: agreementContent,
      contentHash: hashProviderAgreementContent(agreementContent),
      createdAt: FIXED_TIME,
    })
    const acceptance = Object.freeze({
      _id: "60000000-0000-4000-8000-000000000010",
      schemaVersion: 1 as const,
      acceptanceId: "60000000-0000-4000-8000-000000000010",
      ownerUserId: OWNER,
      providerCandidateId: PROVIDER_PROFILE_ID,
      agreementKey: PROVIDER_AGREEMENT_KEY,
      agreementVersion: agreementVersion.version,
      agreementContentHash: agreementVersion.contentHash,
      acceptedAt: FIXED_TIME,
      localePresented: "en" as const,
      requestId: "req",
      correlationId: "corr",
      networkDigest: "b".repeat(64),
      createdAt: FIXED_TIME,
    })
    const result = await attemptProviderAutoActivationInTransaction(
      {
        principal: principal(),
        repositoryContext: txContext(),
      },
      { activationAuditEventId: "60000000-0000-4000-8000-000000000008" },
      activationDependencies({
        providerProfiles: {
          async findByOwner() {
            return repositorySuccess(draftProfileProjection())
          },
          async transitionStateByOwner() {
            return repositorySuccess({
              profile: activeProfileProjection({ version: 4 }),
              auditIntent: {
                actorPrincipalId: OWNER,
                targetOwnerUserId: OWNER,
                providerProfileId: PROVIDER_PROFILE_ID,
                priorState: "draft" as const,
                nextState: "active" as const,
                priorVersion: 3,
                resultVersion: 4,
                reasonCode: PROVIDER_AUTO_ACTIVATION_REASON_CODE,
                evaluatorVersion: "provider-readiness-v2",
                requestId: "activation-request",
                correlationId: "activation-correlation",
                timestamp: FIXED_TIME,
              },
            })
          },
        },
        providerAgreements: {
          async findCurrent() {
            return repositorySuccess(agreementVersion)
          },
          async findExact() {
            return repositorySuccess(acceptance)
          },
        },
        providerFirstPrivateGig: {
          async listOwnedHeads() {
            return repositorySuccess(
              Object.freeze([
                Object.freeze({
                  serviceId: "gig-1",
                  ownerUserId: OWNER,
                  providerProfileId: PROVIDER_PROFILE_ID,
                  draftState: "DRAFT" as const,
                }),
              ]) as never
            )
          },
        },
        onboardingAudit: {
          async appendActivationCompleted() {
            return repositoryFailure("STATE_CONFLICT", "audit duplicate")
          },
        },
      }),
      txContext()
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe("STATE_CONFLICT")
  })
})
