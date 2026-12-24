import { describe, it, expect, vi, afterEach } from "vitest"
import { randomUUID } from "node:crypto"
import {
  normalizePublicationDefinition,
  assertSafeDefinitions,
  definitionHash,
  validateRequirementAnswers,
} from "@/lib/domain/services/requirements/definitions"
import {
  parseManagedClientBrief,
  parseManagedClientBriefSubmission,
  requirementsCopyEvidence,
  REQUIREMENTS_COPY_EVIDENCE_HISTORY,
} from "@/lib/domain/services/requirements/persistence"
import {
  requirementsHead,
  requirementsSubmission,
} from "@/tests/helpers/requirements-fixtures"
import {
  buildRequirementsPaymentBinding,
  futureEngagementRequirementsReference,
} from "@/lib/domain/services/requirements/handoff"
import { planRequirementsRetention } from "@/lib/domain/services/requirements/retention"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { validateRequirementsAttachment } from "@/lib/domain/services/requirements/attachments"
import { getUploadPurposePolicy } from "@/lib/uploads/policy"
import { getUploadRetentionPolicy } from "@/lib/uploads/retention"
import {
  newRequirementsCommand,
  restoreRequirementsCommand,
  executeRequirements,
} from "@/features/checkout/requirements/requirements-api-client"
import type { RequirementsDefinitionSnapshot } from "@/lib/contracts/services/managed-requirements-v2"

