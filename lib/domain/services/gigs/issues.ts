import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"

export const SERVICE_GIG_MAX_ISSUES = 100

export type ServiceGigIssueCode =
  | "STRUCTURE_INVALID"
  | "UNKNOWN_FIELD"
  | "IDENTIFIER_INVALID"
  | "TEXT_INVALID"
  | "TEXT_TOO_SHORT"
  | "TEXT_TOO_LONG"
  | "CONTACT_PHONE"
  | "CONTACT_EMAIL"
  | "CONTACT_URL"
  | "CONTACT_SOCIAL_HANDLE"
  | "CONTACT_MESSAGING_HANDLE"
  | "CONTACT_PAYMENT_REDIRECT"
  | "CONTACT_POLICY_UNAVAILABLE"
  | "RELEASE_CONTEXT_UNAVAILABLE"
  | "RELEASE_NOT_AUTHORIZED"
  | "CATEGORY_REQUIRED"
  | "CATEGORY_INVALID"
  | "CATEGORY_MISMATCH"
  | "SKILL_REQUIRED"
  | "SKILL_INVALID"
  | "SKILL_DUPLICATE"
  | "SKILL_INCOMPATIBLE"
  | "METADATA_REQUIRED"
  | "METADATA_UNKNOWN"
  | "METADATA_HIDDEN"
  | "METADATA_TYPE_INVALID"
  | "METADATA_CONSTRAINT_INVALID"
  | "METADATA_OPTION_INVALID"
  | "METADATA_DUPLICATE_SELECTION"
  | "SERVICE_TYPE_REQUIRED"
  | "SERVICE_TYPE_FORBIDDEN"
  | "SERVICE_TYPE_INVALID"
  | "PACKAGE_MODE_INVALID"
  | "PACKAGE_COUNT_INVALID"
  | "PACKAGE_TIER_INVALID"
  | "PACKAGE_ORDER_INVALID"
  | "PACKAGE_DUPLICATE"
  | "PACKAGE_FIELD_INVALID"
  | "PACKAGE_FEATURE_INVALID"
  | "EXTRA_INVALID"
  | "EXTRA_DUPLICATE"
  | "BUYER_REQUIREMENT_INVALID"
  | "BUYER_REQUIREMENT_DUPLICATE"
  | "BRIEF_CONTEXT_UNAVAILABLE"
  | "MEDIA_REFERENCE_INVALID"
  | "MEDIA_EVIDENCE_UNAVAILABLE"
  | "MONEY_INVALID"
  | "PRICING_POLICY_UNAVAILABLE"
  | "PROVIDER_ELIGIBILITY_UNAVAILABLE"
  | "RETENTION_POLICY_UNAVAILABLE"
  | "SETTLEMENT_BENEFICIARY_REQUIRED"
  | "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE"

export type ServiceGigValidationIssue = Readonly<{
  code: ServiceGigIssueCode
  path: string
  policyVersion?: string
  releaseId?: string
}>

export type ServiceGigValidationSuccess<T> = Readonly<{
  ok: true
  value: T
}>

export type ServiceGigValidationFailure = Readonly<{
  ok: false
  issues: readonly ServiceGigValidationIssue[]
}>

export type ServiceGigValidationResult<T> =
  ServiceGigValidationSuccess<T> | ServiceGigValidationFailure

export function validationSuccess<T>(value: T): ServiceGigValidationSuccess<T> {
  return Object.freeze({ ok: true, value })
}

export function validationFailure(
  issues: readonly ServiceGigValidationIssue[]
): ServiceGigValidationFailure {
  return Object.freeze({
    ok: false,
    issues: cloneAndDeepFreeze(issues.slice(0, SERVICE_GIG_MAX_ISSUES)),
  })
}

export function issue(
  code: ServiceGigIssueCode,
  path: string,
  references: Readonly<{ policyVersion?: string; releaseId?: string }> = {}
): ServiceGigValidationIssue {
  return Object.freeze({ code, path, ...references })
}
