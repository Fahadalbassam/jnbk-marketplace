/**
 * Pure Service Gig lifecycle rules.
 *
 * This module deliberately models only aggregate state and the facts that a
 * caller has already resolved. It does not perform authorization, persistence,
 * clock, environment, release, upload, or provider lookups.
 */

export const SERVICE_GIG_DRAFT_STATES = [
  "DRAFT",
  "SUBMITTED",
  "REJECTED",
  "ARCHIVED",
] as const

export type ServiceGigDraftState = (typeof SERVICE_GIG_DRAFT_STATES)[number]

export const SERVICE_GIG_READINESS_STATES = [
  "INCOMPLETE",
  "READY",
  "STALE",
] as const

export type ServiceGigReadinessState =
  (typeof SERVICE_GIG_READINESS_STATES)[number]

export const SERVICE_GIG_MODERATION_STATES = [
  "NOT_SUBMITTED",
  "NOT_REQUIRED",
  "PENDING",
  "APPROVED",
  "REJECTED",
] as const

export type ServiceGigModerationState =
  (typeof SERVICE_GIG_MODERATION_STATES)[number]

export const SERVICE_GIG_VISIBILITY_STATES = [
  "UNPUBLISHED",
  "ACTIVE",
  "PAUSED",
  "ARCHIVED",
] as const

export type ServiceGigVisibilityState =
  (typeof SERVICE_GIG_VISIBILITY_STATES)[number]

export const SERVICE_GIG_ADMIN_SUPPRESSION_STATES = [
  "NONE",
  "DISABLED",
] as const

export type ServiceGigAdminSuppressionState =
  (typeof SERVICE_GIG_ADMIN_SUPPRESSION_STATES)[number]

export const SERVICE_GIG_PROVIDER_ELIGIBILITY_STATES = [
  "ALLOWED",
  "DENIED",
  "UNKNOWN",
] as const

export type ServiceGigProviderEligibility =
  (typeof SERVICE_GIG_PROVIDER_ELIGIBILITY_STATES)[number]

export const SERVICE_GIG_PUBLICATION_DISPOSITIONS = [
  "PENDING_MODERATION",
  "ACTIVE",
  "REJECTED",
  "WITHDRAWN",
  "SUPERSEDED",
] as const

export type ServiceGigPublicationDisposition =
  (typeof SERVICE_GIG_PUBLICATION_DISPOSITIONS)[number]

/** The full mutable head state. Provider eligibility is live authority, not client data. */
export type ServiceGigLifecycleState = Readonly<{
  version: number
  draftState: ServiceGigDraftState
  readinessState: ServiceGigReadinessState
  moderationState: ServiceGigModerationState
  visibilityState: ServiceGigVisibilityState
  adminSuppressionState: ServiceGigAdminSuppressionState
  providerEligibility: ServiceGigProviderEligibility
}>

export const SERVICE_GIG_TRANSITION_COMMANDS = [
  "CREATE_DRAFT",
  "UPDATE_DRAFT",
  "VALIDATE_READINESS",
  "SUBMIT_PUBLICATION",
  "WITHDRAW_SUBMISSION",
  "APPROVE_MODERATION",
  "ACTIVATE_REPLACEMENT_REVISION",
  "REJECT_MODERATION",
  "PAUSE_PUBLICATION",
  "RESUME_PUBLICATION",
  "ARCHIVE_GIG",
  "START_REPLACEMENT_REVISION",
  "MIGRATE_DRAFT_RELEASES",
  "ADMIN_DISABLE",
  "ADMIN_RESTORE",
  "ROLLBACK_ACTIVE_PUBLICATION",
] as const

export type ServiceGigTransitionCommand =
  (typeof SERVICE_GIG_TRANSITION_COMMANDS)[number]

export const SERVICE_GIG_TRANSITION_REJECTION_CODES = [
  "VERSION_CONFLICT",
  "RESOURCE_STATE_INVALID",
  "SELLER_READINESS_REQUIRED",
  "SETTLEMENT_BENEFICIARY_REQUIRED",
  "AUTHORIZATION_DENIED",
  "TRANSITION_FACT_REQUIRED",
  "ROLLBACK_TARGET_INELIGIBLE",
] as const

