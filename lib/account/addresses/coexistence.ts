export const OPERATIONAL_ADDRESS_COEXISTENCE_STATES = Object.freeze([
  "EMPTY",
  "V1_ONLY",
  "V2_ONLY",
  "V1_AND_V2",
  "CORRUPT",
] as const)

export type OperationalAddressCoexistenceState =
  (typeof OPERATIONAL_ADDRESS_COEXISTENCE_STATES)[number]

export const OPERATIONAL_ADDRESS_COEXISTENCE_DECISIONS = Object.freeze([
  "POTENTIALLY_ALLOWED_AFTER_RUNTIME_GATES",
  "LEGACY_RECONFIRMATION_REQUIRED",
  "TRANSITIONAL_STATE_REVIEW_REQUIRED",
  "BLOCKED",
] as const)

export type OperationalAddressCoexistenceDecision =
  (typeof OPERATIONAL_ADDRESS_COEXISTENCE_DECISIONS)[number]

export const OPERATIONAL_ADDRESS_COEXISTENCE_REASON_CODES = Object.freeze([
  "RUNTIME_GATES_REQUIRED",
  "LEGACY_RECONFIRMATION_REQUIRED",
  "TRANSITIONAL_STATE_NOT_PROVEN",
  "CORRUPT_ROWS_PRESENT",
  "COUNT_FACTS_INVALID",
  "DUPLICATE_V1_DEFAULTS",
  "DUPLICATE_V2_DEFAULTS",
  "CROSS_FAMILY_DEFAULT_COLLISION",
  "ZERO_DEFAULT_ACTIVE_GROUP",
] as const)

export type OperationalAddressCoexistenceReasonCode =
  (typeof OPERATIONAL_ADDRESS_COEXISTENCE_REASON_CODES)[number]

export type OperationalAddressCoexistenceFacts = Readonly<{
  activeV1Count: number
  activeV1DefaultCount: number
  activeV2Count: number
  activeV2DefaultCount: number
  corruptRowCount: number
  retiredLegacyRowCount: number
  inactiveV2RowCount: number
  transitionalStateProven?: boolean
}>

export type OperationalAddressCoexistenceResult = Readonly<{
  state: OperationalAddressCoexistenceState
  decision: OperationalAddressCoexistenceDecision
  reasonCodes: readonly OperationalAddressCoexistenceReasonCode[]
  genericV2CreateAllowed: false | "AFTER_RUNTIME_GATES"
  productionV1Policy: "RECONFIRM_REQUIRED"
  automaticV1ToV2Allowed: false
}>

function validCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function invalidFacts(input: OperationalAddressCoexistenceFacts): boolean {
  const counts = [
    input.activeV1Count,
    input.activeV1DefaultCount,
    input.activeV2Count,
    input.activeV2DefaultCount,
    input.corruptRowCount,
    input.retiredLegacyRowCount,
    input.inactiveV2RowCount,
  ]
  return (
    counts.some((value) => !validCount(value)) ||
    input.activeV1DefaultCount > input.activeV1Count ||
    input.activeV2DefaultCount > input.activeV2Count
  )
}

function result(
  state: OperationalAddressCoexistenceState,
  decision: OperationalAddressCoexistenceDecision,
  reasonCodes: readonly OperationalAddressCoexistenceReasonCode[],
  genericV2CreateAllowed: false | "AFTER_RUNTIME_GATES"
): OperationalAddressCoexistenceResult {
  return Object.freeze({
    state,
    decision,
    reasonCodes: Object.freeze([...reasonCodes]),
    genericV2CreateAllowed,
    productionV1Policy: "RECONFIRM_REQUIRED",
    automaticV1ToV2Allowed: false,
  })
}

export function evaluateOperationalAddressCoexistence(
  input: OperationalAddressCoexistenceFacts
): OperationalAddressCoexistenceResult {
  const reasons: OperationalAddressCoexistenceReasonCode[] = []
  if (invalidFacts(input)) reasons.push("COUNT_FACTS_INVALID")
  if (input.corruptRowCount > 0) reasons.push("CORRUPT_ROWS_PRESENT")
  if (input.activeV1DefaultCount > 1) reasons.push("DUPLICATE_V1_DEFAULTS")
  if (input.activeV2DefaultCount > 1) reasons.push("DUPLICATE_V2_DEFAULTS")
  if (input.activeV1DefaultCount > 0 && input.activeV2DefaultCount > 0) {
    reasons.push("CROSS_FAMILY_DEFAULT_COLLISION")
  }
  if (
    input.activeV1Count + input.activeV2Count > 0 &&
    input.activeV1DefaultCount + input.activeV2DefaultCount === 0
  ) {
    reasons.push("ZERO_DEFAULT_ACTIVE_GROUP")
  }

  if (reasons.length > 0) {
    return result("CORRUPT", "BLOCKED", reasons, false)
  }

  if (input.activeV1Count === 0 && input.activeV2Count === 0) {
    return result(
      "EMPTY",
      "POTENTIALLY_ALLOWED_AFTER_RUNTIME_GATES",
      ["RUNTIME_GATES_REQUIRED"],
      "AFTER_RUNTIME_GATES"
    )
  }

  if (input.activeV1Count > 0 && input.activeV2Count === 0) {
    return result(
      "V1_ONLY",
      "LEGACY_RECONFIRMATION_REQUIRED",
      ["LEGACY_RECONFIRMATION_REQUIRED"],
      false
    )
  }

  if (input.activeV1Count === 0 && input.activeV2Count > 0) {
    return result(
      "V2_ONLY",
      "POTENTIALLY_ALLOWED_AFTER_RUNTIME_GATES",
      ["RUNTIME_GATES_REQUIRED"],
      "AFTER_RUNTIME_GATES"
    )
  }

  if (input.transitionalStateProven === true) {
    return result(
      "V1_AND_V2",
      "LEGACY_RECONFIRMATION_REQUIRED",
      ["LEGACY_RECONFIRMATION_REQUIRED"],
      false
    )
  }

  return result(
    "V1_AND_V2",
    "TRANSITIONAL_STATE_REVIEW_REQUIRED",
    ["TRANSITIONAL_STATE_NOT_PROVEN"],
    false
  )
}
