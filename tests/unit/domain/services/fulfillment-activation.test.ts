// @vitest-environment node
import { describe, expect, it } from "vitest"
import { buildServiceEngagementActivationInput } from "@/lib/domain/services/fulfillment/activation-input"
import {
  customOfferDefinitions,
  definitionHash,
} from "@/lib/domain/services/requirements/definitions"
import {
  requirementsHead,
  requirementsSubmission,
} from "@/tests/helpers/requirements-fixtures"
import {
  legacyOfferCheckout,
  fulfillmentCheckout,
  P5G_NOW,
} from "@/tests/helpers/p5g-fulfillment-fixtures"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { SERVICE_FULFILLMENT_MODES } from "@/lib/contracts/services/service-fulfillment-v1"

const authority = {
  policyAvailable: true,
  sourceCurrent: true,
  providerAvailable: true,
}
function offerInput() {
  const checkout = legacyOfferCheckout(),
    b = checkout.snapshot.binding
  const definitions = customOfferDefinitions({
    offerId: checkout.offerId,
    revision: checkout.revision,
    hash: checkout.snapshotHash,
    requirements: checkout.snapshot.terms.requirements,
  })
  const h = requirementsHead(P5G_NOW)
  const { head, submission } = requirementsSubmission(
    {
      ...h,
      buyerUserId: b.clientUserId,
      serviceId: b.serviceId,
      binding: {
        ...h.binding,
        checkoutSessionId: checkout.sessionId,
        checkoutSnapshotHash: checkout.snapshotHash,
        clientUserId: b.clientUserId,
        providerUserId: b.providerUserId,
        serviceId: b.serviceId,
        publicationId: b.publicationId,
        publicationRevision: b.publicationRevision,
        publicationSnapshotHash: b.publicationHash,
        offerId: checkout.offerId,
        offerRevision: checkout.revision,
        conversationId: checkout.conversationId,
      },
      requirementsDefinitionSnapshot: definitions,
      requirementsDefinitionSnapshotHash: definitionHash(definitions),
    },
    definitions.definitions.map((d) => ({
      definitionKey: d.definitionKey,
      value: { kind: "text", value: "Public project goals" },
    }))
  )
  return {
    checkout,
    now: P5G_NOW,
    authority,
    requirements: {
      definitions,
      definitionHash: definitionHash(definitions),
      head,
      submission,
      policyAvailable: true,
      attachmentPurposeAvailable: false,
    },
  }
}
describe("P5G future activation input", () => {
  it("uses the exact P5D and P5F immutable references without changing their hashes or exposing answers", () => {
    const input = offerInput(),
      before = hashCanonicalJson(input.requirements.submission.snapshot)
    const result = buildServiceEngagementActivationInput(input)
    expect(result.checkout.snapshotHash).toBe(input.checkout.snapshotHash)
    expect(result.requirements.submissionSnapshotHash).toBe(before)
    expect(result.requirements.requirementsReadiness).toBe("SUBMITTED_READY")
    expect(result.commercialSource.kind).toBe("custom_offer")
    expect(result.requiredFutureChecks).toContain("backend_confirmed_capture")
    expect(JSON.stringify(result)).not.toContain("Public project goals")
    expect(Object.isFrozen(result.requirements)).toBe(true)
    expect(hashCanonicalJson(input.requirements.submission.snapshot)).toBe(
      before
    )
  })
  it("supports NOT_REQUIRED on a new publication snapshot without a synthetic submission", () => {
    const { record } = fulfillmentCheckout()
    if (record.snapshot.schemaVersion !== 3)
      throw new Error("Expected new snapshot")
    const snapshot = {
      ...record.snapshot,
      terms: { ...record.snapshot.terms, requirements: [] },
    }
    const ref = snapshot.provenance.releaseSet.briefSchema
    const definitions = {
      contractVersion: "managed-requirements-definition-v1" as const,
      sourceKind: "publication_brief_artifact_v1" as const,
      sourceRef: {
        id: ref.id,
        version: ref.version,
        digest: `sha256:${ref.artifactSha256}`,
      },
      definitions: [],
    }
    const result = buildServiceEngagementActivationInput({
      checkout: {
        ...record,
        snapshot,
        snapshotHash: hashCanonicalJson(snapshot),
      },
      now: P5G_NOW,
      authority,
      requirements: {
        definitions,
        definitionHash: definitionHash(definitions),
        head: null,
        submission: null,
        policyAvailable: false,
        attachmentPurposeAvailable: false,
      },
    })
    expect(result.checkout.snapshotSchemaVersion).toBe(3)
    expect(result.checkout.documentSchemaVersion).toBe(2)
    expect(result.requirements.requirementsReadiness).toBe("NOT_REQUIRED")
    expect(result.requirements.submissionId).toBeNull()
  })
  it("rejects missing required submissions, foreign definitions and forged NOT_REQUIRED", () => {
    const input = offerInput()
    expect(() =>
      buildServiceEngagementActivationInput({
        ...input,
        requirements: { ...input.requirements, head: null, submission: null },
      })
    ).toThrow()
    const definitions = { ...input.requirements.definitions, definitions: [] }
    expect(() =>
      buildServiceEngagementActivationInput({
        ...input,
        requirements: {
          ...input.requirements,
          definitions,
          definitionHash: definitionHash(definitions),
          head: null,
          submission: null,
        },
      })
    ).toThrow()
    expect(() =>
      buildServiceEngagementActivationInput({
        ...input,
        requirements: {
          ...input.requirements,
          definitionHash: `sha256:${"0".repeat(64)}`,
        },
      })
    ).toThrow()
  })
  it("rejects stale, expired, cancelled and unavailable fulfillment even with valid-looking requirements", () => {
    const input = offerInput()
    for (const flag of [
      "policyAvailable",
      "sourceCurrent",
      "providerAvailable",
    ] as const)
      expect(() =>
        buildServiceEngagementActivationInput({
          ...input,
          authority: { ...authority, [flag]: false },
        })
      ).toThrow()
    expect(() =>
      buildServiceEngagementActivationInput({
        ...input,
        now: input.checkout.expiresAt,
      })
    ).toThrow()
    for (const mode of SERVICE_FULFILLMENT_MODES.filter((m) => m !== "DIGITAL"))
      expect(() =>
        buildServiceEngagementActivationInput({
          ...input,
          checkout: legacyOfferCheckout(mode),
        })
      ).toThrow(/PREREQUISITES|FACTS/)
  })
})
