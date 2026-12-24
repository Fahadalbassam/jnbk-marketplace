import { describe, expect, it } from "vitest"

import {
  SERVICE_GIG_TRANSITION_COMMANDS,
  transitionServiceGigLifecycle,
  type ServiceGigLifecycleState,
  type ServiceGigTransitionCommand,
  type ServiceGigTransitionFacts,
} from "@/lib/domain/services/gigs/lifecycle"

function state(
  changes: Partial<ServiceGigLifecycleState> = {}
): ServiceGigLifecycleState {
  return Object.freeze({
    version: 7,
    draftState: "DRAFT",
    readinessState: "INCOMPLETE",
    moderationState: "NOT_SUBMITTED",
    visibilityState: "UNPUBLISHED",
    adminSuppressionState: "NONE",
    providerEligibility: "ALLOWED",
    ...changes,
  })
}

function facts(
  changes: Partial<ServiceGigTransitionFacts> = {}
): ServiceGigTransitionFacts {
  return Object.freeze({
    expectedSourceVersion: 7,
    capabilityAllowed: true,
    adminActionAllowed: true,
    readinessOutcome: "READY",
    moderationRequired: true,
    moderationPolicyVersion: "moderation-test-v1",
    directActivationAllowed: false,
    hasPendingPublication: false,
    hasActivePublication: false,
    hasHistoricalPublication: false,
    beneficiaryPublicationReady: true,
    ...changes,
  })
}

function expectAccepted(
  result: ReturnType<typeof transitionServiceGigLifecycle>
): asserts result is Extract<
  ReturnType<typeof transitionServiceGigLifecycle>,
  { accepted: true }
> {
  expect(result.accepted).toBe(true)
}