function typed(
  inputType: string,
  constraints: Record<string, unknown>,
  required = true
): RequirementsDefinitionSnapshot {
  const definition = normalizePublicationDefinition(
    {
      definitionKey: "field",
      inputType,
      constraints,
      ...(inputType === "file"
        ? { uploadPurpose: "client_brief_attachment" }
        : {}),
      ...(["single-select", "multi-select"].includes(inputType)
        ? {
            localizedOptions: [
              { key: "one", labels: { en: "One", ar: "واحد" } },
              { key: "two", labels: { en: "Two", ar: "اثنان" } },
            ],
          }
        : {}),
    },
    {
      key: "field",
      required,
      labels: { en: "Project detail", ar: "تفاصيل المشروع" },
    },
    0
  )
  return {
    contractVersion: "managed-requirements-definition-v1",
    sourceKind: "publication_brief_artifact_v1",
    sourceRef: {
      id: "pinned-artifact",
      version: "1.0.0",
      digest: `sha256:${"a".repeat(64)}`,
    },
    definitions: [definition],
  }
}
const answer = (value: unknown) => [{ definitionKey: "field", value }]
describe("typed frozen requirements constraints", () => {
  it("normalizes authoritative text and newline list bounds", () => {
    const s = typed("bullets", { maxItems: 2, itemMaxLength: 12 })
    assertSafeDefinitions(s)
    expect(
      validateRequirementAnswers(
        answer({ kind: "text", value: "First\nSecond" }),
        s,
        true
      )
    ).toHaveLength(1)
    expect(() =>
      validateRequirementAnswers(
        answer({ kind: "text", value: "One\nTwo\nThree" }),
        s
      )
    ).toThrow()
  })
  it("ordinary URLs remain inert text", () => {
    const s = typed("links", {
        maxItems: 2,
        itemMaxLength: 2048,
        fetchBehavior: "NEVER_FETCH",
      }),
      fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    expect(
      validateRequirementAnswers(
        answer({ kind: "text", value: "https://example.test/reference" }),
        s,
        true
      )
    ).toHaveLength(1)
    expect(fetch).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
  it("rejects any fetchable-link artifact", () =>
    expect(() =>
      typed("links", {
        maxItems: 2,
        itemMaxLength: 2048,
        fetchBehavior: "FETCH",
      })
    ).toThrow())
  it("preserves false and zero as real answers", () => {
    expect(
      validateRequirementAnswers(
        answer({ kind: "boolean", value: false }),
        typed("boolean", {}),
        true
      )
    ).toHaveLength(1)
    expect(
      validateRequirementAnswers(
        answer({ kind: "integer", value: "0" }),
        typed("integer", { minimumInteger: -2, maximumInteger: 2 }),
        true
      )
    ).toHaveLength(1)
  })
  it("integer bounds reject floats, exponent, unsafe shape, out-of-range and recognizable card", () => {
    const s = typed("integer", {
      minimumInteger: 0,
      maximumInteger: "9999999999999999999",
    })
    for (const value of ["1.5", "1e3", "01", "-1", "4111111111111111"])
      expect(() =>
        validateRequirementAnswers(answer({ kind: "integer", value }), s, true)
      ).toThrow()
  })
  it("single and multi enforce exact unique option keys", () => {
    const s = typed("single-select", {}),
      m = typed("multi-select", { minSelections: 1, maxSelections: 2 })
    expect(
      validateRequirementAnswers(
        answer({ kind: "single", optionKey: "one" }),
        s,
        true
      )
    ).toHaveLength(1)
    expect(
      validateRequirementAnswers(
        answer({ kind: "multi", optionKeys: ["two", "one"] }),
        m,
        true
      )
    ).toHaveLength(1)
    for (const optionKeys of [
      [],
      ["foreign"],
      ["one", "one"],
      ["one", "two", "three"],
    ])
      expect(() =>
        validateRequirementAnswers(
          answer({ kind: "multi", optionKeys }),
          m,
          true
        )
      ).toThrow()
  })
  for (const [type, constraints] of [
    ["text", { minLength: 5, maxLength: 2 }],
    ["integer", { minimumInteger: 3, maximumInteger: 2 }],
    ["multi-select", { minSelections: 3, maxSelections: 1 }],
  ] as const)
    it(`rejects impossible ${type} constraint range`, () =>
      expect(() => assertSafeDefinitions(typed(type, constraints))).toThrow())
  it("required file blocks and optional file can be omitted", () => {
    const s = typed("file", { maxFiles: 2, maxBytesPerFile: 1024 })
    assertSafeDefinitions(s)
    expect(() => validateRequirementAnswers([], s, true)).toThrow()
    expect(
      validateRequirementAnswers(
        [],
        typed("file", { maxFiles: 2, maxBytesPerFile: 1024 }, false),
        true
      )
    ).toEqual([])
  })
  it("rejects wrong kind, duplicate definitions and mixed source kinds", () => {
    const s = typed("text", { minLength: 0, maxLength: 200 })
    expect(() =>
      validateRequirementAnswers(answer({ kind: "boolean", value: true }), s)
    ).toThrow()
    expect(() =>
      assertSafeDefinitions({
        ...s,
        definitions: [s.definitions[0], s.definitions[0]],
      })
    ).toThrow()
    expect(() =>
      assertSafeDefinitions({
        ...s,
        definitions: [
          { ...s.definitions[0], sourceKind: "custom_offer_text_v1" },
        ],
      })
    ).toThrow()
  })
})
describe("persisted evidence adversarial boundaries", () => {
  it("enforces binding source shape, copy evidence and lifecycle", () => {
    const h = requirementsHead()
    for (const changed of [
      { ...h, binding: { ...h.binding, checkoutSourceKind: "publication" } },
      { ...h, collectionNoticeDigest: `sha256:${"f".repeat(64)}` },
      { ...h, purgeAfter: null },
      { ...h, retentionClass: "client-requirements-submitted-unpaid-v1" },
    ])
      expect(() => parseManagedClientBrief(changed)).toThrow()
  })
  it("keeps accepted v1 copy evidence in an immutable history", () => {
    expect(REQUIREMENTS_COPY_EVIDENCE_HISTORY).toContain(
      requirementsCopyEvidence
    )
    expect(Object.isFrozen(REQUIREMENTS_COPY_EVIDENCE_HISTORY)).toBe(true)
    expect(
      parseManagedClientBriefSubmission(requirementsSubmission().submission)
        .snapshot.copy
    ).toEqual(REQUIREMENTS_COPY_EVIDENCE_HISTORY[0])
  })
  it("rejects conflicting source ID, predecessor, actors, declaration and timestamps even with rehashed snapshot", () => {
    const { submission } = requirementsSubmission()
    for (const patch of [
      { actorUserId: randomUUID() },
      { predecessorSubmissionId: randomUUID() },
      { submittedAt: "2020-01-01T00:00:00.000Z" },
      {
        copy: {
          ...submission.snapshot.copy,
          submissionDeclarationDigest: `sha256:${"f".repeat(64)}`,
        },
      },
      {
        requirementsDefinitionSnapshot: {
          ...submission.snapshot.requirementsDefinitionSnapshot,
          sourceRef: {
            ...submission.snapshot.requirementsDefinitionSnapshot.sourceRef,
            id: randomUUID(),
          },
        },
      },
    ]) {
      const snapshot = { ...submission.snapshot, ...patch }
      expect(() =>
        parseManagedClientBriefSubmission({
          ...submission,
          snapshot,
          snapshotHash: hashCanonicalJson(snapshot),
        })
      ).toThrow()
    }
  })
  it("handoff rejects changed definition bytes despite caller supplied expected hash", () => {
    const { head, submission } = requirementsSubmission()
    expect(() =>
      buildRequirementsPaymentBinding({
        binding: head.binding,
        definitions: {
          ...head.requirementsDefinitionSnapshot,
          definitions: [],
        },
        definitionHash: head.requirementsDefinitionSnapshotHash,
        head,
        submission,
        checkoutEligible: true,
        policyAvailable: true,
        attachmentPurposeAvailable: false,
      })
    ).toThrow()
  })
  it("selected optional uploads remain unavailable even with caller capability flag", () => {
    const { head, submission } = requirementsSubmission(),
      definitions = typed(
        "file",
        { maxFiles: 2, maxBytesPerFile: 1024 },
        false
      ),
      binding = {
        ...head.binding,
        checkoutSourceKind: "publication" as const,
        checkoutSchemaVersion: 2 as const,
        offerId: null,
        offerRevision: null,
        conversationId: null,
      },
      answers = [
        {
          definitionKey: "field",
          value: { kind: "upload_ids" as const, uploadIds: [randomUUID()] },
        },
      ],
      hash = definitionHash(definitions),
      snapshot = {
        ...submission.snapshot,
        binding,
        answers,
        requirementsDefinitionSnapshot: definitions,
        requirementsDefinitionSnapshotHash: hash,
      },
      s = {
        ...submission,
        snapshot,
        snapshotHash: hashCanonicalJson(snapshot),
      },
      h = {
        ...head,
        binding,
        answers,
        requirementsDefinitionSnapshot: definitions,
        requirementsDefinitionSnapshotHash: hash,
        latestSubmissionSnapshotHash: s.snapshotHash,
      }
    expect(() =>
      buildRequirementsPaymentBinding({
        binding,
        definitions,
        definitionHash: hash,
        head: h,
        submission: s,
        checkoutEligible: true,
        policyAvailable: true,
        attachmentPurposeAvailable: true,
        useOptionalSubmission: true,
      })
    ).toThrow("ATTACHMENT_PURPOSE_UNAVAILABLE")
  })
  it("future disclosure rejects a prohibited immutable prompt", () => {
    const { submission } = requirementsSubmission(),
      definitions = {
        ...submission.snapshot.requirementsDefinitionSnapshot,
        definitions:
          submission.snapshot.requirementsDefinitionSnapshot.definitions.map(
            (d) => ({ ...d, prompt: "Tell me your password" })
          ),
      },
      snapshot = {
        ...submission.snapshot,
        requirementsDefinitionSnapshot: definitions,
        requirementsDefinitionSnapshotHash: definitionHash(definitions),
      },
      s = { ...submission, snapshot, snapshotHash: hashCanonicalJson(snapshot) }
    expect(() =>
      futureEngagementRequirementsReference({
        payment: "CAPTURED",
        capturedCheckoutSessionId: snapshot.binding.checkoutSessionId,
        capturedCheckoutSnapshotHash: snapshot.binding.checkoutSnapshotHash,
        engagement: null,
        submission: s,
        requestingProviderUserId: snapshot.binding.providerUserId,
      })
    ).toThrow("PROHIBITED_REQUIREMENT")
  })
  it("captured or unresolved payment never permits draft destruction", () => {
    for (const payment of [
      "CAPTURED",
      "NON_TERMINAL_ATTEMPT",
      "OUTCOME_UNCERTAIN",
    ] as const)
      expect(
        planRequirementsRetention({
          resourceId: randomUUID(),
          retentionClass: "client-requirements-draft-v1",
          lastMeaningfulMutation: new Date(),
          terminalUnpaidAt: null,
          payment,
          closureDates: [],
          allApplicableClosuresFinal: false,
          holds: [],
        }).purgeAfter
      ).toBeNull()
  })
  it("production attachments fail closed before inspecting any upload", () => {
    expect(getUploadPurposePolicy("client_brief_attachment")).toBeNull()
    expect(getUploadRetentionPolicy("client_brief_attachment")).toBeNull()
    expect(() =>
      validateRequirementsAttachment({
        purposePolicy: null,
        retentionPolicy: null,
      } as never)
    ).toThrow("ATTACHMENT_PURPOSE_UNAVAILABLE")
  })
})
describe("bounded explicit browser command recovery", () => {
  it("enforces UTF-8 request bytes for Arabic before session persistence", () => {
    const answers = Array.from({ length: 4 }, (_, i) => ({
      definitionKey: `field-${i}`,
      value: { kind: "text", value: "ع".repeat(18000) },
    }))
    expect(() =>
      newRequirementsCommand("save", randomUUID(), randomUUID(), {
        expectedVersion: 1,
        answers,
      })
    ).toThrow()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  it("restores exact submit bytes/key only for its checkout", () => {
    const id = randomUUID(),
      cmd = newRequirementsCommand("submit", randomUUID(), id, {
        expectedVersion: 3,
        expectedNoticeVersion: "v1",
        expectedDeclarationVersion: "v1",
      })
    expect(restoreRequirementsCommand(JSON.stringify(cmd), id)).toEqual(cmd)
    expect(
      restoreRequirementsCommand(JSON.stringify(cmd), randomUUID())
    ).toBeNull()
    expect(restoreRequirementsCommand("bad", id)).toBeNull()
    expect(restoreRequirementsCommand("x".repeat(140001), id)).toBeNull()
  })
  it("blocks recognized secrets before a browser command can be persisted", () => {
    expect(() =>
      newRequirementsCommand("save", randomUUID(), randomUUID(), {
        expectedVersion: 1,
        answers: answer({
          kind: "text",
          value: "API_TOKEN=synthetic-only-value",
        }),
      })
    ).toThrow("PROHIBITED_CONTENT")
  })
  it("refuses injected command fields, extra answers and changed body shape", () => {
    const id = randomUUID(),
      cmd = newRequirementsCommand("amend", randomUUID(), id, {
        expectedVersion: 3,
      })
    expect(
      restoreRequirementsCommand(
        JSON.stringify({ ...cmd, providerUserId: randomUUID() }),
        id
      )
    ).toBeNull()
    expect(
      restoreRequirementsCommand(
        JSON.stringify({
          ...cmd,
          body: '{"expectedVersion":3,"consent":true}',
        }),
        id
      )
    ).toBeNull()
  })
  it("does not manufacture certainty for a failed network request", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")))
    const r = await executeRequirements(
      newRequirementsCommand("withdraw", randomUUID(), randomUUID(), {
        expectedVersion: 3,
      })
    )
    expect(r).toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
      uncertain: true,
    })
  })
})
