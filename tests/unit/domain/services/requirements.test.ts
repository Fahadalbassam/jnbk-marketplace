import { describe, it, expect } from "vitest"
import { randomUUID } from "node:crypto"
import {
  requestsProhibitedCredential,
  containsRecognizableSecret,
} from "@/lib/domain/services/requirements/secrets"
import {
  customOfferDefinitions,
  definitionHash,
  validateRequirementAnswers,
  assertSafeDefinitions,
} from "@/lib/domain/services/requirements/definitions"
import {
  buildRequirementsPaymentBinding,
  guardRequirementsMutation,
  futureEngagementRequirementsReference,
  projectRequirementsReadiness,
} from "@/lib/domain/services/requirements/handoff"
import {
  planRequirementsRetention,
  resolveProductionRequirementsPolicy,
  type AuthoritativePaymentState,
} from "@/lib/domain/services/requirements/retention"
import {
  parseManagedClientBrief,
  parseManagedClientBriefSubmission,
  requirementsCopyEvidence,
} from "@/lib/domain/services/requirements/persistence"
import {
  requirementsHead,
  requirementsSubmission,
  requirementsAmendment,
} from "@/tests/helpers/requirements-fixtures"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"

describe("P5F bounded credential policy", () => {
  const allowed = [
    "Integrate OAuth login",
    "Use API key authentication",
    "Build a password reset page",
    "Our application uses Stripe/PayPal",
    "Configure the REST API",
    "https://example.test/project?v=2",
    "Node version 22",
    "Configure PayPal integration",
  ]
  allowed.forEach((value, index) =>
    it(`allows legitimate technology discussion ${index + 1}`, () => {
      expect(requestsProhibitedCredential(value)).toBe(false)
      expect(containsRecognizableSecret(value)).toBe(false)
    })
  )
  const requests = [
    "Send me your password",
    "Type your password",
    "Write your password",
    "What is your password?",
    "What's your password?",
    "What’s your password?",
    "أدخل كلمة السر",
    "ما هي كلمة السر",
    "اكتب كلمة المرور",
    "Provide your OTP",
    "Share your API secret",
    "Enter your bank login",
    "Upload your private key",
    "أرسل كلمة المرور",
    "ادخل رمز التحقق",
    "Provide your API token",
    "Send me your AWS access key",
    "Upload your .env file",
    "Tell me your password",
    "Provide your card number",
    "Send your card details",
    "أرسل مفتاح API",
    "List your API keys",
    "What are your passwords?",
    "Send your access tokens",
    "Share your private keys",
    "Provide your recovery codes",
    "Enter your card numbers",
    "List your bank logins",
    "أدرج مفاتيح API",
    "اذكر رموز التحقق",
    "أرسل كلمات المرور",
    "شارك مفاتيح خاصة",
    "اكتب أرقام البطاقات",
  ]
  requests.forEach((value, index) =>
    it(`rejects credential solicitation ${index + 1}`, () =>
      expect(requestsProhibitedCredential(value)).toBe(true))
  )
  const values = [
    "password: synthetic-demo-only",
    "OTP=123456",
    "recovery_code: fake-recovery-value",
    "access_token=synthetic_access_token_value",
    "API_SECRET=synthetic_demo_value",
    "-----BEGIN PRIVATE KEY-----\nSYNTHETIC\n-----END PRIVATE KEY-----",
    "seed phrase: synthetic seed words only",
    "session_cookie=synthetic_session_cookie",
    ["mongodb:/", "/demo:synthetic-pass@127.0.0.1/demo"].join(""),
    "CLOUD_SECRET=synthetic_cloud_value",
    [
      "AUTH0_",
      "SECRET=synthetic_auth_value\nR2_SECRET=synthetic_r2_value",
    ].join(""),
    "4111 1111 1111 1111",
    "٤١١١ ١١١١ ١١١١ ١١١١",
    "CVV: 123",
    "card_pin: 1234",
    "bank_password=synthetic_bank_value",
    "api_secret：synthetic_unicode_value",
    "كلمة المرور: مثال_تجريبي",
    "API_TOKEN=synthetic_test_only",
    "CLOUDFLARE_API_TOKEN=synthetic_test_only",
    "AWS_SECRET_ACCESS_KEY=synthetic_test_only",
    "R2_ACCESS_KEY_ID=synthetic_test_only",
  ]
  values.forEach((value, index) =>
    it(`rejects synthetic secret class ${index + 1} without value diagnostics`, () =>
      expect(containsRecognizableSecret(value)).toBe(true))
  )
})
describe("P5F immutable evidence and source", () => {
  it("custom offer keys bind exact revision and ordered position", () => {
    const id = randomUUID(),
      a = customOfferDefinitions({
        offerId: id,
        revision: 1,
        hash: `sha256:${"a".repeat(64)}`,
        requirements: ["One", "Two"],
      }),
      b = customOfferDefinitions({
        offerId: id,
        revision: 2,
        hash: `sha256:${"b".repeat(64)}`,
        requirements: ["One", "Two"],
      })
    expect(
      a.definitions.every((d) => d.required && d.inputType === "text")
    ).toBe(true)
    expect(a.definitions[0].definitionKey).not.toBe(
      b.definitions[0].definitionKey
    )
    expect(definitionHash(a)).not.toBe(definitionHash(b))
  })
  it("rejects missing, foreign, duplicate and secret answers", () => {
    const h = requirementsHead(),
      d = h.requirementsDefinitionSnapshot,
      key = d.definitions[0].definitionKey
    expect(() => validateRequirementAnswers([], d, true)).toThrow(
      "VALIDATION_FAILED"
    )
    expect(() =>
      validateRequirementAnswers(
        [{ definitionKey: "foreign", value: { kind: "text", value: "ok" } }],
        d
      )
    ).toThrow("VALIDATION_FAILED")
    expect(() =>
      validateRequirementAnswers(
        [
          {
            definitionKey: key,
            value: { kind: "text", value: "password: synthetic-only" },
          },
        ],
        d
      )
    ).toThrow("PROHIBITED_CONTENT")
    const a = { definitionKey: key, value: { kind: "text", value: "safe" } }
    expect(() => validateRequirementAnswers([a, a], d)).toThrow(
      "VALIDATION_FAILED"
    )
  })
  it("rejects credential-requesting frozen definitions without sanitizing", () => {
    const h = requirementsHead()
    h.requirementsDefinitionSnapshot.definitions[0].prompt =
      "Send me your password"
    expect(() =>
      assertSafeDefinitions(h.requirementsDefinitionSnapshot)
    ).toThrow("PROHIBITED_REQUIREMENT")
  })
  it("validates new evidence, rejects v1 and tampered hashes", () => {
    const { head, submission } = requirementsSubmission()
    expect(parseManagedClientBrief(head)._id).toBe(head._id)
    expect(parseManagedClientBriefSubmission(submission)._id).toBe(
      submission._id
    )
    expect(() =>
      parseManagedClientBrief({ ...head, schemaVersion: 1 })
    ).toThrow()
    expect(() =>
      parseManagedClientBriefSubmission({
        ...submission,
        snapshotHash: `sha256:${"f".repeat(64)}`,
      })
    ).toThrow()
    expect(submission.snapshot.copy).toEqual(requirementsCopyEvidence)
  })
  it("amendment creates a distinct revision without rewriting prior bytes", () => {
    const first = requirementsSubmission(),
      before = JSON.stringify(first.submission),
      second = requirementsSubmission(requirementsAmendment(first.head))
    expect(second.submission.revision).toBe(2)
    expect(second.submission.snapshot.predecessorSubmissionId).toBe(
      first.submission._id
    )
    expect(JSON.stringify(first.submission)).toBe(before)
  })
})
describe("P5F future handoff contracts", () => {
  const bindingInput = () => {
    const { head, submission } = requirementsSubmission()
    return {
      head,
      submission,
      binding: head.binding,
      definitionHash: head.requirementsDefinitionSnapshotHash,
      definitions: head.requirementsDefinitionSnapshot,
      checkoutEligible: true,
      policyAvailable: true,
      attachmentPurposeAvailable: false,
    }
  }
  it("binds exact submitted requirements and denies an active amendment", () => {
    const input = bindingInput(),
      bound = buildRequirementsPaymentBinding(input)
    expect(bound.submissionId).toBe(input.submission._id)
    expect(bound.requirementsReadiness).toBe("SUBMITTED_READY")
    expect(() =>
      buildRequirementsPaymentBinding({
        ...input,
        head: requirementsAmendment(input.head),
      })
    ).toThrow("STATE_CONFLICT")
    expect(() =>
      buildRequirementsPaymentBinding({
        ...input,
        head: null,
        submission: null,
      })
    ).toThrow("STATE_CONFLICT")
  })
  it("no requirements and optional-only never need artificial records", () => {
    const input = bindingInput()
    for (const definitions of [
      [],
      input.definitions.definitions.map((d) => ({ ...d, required: false })),
    ]) {
      const source = {
        ...input.definitions,
        sourceKind: "publication_brief_artifact_v1" as const,
        definitions: definitions.map((d, i) => ({
          ...d,
          sourceKind: "publication_brief_artifact_v1" as const,
          definitionKey: `field-${i}`,
          sourceKey: `field-${i}`,
          labels: { en: d.prompt, ar: d.prompt },
        })),
      }
      const bound = buildRequirementsPaymentBinding({
        ...input,
        definitions: source,
        definitionHash: hashCanonicalJson(source),
        head: null,
        submission: null,
        policyAvailable: false,
      })
      expect(bound.requirementsReadiness).toBe("NOT_REQUIRED")
      expect(bound.briefId).toBeNull()
    }
  })
  const states: AuthoritativePaymentState[] = [
    "NO_ATTEMPT",
    "NON_TERMINAL_ATTEMPT",
    "OUTCOME_UNCERTAIN",
    "AUTHORITATIVE_NON_CAPTURE_TERMINAL",
    "CAPTURED",
  ]
  states.forEach((state) =>
    it(`authoritative payment mutation guard ${state}`, () => {
      if (
        state === "NO_ATTEMPT" ||
        state === "AUTHORITATIVE_NON_CAPTURE_TERMINAL"
      )
        expect(() => guardRequirementsMutation(state)).not.toThrow()
      else
        expect(() => guardRequirementsMutation(state)).toThrow(
          "PAYMENT_STATE_LOCKED"
        )
    })
  )
  for (const browserSignal of [
    "browser_cancel",
    "network_timeout",
    "local_expiry",
    "?payment=cancelled",
    "mobile_return",
  ])
    it(`browser signal cannot unlock ${browserSignal}`, () =>
      expect(() =>
        guardRequirementsMutation(browserSignal as AuthoritativePaymentState)
      ).toThrow("PAYMENT_STATE_LOCKED"))
  it("requires exact captured checkout and active engagement reference", () => {
    const i = bindingInput(),
      requirements = buildRequirementsPaymentBinding(i),
      engagement = {
        state: "ACTIVE" as const,
        engagementId: randomUUID(),
        clientUserId: i.binding.clientUserId,
        providerUserId: i.binding.providerUserId,
        checkoutSessionId: i.binding.checkoutSessionId,
        requirements,
      }
    const input = {
      payment: "CAPTURED" as const,
      capturedCheckoutSessionId: i.binding.checkoutSessionId,
      capturedCheckoutSnapshotHash: i.binding.checkoutSnapshotHash,
      engagement,
      submission: i.submission,
      requestingProviderUserId: i.binding.providerUserId,
    }
    expect(futureEngagementRequirementsReference(input).submissionId).toBe(
      i.submission._id
    )
    expect(() =>
      futureEngagementRequirementsReference({ ...input, payment: "NO_ATTEMPT" })
    ).toThrow()
    expect(() =>
      futureEngagementRequirementsReference({ ...input, engagement: null })
    ).toThrow()
    expect(() =>
      futureEngagementRequirementsReference({
        ...input,
        requestingProviderUserId: randomUUID(),
      })
    ).toThrow()
    expect(() =>
      futureEngagementRequirementsReference({
        ...input,
        capturedCheckoutSessionId: randomUUID(),
      })
    ).toThrow()
    expect(() =>
      futureEngagementRequirementsReference({
        ...input,
        engagement: {
          ...engagement,
          requirements: { ...requirements, submissionId: randomUUID() },
        },
      })
    ).toThrow()
  })
  it("required amendment is not ready", () => {
    const { head, submission } = requirementsSubmission()
    expect(
      projectRequirementsReadiness({
        head: { ...head, state: "DRAFT" },
        submission,
        required: true,
        complete: true,
        eligible: true,
        policy: true,
        requiredFileUnavailable: false,
        payment: "NO_ATTEMPT",
      })
    ).toBe("AMENDMENT_IN_PROGRESS")
  })
})
describe("P5F provisional retention", () => {
  const base = {
    resourceId: randomUUID(),
    retentionClass: "client-requirements-draft-v1" as const,
    lastMeaningfulMutation: new Date("2026-09-12T12:00:00Z"),
    terminalUnpaidAt: null,
    payment: "NO_ATTEMPT" as const,
    closureDates: [],
    allApplicableClosuresFinal: false,
    holds: [],
  }
  it("keeps production unavailable", () =>
    expect(resolveProductionRequirementsPolicy()).toBeNull())
  it("draft is 90 days and holds do not restart its clock", () => {
    const a = planRequirementsRetention(base),
      b = planRequirementsRetention({
        ...base,
        holds: [
          {
            resourceId: base.resourceId,
            purpose: "case-evidence",
            caseId: "case-1",
            active: true,
          },
        ],
      })
    expect(a.purgeAfter?.getTime()).toBe(
      base.lastMeaningfulMutation.getTime() + 90 * 86400000
    )
    expect(b.purgeAfter).toEqual(a.purgeAfter)
    expect(b.destructionSuspended).toBe(true)
    expect(b.backupPropagationDays).toBe(35)
  })
  it("unpaid clock waits for authoritative terminal non-capture", () => {
    const value = {
      ...base,
      retentionClass: "client-requirements-submitted-unpaid-v1" as const,
    }
    expect(planRequirementsRetention(value).purgeAfter).toBeNull()
    expect(
      planRequirementsRetention({
        ...value,
        terminalUnpaidAt: base.lastMeaningfulMutation,
        payment: "OUTCOME_UNCERTAIN",
      }).purgeAfter
    ).toBeNull()
    expect(
      planRequirementsRetention({
        ...value,
        terminalUnpaidAt: base.lastMeaningfulMutation,
      }).purgeAfter?.getTime()
    ).toBe(base.lastMeaningfulMutation.getTime() + 30 * 86400000)
  })
  it("purchased evidence clock begins after the last applicable closure", () => {
    const value = {
      ...base,
      retentionClass: "client-requirements-engagement-evidence-v1" as const,
      payment: "CAPTURED" as const,
      closureDates: [
        new Date("2028-02-29T12:00:00Z"),
        new Date("2028-02-20T12:00:00Z"),
      ],
      allApplicableClosuresFinal: true,
    }
    expect(planRequirementsRetention(value).purgeAfter?.toISOString()).toBe(
      "2030-02-28T12:00:00.000Z"
    )
    expect(
      planRequirementsRetention({ ...value, allApplicableClosuresFinal: false })
        .purgeAfter
    ).toBeNull()
  })
})