export type ServiceGigTransitionRejectionCode =
  (typeof SERVICE_GIG_TRANSITION_REJECTION_CODES)[number]

export type ServiceGigReadinessOutcome = "READY" | "INCOMPLETE"

/**
 * Facts are deliberately explicit because this pure module cannot perform the
 * live checks itself. Absent facts are rejected instead of guessed.
 */
export type ServiceGigTransitionFacts = Readonly<{
  expectedSourceVersion: number
  capabilityAllowed?: boolean
  initialProviderEligibility?: ServiceGigProviderEligibility
  readinessOutcome?: ServiceGigReadinessOutcome
  moderationRequired?: boolean
  moderationPolicyVersion?: string
  directActivationAllowed?: boolean
  adminActionAllowed?: boolean
  hasPendingPublication?: boolean
  pendingPublicationDisposition?: ServiceGigPublicationDisposition
  hasActivePublication?: boolean
  activePublicationDisposition?: ServiceGigPublicationDisposition
  hasHistoricalPublication?: boolean
  rollbackTargetDisposition?: ServiceGigPublicationDisposition
  rollbackTargetPreviouslyActivated?: boolean
  beneficiaryPublicationReady?: boolean
}>

export type ServiceGigPublicationTransition = Readonly<{
  candidateDisposition: ServiceGigPublicationDisposition | null
  priorActiveDisposition: ServiceGigPublicationDisposition | null
  activePublicationEffect: "UNCHANGED" | "PRESERVED" | "ACTIVATED" | "REPLACED"
  pendingPublicationEffect: "UNCHANGED" | "CREATED" | "CLEARED"
}>

export type ServiceGigTransitionResult =
  | Readonly<{
      accepted: true
      command: ServiceGigTransitionCommand
      rejectionCode: null
      sourceVersion: number | null
      expectedSourceVersion: number
      state: ServiceGigLifecycleState
      facts: ServiceGigTransitionFacts
      publication: ServiceGigPublicationTransition
    }>
  | Readonly<{
      accepted: false
      command: ServiceGigTransitionCommand
      rejectionCode: ServiceGigTransitionRejectionCode
      sourceVersion: number | null
      expectedSourceVersion: number
      state: ServiceGigLifecycleState | null
      facts: ServiceGigTransitionFacts
      publication: ServiceGigPublicationTransition
    }>

const UNCHANGED_PUBLICATION: ServiceGigPublicationTransition = Object.freeze({
  candidateDisposition: null,
  priorActiveDisposition: null,
  activePublicationEffect: "UNCHANGED",
  pendingPublicationEffect: "UNCHANGED",
})

function freezeState(
  state: ServiceGigLifecycleState
): ServiceGigLifecycleState {
  return Object.freeze({ ...state })
}

