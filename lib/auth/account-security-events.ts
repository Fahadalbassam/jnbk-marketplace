import type { StepUpActionFamily } from "@/lib/security/step-up/types"

export type StepUpSecurityEventType =
  | "step_up_started"
  | "step_up_succeeded"
  | "step_up_failed"
  | "step_up_replay_denied"

export type GenericAccountSecurityEventType =
  | "account_provisioned"
  | "identity_resolution_succeeded"
  | "identity_resolution_denied"
  | "identity_conflict"
  | "revoked_principal_attempt"
  | "account_state_denied"
  | "phone_verification_started"
  | "phone_verification_succeeded"
  | "phone_verification_failed"
  | "phone_verification_expired"
  | "phone_verification_superseded"
  | "phone_verification_attempts_exhausted"

export type SettlementBeneficiarySecurityEventType =
  "settlement_beneficiary_added"

export type AccountSecurityEventType =
  | GenericAccountSecurityEventType
  | StepUpSecurityEventType
  | SettlementBeneficiarySecurityEventType

const GENERIC_ACCOUNT_SECURITY_EVENT_TYPES = new Set<GenericAccountSecurityEventType>([
  "account_provisioned",
  "identity_resolution_succeeded",
  "identity_resolution_denied",
  "identity_conflict",
  "revoked_principal_attempt",
  "account_state_denied",
  "phone_verification_started",
  "phone_verification_succeeded",
  "phone_verification_failed",
  "phone_verification_expired",
  "phone_verification_superseded",
  "phone_verification_attempts_exhausted",
])

function isGenericAccountSecurityEventType(
  eventType: unknown
): eventType is GenericAccountSecurityEventType {
  return (
    typeof eventType === "string" &&
    GENERIC_ACCOUNT_SECURITY_EVENT_TYPES.has(
      eventType as GenericAccountSecurityEventType
    )
  )
}

export type GenericAccountSecurityEventRequest = Readonly<{
  eventType: GenericAccountSecurityEventType
  correlationId: string
  requestId: string
  actorUserId?: string
  targetUserId?: string
  identityLinkId?: string
  reasonCode: string
  occurredAt: Date
}>

export type AccountSecurityEventRequest = GenericAccountSecurityEventRequest

export type StepUpSecurityEventRequest = Readonly<{
  eventType: StepUpSecurityEventType
  correlationId: string
  requestId: string
  actorUserId?: string
  actionFamily: StepUpActionFamily
  reasonCode: string
  occurredAt: Date
}>

export type SettlementBeneficiarySecurityEventRequest = Readonly<{
  eventType: SettlementBeneficiarySecurityEventType
  eventId: string
  userId: string
  identityLinkId: string
  beneficiaryId: string
  actionFamily: StepUpActionFamily
  reasonCode: string
  requestId: string
  correlationId: string
  sourceSystem: string
  sourceEventDigest: string
  occurredAt: Date
  retentionPolicyVersion: string
  purgeAfter: Date
}>

export class AccountSecurityEventRequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AccountSecurityEventRequestError"
  }
}

export function createAccountSecurityEventRequest(
  input: GenericAccountSecurityEventRequest
): GenericAccountSecurityEventRequest {
  const eventType: unknown = input.eventType
  if (!isGenericAccountSecurityEventType(eventType)) {
    throw new AccountSecurityEventRequestError(
      "Generic account security event type invalid"
    )
  }
  return Object.freeze({
    eventType,
    correlationId: input.correlationId,
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    targetUserId: input.targetUserId,
    identityLinkId: input.identityLinkId,
    reasonCode: input.reasonCode,
    occurredAt: input.occurredAt,
  })
}

export function createStepUpSecurityEventRequest(
  input: StepUpSecurityEventRequest
): StepUpSecurityEventRequest {
  return Object.freeze({
    eventType: input.eventType,
    correlationId: input.correlationId,
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    actionFamily: input.actionFamily,
    reasonCode: input.reasonCode,
    occurredAt: input.occurredAt,
  })
}

export function createSettlementBeneficiarySecurityEventRequest(
  input: SettlementBeneficiarySecurityEventRequest
): SettlementBeneficiarySecurityEventRequest {
  if (input.eventType !== "settlement_beneficiary_added") {
    throw new AccountSecurityEventRequestError(
      "Settlement beneficiary security event type invalid"
    )
  }
  return Object.freeze({ ...input })
}
