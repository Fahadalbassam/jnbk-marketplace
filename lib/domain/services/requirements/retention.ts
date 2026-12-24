import "server-only"

export const P5F_RETENTION_POLICY = Object.freeze({
  version: "p5f-provisional-engineering-retention-v1",
  approval: "owner-approved-provisional-engineering" as const,
  draftDays: 90,
  submittedUnpaidDays: 30,
  engagementMonths: 24,
  backupPropagationDays: 35,
})
export type RequirementRetentionClass =
  | "client-requirements-draft-v1"
  | "client-requirements-submitted-unpaid-v1"
  | "client-requirements-engagement-evidence-v1"
export type RequirementsHold = Readonly<{
  resourceId: string
  purpose: string
  caseId: string
  active: boolean
}>
export type AuthoritativePaymentState =
  | "NO_ATTEMPT"
  | "NON_TERMINAL_ATTEMPT"
  | "OUTCOME_UNCERTAIN"
  | "AUTHORITATIVE_NON_CAPTURE_TERMINAL"
  | "CAPTURED"
export function permitsPrepaymentMutation(
  state: AuthoritativePaymentState
): boolean {
  return (
    state === "NO_ATTEMPT" || state === "AUTHORITATIVE_NON_CAPTURE_TERMINAL"
  )
}
export function planRequirementsRetention(
  input: Readonly<{
    resourceId: string
    retentionClass: RequirementRetentionClass
    lastMeaningfulMutation: Date
    terminalUnpaidAt: Date | null
    payment: AuthoritativePaymentState
    closureDates: readonly Date[]
    allApplicableClosuresFinal: boolean
    holds: readonly RequirementsHold[]
  }>
): Readonly<{
  purgeAfter: Date | null
  destructionSuspended: boolean
  backupPropagationDays: 35
}> {
  const valid = (d: Date) => d instanceof Date && Number.isFinite(d.getTime())
  if (
    !valid(input.lastMeaningfulMutation) ||
    (input.terminalUnpaidAt && !valid(input.terminalUnpaidAt)) ||
    input.closureDates.some((d) => !valid(d))
  )
    throw new TypeError("Invalid retention anchor")
  let purgeAfter: Date | null = null
  if (
    input.retentionClass === "client-requirements-draft-v1" &&
    permitsPrepaymentMutation(input.payment)
  )
    purgeAfter = new Date(
      input.lastMeaningfulMutation.getTime() +
        P5F_RETENTION_POLICY.draftDays * 86400000
    )
  if (
    input.retentionClass === "client-requirements-submitted-unpaid-v1" &&
    input.terminalUnpaidAt &&
    permitsPrepaymentMutation(input.payment)
  )
    purgeAfter = new Date(
      input.terminalUnpaidAt.getTime() +
        P5F_RETENTION_POLICY.submittedUnpaidDays * 86400000
    )
  if (
    input.retentionClass === "client-requirements-engagement-evidence-v1" &&
    input.payment === "CAPTURED" &&
    input.allApplicableClosuresFinal &&
    input.closureDates.length
  ) {
    const anchor = new Date(
      Math.max(...input.closureDates.map((d) => d.getTime()))
    )
    purgeAfter = new Date(anchor)
    const day = anchor.getUTCDate()
    purgeAfter.setUTCDate(1)
    purgeAfter.setUTCMonth(
      anchor.getUTCMonth() + P5F_RETENTION_POLICY.engagementMonths
    )
    const end = new Date(purgeAfter)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
    purgeAfter.setUTCDate(Math.min(day, end.getUTCDate()))
  }
  return Object.freeze({
    purgeAfter,
    destructionSuspended: input.holds.some(
      (h) =>
        h.active &&
        h.resourceId === input.resourceId &&
        Boolean(h.caseId) &&
        Boolean(h.purpose)
    ),
    backupPropagationDays: P5F_RETENTION_POLICY.backupPropagationDays,
  })
}
/** No production registry/effectiveAt, scheduler or environment activation. */
export function resolveProductionRequirementsPolicy(): null {
  return null
}