describe("Service Gig lifecycle", () => {
  it("creates the exact initial orthogonal state from explicit eligible facts", () => {
    const result = transitionServiceGigLifecycle(
      null,
      "CREATE_DRAFT",
      facts({
        expectedSourceVersion: 0,
        initialProviderEligibility: "ALLOWED",
      })
    )

    expectAccepted(result)
    expect(result.state).toEqual({
      version: 1,
      draftState: "DRAFT",
      readinessState: "INCOMPLETE",
      moderationState: "NOT_SUBMITTED",
      visibilityState: "UNPUBLISHED",
      adminSuppressionState: "NONE",
      providerEligibility: "ALLOWED",
    })
  })

  it("rejects a missing, stale, or ineligible create fact with stable codes", () => {
    expect(
      transitionServiceGigLifecycle(
        null,
        "CREATE_DRAFT",
        facts({
          expectedSourceVersion: 1,
          initialProviderEligibility: "ALLOWED",
        })
      ).rejectionCode
    ).toBe("VERSION_CONFLICT")
    expect(
      transitionServiceGigLifecycle(
        null,
        "CREATE_DRAFT",
        facts({
          expectedSourceVersion: 0,
        })
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
    expect(
      transitionServiceGigLifecycle(
        null,
        "CREATE_DRAFT",
        facts({
          expectedSourceVersion: Number.NaN,
          initialProviderEligibility: "ALLOWED",
        })
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
    expect(
      transitionServiceGigLifecycle(
        null,
        "CREATE_DRAFT",
        facts({
          expectedSourceVersion: 0,
          initialProviderEligibility: "DENIED",
        })
      ).rejectionCode
    ).toBe("SELLER_READINESS_REQUIRED")
  })

  it("updates editable content while invalidating readiness and preserving the active publication", () => {
    const result = transitionServiceGigLifecycle(
      state({
        draftState: "REJECTED",
        readinessState: "READY",
        moderationState: "REJECTED",
        visibilityState: "ACTIVE",
      }),
      "UPDATE_DRAFT",
      facts({
        hasActivePublication: true,
        activePublicationDisposition: "ACTIVE",
      })
    )

    expectAccepted(result)
    expect(result.state).toMatchObject({
      version: 8,
      draftState: "DRAFT",
      readinessState: "STALE",
      moderationState: "NOT_SUBMITTED",
      visibilityState: "ACTIVE",
    })
  })

  it("models readiness as a write and never marks a denied provider ready", () => {
    const complete = transitionServiceGigLifecycle(
      state(),
      "VALIDATE_READINESS",
      facts({ readinessOutcome: "READY" })
    )
    expectAccepted(complete)
    expect(complete.state).toMatchObject({
      version: 8,
      readinessState: "READY",
    })

    const incomplete = transitionServiceGigLifecycle(
      state({ providerEligibility: "DENIED" }),
      "VALIDATE_READINESS",
      facts({ readinessOutcome: "INCOMPLETE", capabilityAllowed: false })
    )
    expectAccepted(incomplete)
    expect(incomplete.state.readinessState).toBe("INCOMPLETE")

    expect(
      transitionServiceGigLifecycle(
        state({ providerEligibility: "DENIED" }),
        "VALIDATE_READINESS",
        facts({ readinessOutcome: "READY", capabilityAllowed: false })
      ).rejectionCode
    ).toBe("SELLER_READINESS_REQUIRED")
  })

  it("keeps an old active publication visible while a replacement is pending", () => {
    const result = transitionServiceGigLifecycle(
      state({
        readinessState: "READY",
        visibilityState: "ACTIVE",
        moderationState: "APPROVED",
      }),
      "SUBMIT_PUBLICATION",
      facts({
        hasActivePublication: true,
        activePublicationDisposition: "ACTIVE",
        moderationRequired: true,
      })
    )

    expectAccepted(result)
    expect(result.state).toMatchObject({
      draftState: "SUBMITTED",
      moderationState: "PENDING",
      visibilityState: "ACTIVE",
    })
    expect(result.publication).toEqual({
      candidateDisposition: "PENDING_MODERATION",
      priorActiveDisposition: null,
      activePublicationEffect: "PRESERVED",
      pendingPublicationEffect: "CREATED",
    })
  })

  it("allows only policy-selected direct activation and freezes the publication action", () => {
    const result = transitionServiceGigLifecycle(
      state({ readinessState: "READY" }),
      "SUBMIT_PUBLICATION",
      facts({
        moderationRequired: false,
        directActivationAllowed: true,
      })
    )

    expectAccepted(result)
    expect(result.state).toMatchObject({
      draftState: "SUBMITTED",
      moderationState: "NOT_REQUIRED",
      visibilityState: "ACTIVE",
    })
    expect(result.publication.candidateDisposition).toBe("ACTIVE")
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.state)).toBe(true)
    expect(Object.isFrozen(result.facts)).toBe(true)
    expect(Object.isFrozen(result.publication)).toBe(true)

    expect(
      transitionServiceGigLifecycle(
        state({ readinessState: "READY" }),
        "SUBMIT_PUBLICATION",
        facts({
          moderationRequired: false,
          directActivationAllowed: false,
        })
      ).rejectionCode
    ).toBe("AUTHORIZATION_DENIED")
    const missingModerationVersion = {
      ...facts({ moderationRequired: false, directActivationAllowed: true }),
    }
    Reflect.deleteProperty(missingModerationVersion, "moderationPolicyVersion")
    expect(
      transitionServiceGigLifecycle(
        state({ readinessState: "READY" }),
        "SUBMIT_PUBLICATION",
        missingModerationVersion
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
  })

  it("withdraws and rejects pending candidates without ever activating them", () => {
    const pending = state({
      draftState: "SUBMITTED",
      readinessState: "READY",
      moderationState: "PENDING",
      visibilityState: "ACTIVE",
    })
    const pendingFacts = facts({
      hasPendingPublication: true,
      pendingPublicationDisposition: "PENDING_MODERATION",
      hasActivePublication: true,
      activePublicationDisposition: "ACTIVE",
    })

    const withdrawn = transitionServiceGigLifecycle(
      pending,
      "WITHDRAW_SUBMISSION",
      pendingFacts
    )
    expectAccepted(withdrawn)
    expect(withdrawn.state).toMatchObject({
      draftState: "DRAFT",
      readinessState: "STALE",
      moderationState: "NOT_SUBMITTED",
      visibilityState: "ACTIVE",
    })
    expect(withdrawn.publication.candidateDisposition).toBe("WITHDRAWN")
    expect(withdrawn.publication.activePublicationEffect).toBe("PRESERVED")

    const rejected = transitionServiceGigLifecycle(
      pending,
      "REJECT_MODERATION",
      pendingFacts
    )
    expectAccepted(rejected)
    expect(rejected.state).toMatchObject({
      draftState: "REJECTED",
      readinessState: "STALE",
      moderationState: "REJECTED",
      visibilityState: "ACTIVE",
    })
    expect(rejected.publication.candidateDisposition).toBe("REJECTED")

    for (const disposition of ["WITHDRAWN", "REJECTED"] as const) {
      expect(
        transitionServiceGigLifecycle(
          pending,
          "APPROVE_MODERATION",
          facts({
            hasPendingPublication: true,
            pendingPublicationDisposition: disposition,
            hasActivePublication: true,
            activePublicationDisposition: "ACTIVE",
          })
        ).rejectionCode
      ).toBe("RESOURCE_STATE_INVALID")
    }
  })

  it("approves a pending revision atomically and supersedes the old active revision", () => {
    const result = transitionServiceGigLifecycle(
      state({
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "PENDING",
        visibilityState: "PAUSED",
      }),
      "APPROVE_MODERATION",
      facts({
        hasPendingPublication: true,
        pendingPublicationDisposition: "PENDING_MODERATION",
        hasActivePublication: true,
        activePublicationDisposition: "ACTIVE",
      })
    )

    expectAccepted(result)
    expect(result.state).toMatchObject({
      draftState: "SUBMITTED",
      moderationState: "APPROVED",
      visibilityState: "PAUSED",
    })
    expect(result.publication).toEqual({
      candidateDisposition: "ACTIVE",
      priorActiveDisposition: "SUPERSEDED",
      activePublicationEffect: "REPLACED",
      pendingPublicationEffect: "CLEARED",
    })
  })

  it("permits safety-reducing pause, archive, and withdrawal despite capability loss", () => {
    const noCapability = facts({
      capabilityAllowed: false,
      hasActivePublication: true,
      activePublicationDisposition: "ACTIVE",
    })
    expect(
      transitionServiceGigLifecycle(
        state({ providerEligibility: "DENIED", visibilityState: "ACTIVE" }),
        "PAUSE_PUBLICATION",
        noCapability
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state({ providerEligibility: "DENIED", visibilityState: "ACTIVE" }),
        "ARCHIVE_GIG",
        facts({ capabilityAllowed: false })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state({
          providerEligibility: "DENIED",
          draftState: "SUBMITTED",
          moderationState: "PENDING",
        }),
        "WITHDRAW_SUBMISSION",
        facts({
          capabilityAllowed: false,
          hasPendingPublication: true,
          pendingPublicationDisposition: "PENDING_MODERATION",
        })
      ).accepted
    ).toBe(true)
  })

  it("requires current eligible capability to submit or resume", () => {
    expect(
      transitionServiceGigLifecycle(
        state({ readinessState: "READY", providerEligibility: "UNKNOWN" }),
        "SUBMIT_PUBLICATION",
        facts({ capabilityAllowed: true })
      ).rejectionCode
    ).toBe("SELLER_READINESS_REQUIRED")
    expect(
      transitionServiceGigLifecycle(
        state({ visibilityState: "PAUSED", providerEligibility: "ALLOWED" }),
        "RESUME_PUBLICATION",
        facts({
          capabilityAllowed: false,
          hasActivePublication: true,
          activePublicationDisposition: "ACTIVE",
        })
      ).rejectionCode
    ).toBe("SELLER_READINESS_REQUIRED")
  })

  it("requires beneficiary publication readiness for visibility-increasing commands", () => {
    const readyDraft = state({ readinessState: "READY" })
    const submitFacts = facts({
      moderationRequired: false,
      directActivationAllowed: true,
    })
    expect(
      transitionServiceGigLifecycle(
        readyDraft,
        "SUBMIT_PUBLICATION",
        facts({ ...submitFacts, beneficiaryPublicationReady: undefined })
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
    expect(
      transitionServiceGigLifecycle(
        readyDraft,
        "SUBMIT_PUBLICATION",
        facts({ ...submitFacts, beneficiaryPublicationReady: false })
      ).rejectionCode
    ).toBe("SETTLEMENT_BENEFICIARY_REQUIRED")

    const paused = state({
      draftState: "SUBMITTED",
      readinessState: "READY",
      moderationState: "APPROVED",
      visibilityState: "PAUSED",
    })
    const resumeFacts = facts({
      hasActivePublication: true,
      activePublicationDisposition: "ACTIVE",
    })
    expect(
      transitionServiceGigLifecycle(
        paused,
        "RESUME_PUBLICATION",
        facts({ ...resumeFacts, beneficiaryPublicationReady: undefined })
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
    expect(
      transitionServiceGigLifecycle(
        paused,
        "RESUME_PUBLICATION",
        facts({ ...resumeFacts, beneficiaryPublicationReady: false })
      ).rejectionCode
    ).toBe("SETTLEMENT_BENEFICIARY_REQUIRED")

    const pending = state({
      draftState: "SUBMITTED",
      readinessState: "READY",
      moderationState: "PENDING",
    })
    for (const command of [
      "APPROVE_MODERATION",
      "ACTIVATE_REPLACEMENT_REVISION",
    ] as const) {
      const pendingFacts = {
        hasPendingPublication: true,
        pendingPublicationDisposition: "PENDING_MODERATION" as const,
      }
      expect(
        transitionServiceGigLifecycle(
          pending,
          command,
          facts({
            ...pendingFacts,
            beneficiaryPublicationReady: undefined,
          })
        ).rejectionCode
      ).toBe("TRANSITION_FACT_REQUIRED")
      expect(
        transitionServiceGigLifecycle(
          pending,
          command,
          facts({ ...pendingFacts, beneficiaryPublicationReady: false })
        ).rejectionCode
      ).toBe("SETTLEMENT_BENEFICIARY_REQUIRED")
    }

    const active = state({
      draftState: "SUBMITTED",
      readinessState: "READY",
      moderationState: "APPROVED",
      visibilityState: "ACTIVE",
    })
    const rollbackFacts = {
      hasActivePublication: true,
      activePublicationDisposition: "ACTIVE" as const,
      rollbackTargetDisposition: "SUPERSEDED" as const,
      rollbackTargetPreviouslyActivated: true,
    }
    expect(
      transitionServiceGigLifecycle(
        active,
        "ROLLBACK_ACTIVE_PUBLICATION",
        facts({ ...rollbackFacts, beneficiaryPublicationReady: undefined })
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
    expect(
      transitionServiceGigLifecycle(
        active,
        "ROLLBACK_ACTIVE_PUBLICATION",
        facts({
          ...rollbackFacts,
          beneficiaryPublicationReady: false,
        })
      ).rejectionCode
    ).toBe("SETTLEMENT_BENEFICIARY_REQUIRED")
  })

  it("preserves pre-existing blocker priority ahead of the beneficiary gate", () => {
    expect(
      transitionServiceGigLifecycle(
        state({
          draftState: "SUBMITTED",
          readinessState: "READY",
          moderationState: "PENDING",
          visibilityState: "UNPUBLISHED",
        }),
        "APPROVE_MODERATION",
        facts({
          hasPendingPublication: true,
          pendingPublicationDisposition: "PENDING_MODERATION",
          hasActivePublication: true,
          activePublicationDisposition: "ACTIVE",
          beneficiaryPublicationReady: false,
        })
      ).rejectionCode
    ).toBe("RESOURCE_STATE_INVALID")

    expect(
      transitionServiceGigLifecycle(
        state({
          draftState: "SUBMITTED",
          readinessState: "READY",
          moderationState: "APPROVED",
          visibilityState: "ACTIVE",
        }),
        "ROLLBACK_ACTIVE_PUBLICATION",
        facts({
          hasActivePublication: true,
          activePublicationDisposition: "ACTIVE",
          beneficiaryPublicationReady: false,
        })
      ).rejectionCode
    ).toBe("TRANSITION_FACT_REQUIRED")
  })

  it("does not require beneficiary publication readiness for draft or safety-reducing commands", () => {
    expect(
      transitionServiceGigLifecycle(
        null,
        "CREATE_DRAFT",
        facts({
          expectedSourceVersion: 0,
          initialProviderEligibility: "ALLOWED",
        })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state(),
        "UPDATE_DRAFT",
        facts({ beneficiaryPublicationReady: false })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state(),
        "VALIDATE_READINESS",
        facts({ readinessOutcome: "INCOMPLETE", beneficiaryPublicationReady: false })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state({ providerEligibility: "DENIED", visibilityState: "ACTIVE" }),
        "PAUSE_PUBLICATION",
        facts({
          capabilityAllowed: false,
          hasActivePublication: true,
          activePublicationDisposition: "ACTIVE",
          beneficiaryPublicationReady: false,
        })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state({ visibilityState: "ACTIVE" }),
        "ARCHIVE_GIG",
        facts({ beneficiaryPublicationReady: false })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state({
          draftState: "SUBMITTED",
          moderationState: "PENDING",
        }),
        "WITHDRAW_SUBMISSION",
        facts({
          hasPendingPublication: true,
          pendingPublicationDisposition: "PENDING_MODERATION",
          beneficiaryPublicationReady: false,
        })
      ).accepted
    ).toBe(true)
    expect(
      transitionServiceGigLifecycle(
        state({
          draftState: "SUBMITTED",
          visibilityState: "ACTIVE",
        }),
        "START_REPLACEMENT_REVISION",
        facts({
          hasHistoricalPublication: true,
          beneficiaryPublicationReady: false,
        })
      ).accepted
    ).toBe(true)
  })

  it("keeps provider eligibility independent when admins disable and restore", () => {
    const disabled = transitionServiceGigLifecycle(
      state({ providerEligibility: "DENIED" }),
      "ADMIN_DISABLE",
      facts()
    )
    expectAccepted(disabled)
    expect(disabled.state).toMatchObject({
      adminSuppressionState: "DISABLED",
      providerEligibility: "DENIED",
    })

    const restored = transitionServiceGigLifecycle(
      disabled.state,
      "ADMIN_RESTORE",
      facts({ expectedSourceVersion: disabled.state.version })
    )
    expectAccepted(restored)
    expect(restored.state).toMatchObject({
      adminSuppressionState: "NONE",
      providerEligibility: "DENIED",
    })
    expect(
      transitionServiceGigLifecycle(
        state(),
        "ADMIN_DISABLE",
        facts({ adminActionAllowed: false })
      ).rejectionCode
    ).toBe("AUTHORIZATION_DENIED")
  })

  it("starts replacements, migrates releases, and makes owner archive terminal", () => {
    const replacement = transitionServiceGigLifecycle(
      state({
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "APPROVED",
        visibilityState: "ACTIVE",
      }),
      "START_REPLACEMENT_REVISION",
      facts({ hasActivePublication: true, hasHistoricalPublication: true })
    )
    expectAccepted(replacement)
    expect(replacement.state).toMatchObject({
      draftState: "DRAFT",
      readinessState: "STALE",
      moderationState: "NOT_SUBMITTED",
      visibilityState: "ACTIVE",
    })
    expect(
      transitionServiceGigLifecycle(
        replacement.state,
        "START_REPLACEMENT_REVISION",
        facts({
          expectedSourceVersion: replacement.state.version,
          hasActivePublication: true,
          hasHistoricalPublication: true,
        })
      ).rejectionCode
    ).toBe("RESOURCE_STATE_INVALID")

    const migrated = transitionServiceGigLifecycle(
      state({ draftState: "REJECTED", readinessState: "READY" }),
      "MIGRATE_DRAFT_RELEASES",
      facts()
    )
    expectAccepted(migrated)
    expect(migrated.state).toMatchObject({
      draftState: "REJECTED",
      readinessState: "STALE",
    })

    const archived = transitionServiceGigLifecycle(
      state({ visibilityState: "ACTIVE" }),
      "ARCHIVE_GIG",
      facts()
    )
    expectAccepted(archived)
    expect(archived.state).toMatchObject({
      draftState: "ARCHIVED",
      visibilityState: "ARCHIVED",
    })
    expect(
      transitionServiceGigLifecycle(
        archived.state,
        "START_REPLACEMENT_REVISION",
        facts({
          expectedSourceVersion: archived.state.version,
          hasHistoricalPublication: true,
        })
      ).rejectionCode
    ).toBe("RESOURCE_STATE_INVALID")
  })

  it("allows rollback only to a previously activated SUPERSEDED publication", () => {
    const active = state({
      draftState: "SUBMITTED",
      readinessState: "READY",
      moderationState: "APPROVED",
      visibilityState: "ACTIVE",
    })
    const validFacts = facts({
      hasActivePublication: true,
      activePublicationDisposition: "ACTIVE",
      rollbackTargetDisposition: "SUPERSEDED",
      rollbackTargetPreviouslyActivated: true,
    })
    const result = transitionServiceGigLifecycle(
      active,
      "ROLLBACK_ACTIVE_PUBLICATION",
      validFacts
    )
    expectAccepted(result)
    expect(result.state).toMatchObject({
      version: 8,
      visibilityState: "ACTIVE",
    })
    expect(result.publication).toEqual({
      candidateDisposition: "ACTIVE",
      priorActiveDisposition: "SUPERSEDED",
      activePublicationEffect: "REPLACED",
      pendingPublicationEffect: "UNCHANGED",
    })

    for (const target of [
      "PENDING_MODERATION",
      "REJECTED",
      "WITHDRAWN",
    ] as const) {
      expect(
        transitionServiceGigLifecycle(
          active,
          "ROLLBACK_ACTIVE_PUBLICATION",
          facts({
            hasActivePublication: true,
            activePublicationDisposition: "ACTIVE",
            rollbackTargetDisposition: target,
            rollbackTargetPreviouslyActivated: true,
          })
        ).rejectionCode
      ).toBe("ROLLBACK_TARGET_INELIGIBLE")
    }
  })

  it("covers every command across representative states with an explicit matrix", () => {
    const representativeStates = {
      draft: state(),
      readyDraft: state({ readinessState: "READY" }),
      pending: state({
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "PENDING",
      }),
      rejected: state({
        draftState: "REJECTED",
        readinessState: "STALE",
        moderationState: "REJECTED",
      }),
      active: state({
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "APPROVED",
        visibilityState: "ACTIVE",
      }),
      paused: state({
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "APPROVED",
        visibilityState: "PAUSED",
      }),
      archived: state({
        draftState: "ARCHIVED",
        readinessState: "STALE",
        moderationState: "APPROVED",
        visibilityState: "ARCHIVED",
      }),
    } as const

    const allowed: Record<
      ServiceGigTransitionCommand,
      readonly (keyof typeof representativeStates)[]
    > = {
      CREATE_DRAFT: [],
      UPDATE_DRAFT: ["draft", "readyDraft", "rejected"],
      VALIDATE_READINESS: ["draft", "readyDraft", "rejected"],
      SUBMIT_PUBLICATION: ["readyDraft"],
      WITHDRAW_SUBMISSION: ["pending"],
      APPROVE_MODERATION: ["pending"],
      ACTIVATE_REPLACEMENT_REVISION: ["pending"],
      REJECT_MODERATION: ["pending"],
      PAUSE_PUBLICATION: ["active"],
      RESUME_PUBLICATION: ["paused"],
      ARCHIVE_GIG: ["draft", "readyDraft", "rejected", "active", "paused"],
      START_REPLACEMENT_REVISION: ["rejected", "active", "paused"],
      MIGRATE_DRAFT_RELEASES: ["draft", "readyDraft", "rejected"],
      ADMIN_DISABLE: [
        "draft",
        "readyDraft",
        "pending",
        "rejected",
        "active",
        "paused",
        "archived",
      ],
      ADMIN_RESTORE: [],
      ROLLBACK_ACTIVE_PUBLICATION: ["active", "paused"],
    }

    for (const command of SERVICE_GIG_TRANSITION_COMMANDS) {
      for (const [name, source] of Object.entries(
        representativeStates
      ) as Array<
        [keyof typeof representativeStates, ServiceGigLifecycleState]
      >) {
        const result = transitionServiceGigLifecycle(
          source,
          command,
          facts({
            hasPendingPublication: name === "pending",
            pendingPublicationDisposition:
              name === "pending" ? "PENDING_MODERATION" : undefined,
            hasActivePublication: name === "active" || name === "paused",
            activePublicationDisposition:
              name === "active" || name === "paused" ? "ACTIVE" : undefined,
            hasHistoricalPublication:
              name === "rejected" || name === "active" || name === "paused",
            rollbackTargetDisposition:
              name === "active" || name === "paused" ? "SUPERSEDED" : undefined,
            rollbackTargetPreviouslyActivated:
              name === "active" || name === "paused" ? true : undefined,
          })
        )

        expect(result.accepted, `${command} from ${name}`).toBe(
          allowed[command].includes(name)
        )
      }
    }
  })
})