function freezeFacts(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionFacts {
  return Object.freeze({ ...facts })
}

function freezePublicationTransition(
  transition: ServiceGigPublicationTransition
): ServiceGigPublicationTransition {
  return Object.freeze({ ...transition })
}

function createPublicationTransition(
  candidateDisposition: ServiceGigPublicationDisposition | null,
  priorActiveDisposition: ServiceGigPublicationDisposition | null,
  activePublicationEffect: ServiceGigPublicationTransition["activePublicationEffect"],
  pendingPublicationEffect: ServiceGigPublicationTransition["pendingPublicationEffect"]
): ServiceGigPublicationTransition {
  return freezePublicationTransition({
    candidateDisposition,
    priorActiveDisposition,
    activePublicationEffect,
    pendingPublicationEffect,
  })
}

function accepted(
  source: ServiceGigLifecycleState | null,
  command: ServiceGigTransitionCommand,
  facts: ServiceGigTransitionFacts,
  state: ServiceGigLifecycleState,
  publication: ServiceGigPublicationTransition = UNCHANGED_PUBLICATION
): ServiceGigTransitionResult {
  return Object.freeze({
    accepted: true,
    command,
    rejectionCode: null,
    sourceVersion: source?.version ?? null,
    expectedSourceVersion: facts.expectedSourceVersion,
    state: freezeState(state),
    facts: freezeFacts(facts),
    publication: freezePublicationTransition(publication),
  })
}

function rejected(
  source: ServiceGigLifecycleState | null,
  command: ServiceGigTransitionCommand,
  facts: ServiceGigTransitionFacts,
  rejectionCode: ServiceGigTransitionRejectionCode
): ServiceGigTransitionResult {
  return Object.freeze({
    accepted: false,
    command,
    rejectionCode,
    sourceVersion: source?.version ?? null,
    expectedSourceVersion: facts.expectedSourceVersion,
    state: source === null ? null : freezeState(source),
    facts: freezeFacts(facts),
    publication: freezePublicationTransition(UNCHANGED_PUBLICATION),
  })
}

function nextState(
  source: ServiceGigLifecycleState,
  changes: Partial<Omit<ServiceGigLifecycleState, "version">>
): ServiceGigLifecycleState {
  return freezeState({
    ...source,
    ...changes,
    version: source.version + 1,
  })
}

function expectedVersionRejection(
  source: ServiceGigLifecycleState | null,
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  if (!Number.isSafeInteger(facts.expectedSourceVersion)) {
    return "TRANSITION_FACT_REQUIRED"
  }

  const matches =
    source === null
      ? facts.expectedSourceVersion === 0
      : facts.expectedSourceVersion === source.version

  return matches ? null : "VERSION_CONFLICT"
}

function requiredBoolean(
  facts: ServiceGigTransitionFacts,
  key:
    | "capabilityAllowed"
    | "moderationRequired"
    | "directActivationAllowed"
    | "adminActionAllowed"
    | "hasPendingPublication"
    | "hasActivePublication"
    | "hasHistoricalPublication"
    | "rollbackTargetPreviouslyActivated"
): boolean | undefined {
  const value = facts[key]
  return typeof value === "boolean" ? value : undefined
}

function hasAllowedAdminAction(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const allowed = requiredBoolean(facts, "adminActionAllowed")
  if (allowed === undefined) return "TRANSITION_FACT_REQUIRED"
  return allowed ? null : "AUTHORIZATION_DENIED"
}

function hasValidModerationPolicyFact(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  if (
    requiredBoolean(facts, "moderationRequired") === undefined ||
    typeof facts.moderationPolicyVersion !== "string" ||
    !/^[a-z0-9](?:[a-z0-9._-]{0,127})$/u.test(facts.moderationPolicyVersion)
  ) {
    return "TRANSITION_FACT_REQUIRED"
  }
  if (
    facts.moderationRequired === false &&
    requiredBoolean(facts, "directActivationAllowed") !== true
  ) {
    return "AUTHORIZATION_DENIED"
  }
  return null
}

function hasAllowedCapability(
  source: ServiceGigLifecycleState,
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  if (requiredBoolean(facts, "capabilityAllowed") === undefined) {
    return "TRANSITION_FACT_REQUIRED"
  }

  if (source.providerEligibility !== "ALLOWED" || !facts.capabilityAllowed) {
    return "SELLER_READINESS_REQUIRED"
  }

  return null
}

function hasBeneficiaryPublicationReady(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const ready = facts.beneficiaryPublicationReady
  if (ready === undefined) return "TRANSITION_FACT_REQUIRED"
  return ready ? null : "SETTLEMENT_BENEFICIARY_REQUIRED"
}

function hasNoPendingPublication(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const hasPendingPublication = requiredBoolean(facts, "hasPendingPublication")
  if (hasPendingPublication === undefined) {
    return "TRANSITION_FACT_REQUIRED"
  }

  return hasPendingPublication ? "RESOURCE_STATE_INVALID" : null
}

function hasActivePublication(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const active = requiredBoolean(facts, "hasActivePublication")
  if (
    active === undefined ||
    facts.activePublicationDisposition === undefined
  ) {
    return "TRANSITION_FACT_REQUIRED"
  }

  if (!active || facts.activePublicationDisposition !== "ACTIVE") {
    return "RESOURCE_STATE_INVALID"
  }

  return null
}

function activePublicationIsConsistentWhenPresent(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const active = requiredBoolean(facts, "hasActivePublication")
  if (active === undefined) {
    return "TRANSITION_FACT_REQUIRED"
  }

  if (active && facts.activePublicationDisposition !== "ACTIVE") {
    return facts.activePublicationDisposition === undefined
      ? "TRANSITION_FACT_REQUIRED"
      : "RESOURCE_STATE_INVALID"
  }

  return null
}

function pendingPublicationIsModeratable(
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const pending = requiredBoolean(facts, "hasPendingPublication")
  if (
    pending === undefined ||
    facts.pendingPublicationDisposition === undefined
  ) {
    return "TRANSITION_FACT_REQUIRED"
  }

  if (
    !pending ||
    facts.pendingPublicationDisposition !== "PENDING_MODERATION"
  ) {
    return "RESOURCE_STATE_INVALID"
  }

  return activePublicationIsConsistentWhenPresent(facts)
}

function publicationVisibilityIsValidForSubmit(
  source: ServiceGigLifecycleState,
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionRejectionCode | null {
  const active = requiredBoolean(facts, "hasActivePublication")
  if (active === undefined) {
    return "TRANSITION_FACT_REQUIRED"
  }

  if (active) {
    if (
      source.visibilityState !== "ACTIVE" &&
      source.visibilityState !== "PAUSED"
    ) {
      return "RESOURCE_STATE_INVALID"
    }

    return activePublicationIsConsistentWhenPresent(facts)
  }

  return source.visibilityState === "UNPUBLISHED"
    ? null
    : "RESOURCE_STATE_INVALID"
}

function acceptsEditableDraft(source: ServiceGigLifecycleState): boolean {
  return source.draftState === "DRAFT" || source.draftState === "REJECTED"
}

/**
 * Applies one named, pure lifecycle transition. The caller supplies the
 * authoritative capability, pointer, moderation, and rollback facts; no fact
 * is inferred from a client field or a global dependency.
 */
export function transitionServiceGigLifecycle(
  source: ServiceGigLifecycleState | null,
  command: ServiceGigTransitionCommand,
  facts: ServiceGigTransitionFacts
): ServiceGigTransitionResult {
  const expectedVersionRejectionCode = expectedVersionRejection(source, facts)
  if (expectedVersionRejectionCode) {
    return rejected(source, command, facts, expectedVersionRejectionCode)
  }

  if (command === "CREATE_DRAFT") {
    if (source !== null) {
      return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
    }

    if (facts.initialProviderEligibility === undefined) {
      return rejected(source, command, facts, "TRANSITION_FACT_REQUIRED")
    }

    if (requiredBoolean(facts, "capabilityAllowed") === undefined) {
      return rejected(source, command, facts, "TRANSITION_FACT_REQUIRED")
    }

    if (
      facts.initialProviderEligibility !== "ALLOWED" ||
      !facts.capabilityAllowed
    ) {
      return rejected(source, command, facts, "SELLER_READINESS_REQUIRED")
    }

    return accepted(
      source,
      command,
      facts,
      Object.freeze({
        version: 1,
        draftState: "DRAFT",
        readinessState: "INCOMPLETE",
        moderationState: "NOT_SUBMITTED",
        visibilityState: "UNPUBLISHED",
        adminSuppressionState: "NONE",
        providerEligibility: facts.initialProviderEligibility,
      })
    )
  }

  if (source === null) {
    return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
  }

  switch (command) {
    case "UPDATE_DRAFT": {
      if (!acceptsEditableDraft(source)) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const pendingRejection = hasNoPendingPublication(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          draftState: "DRAFT",
          readinessState:
            source.readinessState === "READY" ? "STALE" : "INCOMPLETE",
          moderationState: "NOT_SUBMITTED",
        })
      )
    }

    case "VALIDATE_READINESS": {
      if (!acceptsEditableDraft(source)) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const pendingRejection = hasNoPendingPublication(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }
      if (
        facts.readinessOutcome !== "READY" &&
        facts.readinessOutcome !== "INCOMPLETE"
      ) {
        return rejected(source, command, facts, "TRANSITION_FACT_REQUIRED")
      }
      if (facts.readinessOutcome === "READY") {
        const capabilityRejection = hasAllowedCapability(source, facts)
        if (capabilityRejection) {
          return rejected(source, command, facts, capabilityRejection)
        }
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, { readinessState: facts.readinessOutcome })
      )
    }

    case "SUBMIT_PUBLICATION": {
      if (!acceptsEditableDraft(source) || source.readinessState !== "READY") {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const pendingRejection = hasNoPendingPublication(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }
      const visibilityRejection = publicationVisibilityIsValidForSubmit(
        source,
        facts
      )
      if (visibilityRejection) {
        return rejected(source, command, facts, visibilityRejection)
      }
      const moderationPolicyRejection = hasValidModerationPolicyFact(facts)
      if (moderationPolicyRejection) {
        return rejected(source, command, facts, moderationPolicyRejection)
      }
      const beneficiaryRejection = hasBeneficiaryPublicationReady(facts)
      if (beneficiaryRejection) {
        return rejected(source, command, facts, beneficiaryRejection)
      }

      const hasActive = facts.hasActivePublication === true
      if (facts.moderationRequired) {
        return accepted(
          source,
          command,
          facts,
          nextState(source, {
            draftState: "SUBMITTED",
            moderationState: "PENDING",
          }),
          createPublicationTransition(
            "PENDING_MODERATION",
            null,
            hasActive ? "PRESERVED" : "UNCHANGED",
            "CREATED"
          )
        )
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          draftState: "SUBMITTED",
          moderationState: "NOT_REQUIRED",
          visibilityState: hasActive ? source.visibilityState : "ACTIVE",
        }),
        createPublicationTransition(
          "ACTIVE",
          hasActive ? "SUPERSEDED" : null,
          hasActive ? "REPLACED" : "ACTIVATED",
          "UNCHANGED"
        )
      )
    }

    case "WITHDRAW_SUBMISSION": {
      if (
        source.draftState !== "SUBMITTED" ||
        source.moderationState !== "PENDING"
      ) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const pendingRejection = pendingPublicationIsModeratable(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          draftState: "DRAFT",
          readinessState: "STALE",
          moderationState: "NOT_SUBMITTED",
        }),
        createPublicationTransition(
          "WITHDRAWN",
          null,
          facts.hasActivePublication ? "PRESERVED" : "UNCHANGED",
          "CLEARED"
        )
      )
    }

    case "APPROVE_MODERATION":
    case "ACTIVATE_REPLACEMENT_REVISION": {
      if (
        source.draftState !== "SUBMITTED" ||
        source.moderationState !== "PENDING"
      ) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const adminRejection = hasAllowedAdminAction(facts)
      if (adminRejection) {
        return rejected(source, command, facts, adminRejection)
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const pendingRejection = pendingPublicationIsModeratable(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }

      const hasActive = facts.hasActivePublication === true
      if (
        hasActive &&
        source.visibilityState !== "ACTIVE" &&
        source.visibilityState !== "PAUSED"
      ) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const beneficiaryRejection = hasBeneficiaryPublicationReady(facts)
      if (beneficiaryRejection) {
        return rejected(source, command, facts, beneficiaryRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          moderationState: "APPROVED",
          visibilityState: hasActive ? source.visibilityState : "ACTIVE",
        }),
        createPublicationTransition(
          "ACTIVE",
          hasActive ? "SUPERSEDED" : null,
          hasActive ? "REPLACED" : "ACTIVATED",
          "CLEARED"
        )
      )
    }

    case "REJECT_MODERATION": {
      if (
        source.draftState !== "SUBMITTED" ||
        source.moderationState !== "PENDING"
      ) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const adminRejection = hasAllowedAdminAction(facts)
      if (adminRejection) {
        return rejected(source, command, facts, adminRejection)
      }
      const pendingRejection = pendingPublicationIsModeratable(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          draftState: "REJECTED",
          readinessState: "STALE",
          moderationState: "REJECTED",
        }),
        createPublicationTransition(
          "REJECTED",
          null,
          facts.hasActivePublication ? "PRESERVED" : "UNCHANGED",
          "CLEARED"
        )
      )
    }

    case "PAUSE_PUBLICATION": {
      if (source.visibilityState !== "ACTIVE") {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const activeRejection = hasActivePublication(facts)
      if (activeRejection) {
        return rejected(source, command, facts, activeRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, { visibilityState: "PAUSED" })
      )
    }

    case "RESUME_PUBLICATION": {
      if (
        source.visibilityState !== "PAUSED" ||
        source.adminSuppressionState !== "NONE"
      ) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const activeRejection = hasActivePublication(facts)
      if (activeRejection) {
        return rejected(source, command, facts, activeRejection)
      }
      const beneficiaryRejection = hasBeneficiaryPublicationReady(facts)
      if (beneficiaryRejection) {
        return rejected(source, command, facts, beneficiaryRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, { visibilityState: "ACTIVE" })
      )
    }

    case "ARCHIVE_GIG": {
      if (source.draftState === "ARCHIVED") {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const pendingRejection = hasNoPendingPublication(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          draftState: "ARCHIVED",
          visibilityState: "ARCHIVED",
        })
      )
    }

    case "START_REPLACEMENT_REVISION": {
      const isPublishedHead =
        source.draftState === "SUBMITTED" &&
        (source.visibilityState === "ACTIVE" ||
          source.visibilityState === "PAUSED")
      if (!isPublishedHead && source.draftState !== "REJECTED") {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const pendingRejection = hasNoPendingPublication(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }
      if (requiredBoolean(facts, "hasHistoricalPublication") !== true) {
        return rejected(
          source,
          command,
          facts,
          requiredBoolean(facts, "hasHistoricalPublication") === undefined
            ? "TRANSITION_FACT_REQUIRED"
            : "RESOURCE_STATE_INVALID"
        )
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {
          draftState: "DRAFT",
          readinessState: "STALE",
          moderationState: "NOT_SUBMITTED",
        })
      )
    }

    case "MIGRATE_DRAFT_RELEASES": {
      if (!acceptsEditableDraft(source)) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const pendingRejection = hasNoPendingPublication(facts)
      if (pendingRejection) {
        return rejected(source, command, facts, pendingRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, { readinessState: "STALE" })
      )
    }

    case "ADMIN_DISABLE": {
      const adminRejection = hasAllowedAdminAction(facts)
      if (adminRejection) {
        return rejected(source, command, facts, adminRejection)
      }
      if (source.adminSuppressionState === "DISABLED") {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, { adminSuppressionState: "DISABLED" })
      )
    }

    case "ADMIN_RESTORE": {
      const adminRejection = hasAllowedAdminAction(facts)
      if (adminRejection) {
        return rejected(source, command, facts, adminRejection)
      }
      if (source.adminSuppressionState !== "DISABLED") {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, { adminSuppressionState: "NONE" })
      )
    }

    case "ROLLBACK_ACTIVE_PUBLICATION": {
      if (
        source.visibilityState !== "ACTIVE" &&
        source.visibilityState !== "PAUSED"
      ) {
        return rejected(source, command, facts, "RESOURCE_STATE_INVALID")
      }
      const adminRejection = hasAllowedAdminAction(facts)
      if (adminRejection) {
        return rejected(source, command, facts, adminRejection)
      }
      const capabilityRejection = hasAllowedCapability(source, facts)
      if (capabilityRejection) {
        return rejected(source, command, facts, capabilityRejection)
      }
      const activeRejection = hasActivePublication(facts)
      if (activeRejection) {
        return rejected(source, command, facts, activeRejection)
      }
      if (
        facts.rollbackTargetDisposition === undefined ||
        requiredBoolean(facts, "rollbackTargetPreviouslyActivated") ===
          undefined
      ) {
        return rejected(source, command, facts, "TRANSITION_FACT_REQUIRED")
      }
      if (
        facts.rollbackTargetDisposition !== "SUPERSEDED" ||
        !facts.rollbackTargetPreviouslyActivated
      ) {
        return rejected(source, command, facts, "ROLLBACK_TARGET_INELIGIBLE")
      }
      const beneficiaryRejection = hasBeneficiaryPublicationReady(facts)
      if (beneficiaryRejection) {
        return rejected(source, command, facts, beneficiaryRejection)
      }

      return accepted(
        source,
        command,
        facts,
        nextState(source, {}),
        createPublicationTransition(
          "ACTIVE",
          "SUPERSEDED",
          "REPLACED",
          "UNCHANGED"
        )
      )
    }
  }
}
