import "server-only"
import type { RequirementsReadiness } from "@/lib/contracts/services/managed-requirements-v2"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  assertSafeDefinitions,
  definitionHash,
  requireCondition,
  validateRequirementAnswers,
} from "./definitions"
import {
  parseManagedClientBrief,
  parseManagedClientBriefSubmission,
  type ManagedClientBrief,
  type ManagedClientBriefSubmission,
  type RequirementsCheckoutBinding,
} from "./persistence"
import {
  permitsPrepaymentMutation,
  type AuthoritativePaymentState,
} from "./retention"

export type RequirementsPaymentBindingV1 = Readonly<{
  contractVersion: "requirements-payment-binding-v1"
  checkoutSessionId: string
  checkoutSnapshotHash: string
  requirementsReadiness: "NOT_REQUIRED" | "SUBMITTED_READY"
  briefId: string | null
  submissionId: string | null
  submissionRevision: number | null
  submissionSnapshotHash: string | null
  requirementsDefinitionSnapshotHash: string
  copy: ManagedClientBriefSubmission["snapshot"]["copy"] | null
}>
export function guardRequirementsMutation(
  state: AuthoritativePaymentState
): void {
  requireCondition(permitsPrepaymentMutation(state), "PAYMENT_STATE_LOCKED")
}
export function exactCurrentSubmission(
  head: ManagedClientBrief,
  submission: ManagedClientBriefSubmission
): boolean {
  parseManagedClientBrief(head)
  parseManagedClientBriefSubmission(submission)
  return (
    head.state === "SUBMITTED" &&
    head.latestSubmissionId === submission._id &&
    head.latestSubmissionRevision === submission.revision &&
    head.latestSubmissionSnapshotHash === submission.snapshotHash &&
    head._id === submission.briefId &&
    head.buyerUserId === submission.buyerUserId &&
    hashCanonicalJson(head.binding) ===
      hashCanonicalJson(submission.snapshot.binding) &&
    head.requirementsDefinitionSnapshotHash ===
      submission.snapshot.requirementsDefinitionSnapshotHash &&
    hashCanonicalJson(head.answers) ===
      hashCanonicalJson(submission.snapshot.answers)
  )
}
/** Internal reference only. This function neither authorizes nor creates payment. */
export function buildRequirementsPaymentBinding(
  input: Readonly<{
    binding: RequirementsCheckoutBinding
    definitionHash: string
    definitions: ManagedClientBrief["requirementsDefinitionSnapshot"]
    head: ManagedClientBrief | null
    submission: ManagedClientBriefSubmission | null
    checkoutEligible: boolean
    policyAvailable: boolean
    attachmentPurposeAvailable: boolean
    useOptionalSubmission?: boolean
  }>
): RequirementsPaymentBindingV1 {
  requireCondition(input.checkoutEligible, "CHECKOUT_UNAVAILABLE")
  assertSafeDefinitions(input.definitions)
  requireCondition(
    definitionHash(input.definitions) === input.definitionHash,
    "STATE_CONFLICT"
  )
  const required = input.definitions.definitions.some((d) => d.required)
  if (required) requireCondition(input.policyAvailable, "POLICY_UNAVAILABLE")
  requireCondition(
    !input.definitions.definitions.some(
      (d) => d.required && d.inputType === "upload_ids"
    ) || input.attachmentPurposeAvailable,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  const select = required || input.useOptionalSubmission === true
  if (select) {
    requireCondition(
      input.head &&
        input.submission &&
        exactCurrentSubmission(input.head, input.submission),
      "STATE_CONFLICT"
    )
    requireCondition(
      hashCanonicalJson(input.head.binding) ===
        hashCanonicalJson(input.binding) &&
        input.head.requirementsDefinitionSnapshotHash === input.definitionHash,
      "STATE_CONFLICT"
    )
    validateRequirementAnswers(
      input.submission.snapshot.answers,
      input.definitions,
      true
    )
    // No attachment activation exists in P5F; a future adapter must revalidate
    // every selected reference with validateRequirementsAttachment transactionally.
    requireCondition(
      !input.submission.snapshot.answers.some(
        (a) => a.value.kind === "upload_ids" && a.value.uploadIds.length > 0
      ),
      "ATTACHMENT_PURPOSE_UNAVAILABLE"
    )
  }
  const submission = select ? input.submission : null
  return Object.freeze({
    contractVersion: "requirements-payment-binding-v1",
    checkoutSessionId: input.binding.checkoutSessionId,
    checkoutSnapshotHash: input.binding.checkoutSnapshotHash,
    requirementsReadiness: required ? "SUBMITTED_READY" : "NOT_REQUIRED",
    briefId: submission?.briefId ?? null,
    submissionId: submission?._id ?? null,
    submissionRevision: submission?.revision ?? null,
    submissionSnapshotHash: submission?.snapshotHash ?? null,
    requirementsDefinitionSnapshotHash: input.definitionHash,
    copy: submission?.snapshot.copy ?? null,
  })
}
/** Future trusted engagement adapter must verify capture and resource authority.
 * This returns a reference, never requirement bodies or a provider permission. */
export function futureEngagementRequirementsReference(
  input: Readonly<{
    payment: AuthoritativePaymentState
    capturedCheckoutSessionId: string
    capturedCheckoutSnapshotHash: string
    engagement: Readonly<{
      state: "ACTIVE" | "TERMINAL"
      engagementId: string
      clientUserId: string
      providerUserId: string
      checkoutSessionId: string
      requirements: RequirementsPaymentBindingV1
    }> | null
    submission: ManagedClientBriefSubmission
    requestingProviderUserId: string
  }>
): Readonly<{
  engagementId: string
  submissionId: string
  submissionSnapshotHash: string
  retentionClass: "client-requirements-engagement-evidence-v1"
}> {
  const s = parseManagedClientBriefSubmission(input.submission),
    e = input.engagement,
    b = s.snapshot.binding
  assertSafeDefinitions(s.snapshot.requirementsDefinitionSnapshot)
  requireCondition(
    input.payment === "CAPTURED" && e?.state === "ACTIVE",
    "STATE_CONFLICT"
  )
  requireCondition(
    input.capturedCheckoutSessionId === b.checkoutSessionId &&
      input.capturedCheckoutSnapshotHash === b.checkoutSnapshotHash &&
      e.checkoutSessionId === b.checkoutSessionId &&
      e.clientUserId === b.clientUserId &&
      e.providerUserId === b.providerUserId &&
      input.requestingProviderUserId === b.providerUserId,
    "RESOURCE_NOT_FOUND"
  )
  requireCondition(
    e.requirements.submissionId === s._id &&
      e.requirements.submissionRevision === s.revision &&
      e.requirements.submissionSnapshotHash === s.snapshotHash &&
      e.requirements.briefId === s.briefId &&
      e.requirements.checkoutSessionId === b.checkoutSessionId &&
      e.requirements.checkoutSnapshotHash === b.checkoutSnapshotHash &&
      e.requirements.requirementsDefinitionSnapshotHash ===
        s.snapshot.requirementsDefinitionSnapshotHash &&
      hashCanonicalJson(e.requirements.copy) ===
        hashCanonicalJson(s.snapshot.copy),
    "STATE_CONFLICT"
  )
  return Object.freeze({
    engagementId: e.engagementId,
    submissionId: s._id,
    submissionSnapshotHash: s.snapshotHash,
    retentionClass: "client-requirements-engagement-evidence-v1",
  })
}
export function projectRequirementsReadiness(
  input: Readonly<{
    head: ManagedClientBrief | null
    submission: ManagedClientBriefSubmission | null
    required: boolean
    complete: boolean
    eligible: boolean
    policy: boolean
    requiredFileUnavailable: boolean
    payment: AuthoritativePaymentState
  }>
): RequirementsReadiness {
  if (!input.eligible) return "CHECKOUT_UNAVAILABLE"
  if (!permitsPrepaymentMutation(input.payment)) return "PAYMENT_STATE_LOCKED"
  if (!input.required) return "NOT_REQUIRED"
  if (!input.policy) return "POLICY_UNAVAILABLE"
  if (input.requiredFileUnavailable) return "ATTACHMENT_PURPOSE_UNAVAILABLE"
  const h = input.head
  if (!h) return "DRAFT_NOT_STARTED"
  if (h.state === "WITHDRAWN") return "SUBMISSION_WITHDRAWN"
  if (
    h.state === "SUBMITTED" &&
    input.submission &&
    exactCurrentSubmission(h, input.submission)
  )
    return "SUBMITTED_READY"
  if (h.state === "DRAFT" && h.latestSubmissionId)
    return "AMENDMENT_IN_PROGRESS"
  return input.complete ? "DRAFT_COMPLETE_NOT_SUBMITTED" : "DRAFT_INCOMPLETE"
}

export const FUTURE_SUPPORT_REQUIREMENTS_ACCESS = Object.freeze([
  "current_case_authority",
  "case_and_purpose",
  "specific_capability",
  "exact_resource_binding",
  "reason_code",
  "audited_reveal",
  "sensitivity_required_step_up",
] as const)
