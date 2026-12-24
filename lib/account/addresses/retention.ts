export const ADDRESS_RETENTION_POLICY_VERSION =
  "operational-address-retention-v1" as const
export const ADDRESS_RETENTION_POLICY_AUTHORITY =
  "PROVISIONAL_JNBK_OPERATIONAL_CONTROLS" as const

export const ADDRESS_RETENTION_ACTIONS = Object.freeze([
  "NONE",
  "RECONFIRM_REQUIRED",
  "SOFT_DELETE_DUE",
  "PRECISE_PII_PURGE_DUE",
  "TOMBSTONE_PURGE_DUE",
  "BLOCKED_POLICY_UNKNOWN",
  "BLOCKED_TIMESTAMP_INVALID",
] as const)

export type AddressRetentionAction = (typeof ADDRESS_RETENTION_ACTIONS)[number]

export const ADDRESS_RETENTION_POLICY_V1 = Object.freeze({
  version: ADDRESS_RETENTION_POLICY_VERSION,
  authority: ADDRESS_RETENTION_POLICY_AUTHORITY,
  activeSavedAddress: Object.freeze({
    reconfirmAfterCalendarMonths: 24,
    softDeleteAfterReconfirmationDays: 90,
  }),
  deletedOrSupersededAddress: Object.freeze({
    precisePiiPurgeWithinDays: 30,
    tombstoneCalendarMonths: 24,
  }),
  abandonedCheckoutSnapshot: Object.freeze({ afterCheckoutExpiryDays: 7 }),
  paidOrderPrecisePii: Object.freeze({ afterClosureCalendarMonths: 24 }),
  otoResolutionBinding: Object.freeze({ precisePurgeWithinDays: 30 }),
  sanitizedOtoTelemetry: Object.freeze({ afterOperationClosureMonths: 12 }),
  shipmentTracking: Object.freeze({ afterTerminalStateMonths: 24 }),
  addressRevealAudit: Object.freeze({ retentionMonths: 24 }),
  productionBackup: Object.freeze({ privateAlphaMaximumDays: 35 }),
})

type PolicyInput = Readonly<{
  policyVersion: string | null | undefined
  evaluatedAt: Date
  activeHold: boolean
}>

export type AddressReconfirmationInput = PolicyInput &
  Readonly<{
    lastOwnerEditedAt: Date | null | undefined
    lastPurposeUseAt: Date | null
  }>

export type AddressReconfirmationState = Readonly<{
  action: AddressRetentionAction
  reconfirmRequiredAt: Date | null
  softDeleteDueAt: Date | null
  destructiveActionSuppressedByHold: boolean
  suppressedAction: AddressRetentionAction | null
}>

export type DeletedAddressPurgeInput = PolicyInput &
  Readonly<{
    deletedOrSupersededAt: Date | null | undefined
  }>

export type DeletedAddressPurgeSchedule = Readonly<{
  action: AddressRetentionAction
  precisePiiPurgeAfter: Date | null
  tombstonePurgeAfter: Date | null
  destructiveActionSuppressedByHold: boolean
  suppressedAction: AddressRetentionAction | null
}>

export type AddressSelectableEvaluation = Readonly<{
  selectableForNewCommerce: boolean
  action: AddressRetentionAction
}>

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function blockedAction(input: PolicyInput): AddressRetentionAction | null {
  if (input.policyVersion !== ADDRESS_RETENTION_POLICY_VERSION) {
    return "BLOCKED_POLICY_UNKNOWN"
  }
  if (!isValidDate(input.evaluatedAt)) {
    return "BLOCKED_TIMESTAMP_INVALID"
  }
  return null
}

function daysInUtcMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
}

/** Calendar-aware UTC arithmetic; Jan 31 + one month lands on Feb's last day. */
export function addCalendarMonthsUtc(value: Date, months: number): Date {
  if (!isValidDate(value) || !Number.isInteger(months)) {
    return new Date(Number.NaN)
  }
  const targetMonthIndex = value.getUTCMonth() + months
  const targetYear = value.getUTCFullYear() + Math.floor(targetMonthIndex / 12)
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12
  const day = Math.min(
    value.getUTCDate(),
    daysInUtcMonth(targetYear, targetMonth)
  )
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      day,
      value.getUTCHours(),
      value.getUTCMinutes(),
      value.getUTCSeconds(),
      value.getUTCMilliseconds()
    )
  )
}

function addUtcDays(value: Date, days: number): Date {
  const result = new Date(value.getTime())
  result.setUTCDate(result.getUTCDate() + days)
  return result
}

function reconfirmationBlocked(
  action: AddressRetentionAction
): AddressReconfirmationState {
  return Object.freeze({
    action,
    reconfirmRequiredAt: null,
    softDeleteDueAt: null,
    destructiveActionSuppressedByHold: false,
    suppressedAction: null,
  })
}

export function computeAddressReconfirmationState(
  input: AddressReconfirmationInput
): AddressReconfirmationState {
  const blocked = blockedAction(input)
  if (blocked) return reconfirmationBlocked(blocked)

  if (
    !isValidDate(input.lastOwnerEditedAt) ||
    (input.lastPurposeUseAt !== null && !isValidDate(input.lastPurposeUseAt)) ||
    input.lastOwnerEditedAt.getTime() > input.evaluatedAt.getTime() ||
    (input.lastPurposeUseAt !== null &&
      input.lastPurposeUseAt.getTime() > input.evaluatedAt.getTime())
  ) {
    return reconfirmationBlocked("BLOCKED_TIMESTAMP_INVALID")
  }

  const referenceAt =
    input.lastPurposeUseAt &&
    input.lastPurposeUseAt.getTime() > input.lastOwnerEditedAt.getTime()
      ? input.lastPurposeUseAt
      : input.lastOwnerEditedAt
  const reconfirmRequiredAt = addCalendarMonthsUtc(
    referenceAt,
    ADDRESS_RETENTION_POLICY_V1.activeSavedAddress.reconfirmAfterCalendarMonths
  )
  const softDeleteDueAt = addUtcDays(
    reconfirmRequiredAt,
    ADDRESS_RETENTION_POLICY_V1.activeSavedAddress
      .softDeleteAfterReconfirmationDays
  )

  let action: AddressRetentionAction = "NONE"
  if (input.evaluatedAt.getTime() >= softDeleteDueAt.getTime()) {
    action = "SOFT_DELETE_DUE"
  } else if (input.evaluatedAt.getTime() >= reconfirmRequiredAt.getTime()) {
    action = "RECONFIRM_REQUIRED"
  }

  const destructiveActionSuppressedByHold =
    input.activeHold && action === "SOFT_DELETE_DUE"
  return Object.freeze({
    action: destructiveActionSuppressedByHold ? "NONE" : action,
    reconfirmRequiredAt,
    softDeleteDueAt,
    destructiveActionSuppressedByHold,
    suppressedAction: destructiveActionSuppressedByHold ? action : null,
  })
}

function deletedBlocked(
  action: AddressRetentionAction
): DeletedAddressPurgeSchedule {
  return Object.freeze({
    action,
    precisePiiPurgeAfter: null,
    tombstonePurgeAfter: null,
    destructiveActionSuppressedByHold: false,
    suppressedAction: null,
  })
}

export function computeDeletedAddressPurgeSchedule(
  input: DeletedAddressPurgeInput
): DeletedAddressPurgeSchedule {
  const blocked = blockedAction(input)
  if (blocked) return deletedBlocked(blocked)
  if (
    !isValidDate(input.deletedOrSupersededAt) ||
    input.deletedOrSupersededAt.getTime() > input.evaluatedAt.getTime()
  ) {
    return deletedBlocked("BLOCKED_TIMESTAMP_INVALID")
  }

  const precisePiiPurgeAfter = addUtcDays(
    input.deletedOrSupersededAt,
    ADDRESS_RETENTION_POLICY_V1.deletedOrSupersededAddress
      .precisePiiPurgeWithinDays
  )
  const tombstonePurgeAfter = addCalendarMonthsUtc(
    input.deletedOrSupersededAt,
    ADDRESS_RETENTION_POLICY_V1.deletedOrSupersededAddress
      .tombstoneCalendarMonths
  )
  let action: AddressRetentionAction = "NONE"
  if (input.evaluatedAt.getTime() >= tombstonePurgeAfter.getTime()) {
    action = "TOMBSTONE_PURGE_DUE"
  } else if (input.evaluatedAt.getTime() >= precisePiiPurgeAfter.getTime()) {
    action = "PRECISE_PII_PURGE_DUE"
  }

  const destructiveActionSuppressedByHold =
    input.activeHold && action !== "NONE"
  return Object.freeze({
    action: destructiveActionSuppressedByHold ? "NONE" : action,
    precisePiiPurgeAfter,
    tombstonePurgeAfter,
    destructiveActionSuppressedByHold,
    suppressedAction: destructiveActionSuppressedByHold ? action : null,
  })
}

export function evaluateAddressSelectableForNewCommerce(
  input: AddressReconfirmationInput &
    Readonly<{ state: "active" | "superseded" | "deleted" }>
): AddressSelectableEvaluation {
  const retention = computeAddressReconfirmationState(input)
  return Object.freeze({
    selectableForNewCommerce:
      input.state === "active" &&
      retention.action === "NONE" &&
      !retention.destructiveActionSuppressedByHold,
    action: retention.action,
  })
}

export function evaluateAddressRetentionAction(
  input:
    | (AddressReconfirmationInput & Readonly<{ state: "active" }>)
    | (DeletedAddressPurgeInput & Readonly<{ state: "superseded" | "deleted" }>)
): AddressReconfirmationState | DeletedAddressPurgeSchedule {
  return input.state === "active"
    ? computeAddressReconfirmationState(input)
    : computeDeletedAddressPurgeSchedule(input)
}
