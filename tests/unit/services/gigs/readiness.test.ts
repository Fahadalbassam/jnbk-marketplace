import { describe, expect, it } from "vitest"

import { evaluateServiceGigReadiness } from "@/lib/domain/services/gigs/readiness"
import { evaluateServicePublicationReadiness } from "@/lib/domain/services/gigs/publication-readiness"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"
import {
  createTestContactPolicy,
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

function readyInput() {
  return {
    content: createValidDraftContent(),
    context: createTestValidationContext(),
    pricingPolicy: createTestPricingPolicy(),
    contactPolicy: createTestContactPolicy(),
    governedMediaEvidence: "not-required" as const,
    providerEligibility: "ALLOWED" as const,
    beneficiaryPublicationReady: "READY" as const,
    retentionPolicyVersion: "retention-test-v1",
  }
}

describe("Service Gig readiness aggregation", () => {
  it("is ready only when every explicit test dependency is resolved", () => {
    const result = evaluateServiceGigReadiness(readyInput())
    expect(result.ready).toBe(true)
    expect(result.previewReady).toBe(true)
    expect(result.blockingCodes).toEqual([])
    expect(result.normalizedContent?.selectedSkillIds).toEqual([
      "api-integration",
      "web-development",
    ])
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.normalizedContent)).toBe(true)
  })

  it.each([
    ["context", null, "RELEASE_CONTEXT_UNAVAILABLE"],
    ["pricingPolicy", null, "PRICING_POLICY_UNAVAILABLE"],
    ["contactPolicy", null, "CONTACT_POLICY_UNAVAILABLE"],
    ["providerEligibility", null, "PROVIDER_ELIGIBILITY_UNAVAILABLE"],
    ["retentionPolicyVersion", null, "RETENTION_POLICY_UNAVAILABLE"],
  ] as const)("distinguishes missing %s", (field, value, expected) => {
    const result = evaluateServiceGigReadiness({
      ...readyInput(),
      [field]: value,
    })
    expect(result.ready).toBe(false)
    expect(result.blockingCodes).toContain(expected)
    if (field === "context" || field === "pricingPolicy") {
      expect(result.previewReady).toBe(false)
    }
  })

  it("rejects candidate/unpublished releases for production", () => {
    const context = createTestValidationContext({
      environment: "production",
      releaseAccess: "published-only",
      taxonomyRelease: {
        ...createTestValidationContext().taxonomyRelease,
        status: "candidate",
      },
      gigSchemaRelease: {
        ...createTestValidationContext().gigSchemaRelease,
        status: "candidate",
      },
    })
    const result = evaluateServiceGigReadiness({
      ...readyInput(),
      context,
      pricingPolicy: createTestPricingPolicy({
        compatibleEnvironments: ["production"],
      }),
      contactPolicy: createTestContactPolicy({ approval: "approved" }),
    })
    expect(result.ready).toBe(false)
    expect(result.previewReady).toBe(false)
    expect(result.blockingCodes).toContain("RELEASE_NOT_AUTHORIZED")
  })

  it("distinguishes missing Brief context", () => {
    const result = evaluateServiceGigReadiness({
      ...readyInput(),
      context: createTestValidationContext({ briefSchemaRelease: null }),
    })
    expect(result.blockingCodes).toContain("BRIEF_CONTEXT_UNAVAILABLE")
  })

  it("binds pricing and contact policies to the exact context versions", () => {
    const missingContextPricing = evaluateServiceGigReadiness({
      ...readyInput(),
      context: createTestValidationContext({ pricingPolicyVersion: null }),
    })
    expect(missingContextPricing.ready).toBe(false)
    expect(missingContextPricing.blockingCodes).toContain(
      "PRICING_POLICY_UNAVAILABLE"
    )

    const mismatchedContact = evaluateServiceGigReadiness({
      ...readyInput(),
      contactPolicy: createTestContactPolicy({ version: "contact-test-v2" }),
    })
    expect(mismatchedContact.ready).toBe(false)
    expect(mismatchedContact.blockingCodes).toContain(
      "CONTACT_POLICY_UNAVAILABLE"
    )
  })

  it("uses the current policy for pricing while preserving independent readiness gates", () => {
    const current = {
      ...readyInput(),
      context: createTestValidationContext({
        pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      }),
      pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
      providerEligibility: null,
    }
    const result = evaluateServiceGigReadiness(current)
    expect(result.ready).toBe(false)
    expect(result.previewReady).toBe(true)
    expect(result.blockingCodes).toContain("PROVIDER_ELIGIBILITY_UNAVAILABLE")
    expect(result.blockingCodes).not.toContain("PRICING_POLICY_UNAVAILABLE")
    expect(result.policyVersions.pricing).toBe(SERVICE_PRICING_POLICY_VERSION)
    expect(result.normalizedContent?.packages[0].price).toEqual({
      amount: "1250",
      currency: "SAR",
    })

    const belowMinimum = evaluateServiceGigReadiness({
      ...current,
      providerEligibility: "ALLOWED",
      content: createValidDraftContent({
        packages: [
          {
            ...createValidDraftContent().packages[0],
            price: { amount: "9.99", currency: "SAR" },
          },
        ],
      }),
    })
    expect(belowMinimum.ready).toBe(false)
    expect(belowMinimum.previewReady).toBe(false)
    expect(belowMinimum.blockingCodes).toContain("INVALID_CONTENT")
    expect(belowMinimum.blockingCodes).not.toContain(
      "PRICING_POLICY_UNAVAILABLE"
    )
  })

  it("derives preview readiness from Overview, Scope/Pricing, and Description only", () => {
    const laterStepInvalid = evaluateServiceGigReadiness({
      ...readyInput(),
      content: createValidDraftContent({
        buyerRequirementTemplate: {
          definitionKeys: ["project-goals", "brand-assets"],
          selectedKeys: ["not-a-published-requirement"],
        },
      }),
    })

    expect(laterStepInvalid.ready).toBe(false)
    expect(laterStepInvalid.previewReady).toBe(true)
    expect(laterStepInvalid.blockingCodes).toContain("INVALID_CONTENT")
  })

  it("keeps preview fail closed when later-step issues fill the public issue cap", () => {
    const flooded = evaluateServiceGigReadiness({
      ...readyInput(),
      content: createValidDraftContent({
        title: "Contact provider-secret@example.com for website delivery",
        buyerRequirementTemplate: {
          definitionKeys: Array.from(
            { length: 100 },
            (_, index) => `unknown-requirement-${index}`
          ),
          selectedKeys: [],
        },
      }),
    })

    expect(flooded.ready).toBe(false)
    expect(flooded.previewReady).toBe(false)
    expect(flooded.issues).toHaveLength(100)
    expect(
      flooded.issues.every(
        (current) => current.code === "BUYER_REQUIREMENT_INVALID"
      )
    ).toBe(true)
  })

  it("never fabricates governed-media evidence", () => {
    const content = createValidDraftContent({ mediaUploadIds: ["upload-one"] })
    const unresolved = evaluateServiceGigReadiness({
      ...readyInput(),
      content,
      governedMediaReferences: [
        {
          uploadId: "upload-one",
          intendedPurpose: "service_media",
          displayOrder: 0,
          caption: "Website preview",
        },
      ],
      governedMediaEvidence: "unresolved",
    })
    expect(unresolved.ready).toBe(false)
    expect(unresolved.blockingCodes).toContain("MEDIA_EVIDENCE_UNAVAILABLE")

    const mismatched = evaluateServiceGigReadiness({
      ...readyInput(),
      content,
      governedMediaReferences: [
        {
          uploadId: "upload-two",
          intendedPurpose: "service_media",
          displayOrder: 0,
        },
      ],
      governedMediaEvidence: "resolved",
    })
    expect(mismatched.blockingCodes).toContain("MEDIA_REFERENCE_INVALID")

    const orphan = evaluateServiceGigReadiness({
      ...readyInput(),
      governedMediaReferences: [
        {
          uploadId: "upload-one",
          intendedPurpose: "service_media",
          displayOrder: 0,
        },
      ],
      governedMediaEvidence: "resolved",
    })
    expect(orphan.ready).toBe(false)
    expect(orphan.blockingCodes).toContain("MEDIA_REFERENCE_INVALID")

    const forged = { ...readyInput() }
    Reflect.set(forged, "governedMediaEvidence", "forged")
    const forgedResult = evaluateServiceGigReadiness(forged)
    expect(forgedResult.ready).toBe(false)
    expect(forgedResult.blockingCodes).toContain("MEDIA_EVIDENCE_UNAVAILABLE")
  })

  it("does not echo contact-bearing values in readiness issues", () => {
    const secret = "provider-secret@example.com"
    const result = evaluateServiceGigReadiness({
      ...readyInput(),
      content: createValidDraftContent({ title: `Contact ${secret}` }),
    })
    expect(result.ready).toBe(false)
    expect(JSON.stringify(result)).not.toContain(secret)
  })

  it("rejects accessors at content and governed-media boundaries without invoking them", () => {
    let getterCalls = 0
    const content = { ...createValidDraftContent() }
    Object.defineProperty(content, "title", {
      enumerable: true,
      get() {
        getterCalls += 1
        return "Attacker controlled title"
      },
    })
    const contentResult = evaluateServiceGigReadiness({
      ...readyInput(),
      content,
    })
    expect(contentResult.ready).toBe(false)
    expect(contentResult.blockingCodes).toContain("INVALID_CONTENT")

    const media = {
      uploadId: "upload-00000001",
      intendedPurpose: "service_media" as const,
      displayOrder: 0,
    }
    Object.defineProperty(media, "caption", {
      enumerable: true,
      get() {
        getterCalls += 1
        return "hidden contact"
      },
    })
    const mediaResult = evaluateServiceGigReadiness({
      ...readyInput(),
      governedMediaReferences: [media],
      governedMediaEvidence: "resolved",
    })
    expect(mediaResult.ready).toBe(false)
    expect(mediaResult.blockingCodes).toContain("MEDIA_REFERENCE_INVALID")
    expect(getterCalls).toBe(0)
  })

  it("is deterministic across repeated and concurrent calls without hidden state", async () => {
    const input = readyInput()
    const first = evaluateServiceGigReadiness(input)
    const second = evaluateServiceGigReadiness(input)
    const concurrent = await Promise.all(
      Array.from({ length: 12 }, async () => evaluateServiceGigReadiness(input))
    )
    expect(second).toEqual(first)
    expect(
      concurrent.every(
        (result) => JSON.stringify(result) === JSON.stringify(first)
      )
    ).toBe(true)
  })

  it("requires server-derived READY beneficiary authority for publication readiness", () => {
    const ready = evaluateServiceGigReadiness(readyInput())
    expect(ready.ready).toBe(true)
    expect(ready.blockingCodes).not.toContain("SETTLEMENT_BENEFICIARY_REQUIRED")

    const notReady = evaluateServiceGigReadiness({
      ...readyInput(),
      beneficiaryPublicationReady: "NOT_READY",
    })
    expect(notReady.ready).toBe(false)
    expect(notReady.blockingCodes).toContain("SETTLEMENT_BENEFICIARY_REQUIRED")
    expect(
      notReady.issues.some(
        (issue) => issue.code === "SETTLEMENT_BENEFICIARY_REQUIRED"
      )
    ).toBe(true)

    const unknown = evaluateServiceGigReadiness({
      ...readyInput(),
      beneficiaryPublicationReady: "UNKNOWN",
    })
    expect(unknown.ready).toBe(false)
    expect(unknown.blockingCodes).toContain(
      "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE"
    )
    expect(unknown.blockingCodes).not.toContain(
      "SETTLEMENT_BENEFICIARY_REQUIRED"
    )

    const missing = evaluateServiceGigReadiness({
      ...readyInput(),
      beneficiaryPublicationReady: null,
    })
    expect(missing.ready).toBe(false)
    expect(missing.blockingCodes).toContain(
      "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE"
    )

    const forgedInput = { ...readyInput() }
    Reflect.set(forgedInput, "beneficiaryPublicationReady", "CLIENT_READY")
    const forged = evaluateServiceGigReadiness(forgedInput)
    expect(forged.ready).toBe(false)
    expect(forged.blockingCodes).toContain(
      "SETTLEMENT_BENEFICIARY_AUTHORITY_UNAVAILABLE"
    )
    expect(forged.blockingCodes).not.toContain(
      "SETTLEMENT_BENEFICIARY_REQUIRED"
    )
  })

  it("appends beneficiary blockers deterministically after existing blockers", () => {
    const input = {
      ...readyInput(),
      providerEligibility: "UNKNOWN" as const,
      retentionPolicyVersion: null,
      beneficiaryPublicationReady: "NOT_READY" as const,
    }
    const expected = [
      "PROVIDER_ELIGIBILITY_UNAVAILABLE",
      "RETENTION_POLICY_UNAVAILABLE",
      "SETTLEMENT_BENEFICIARY_REQUIRED",
    ]
    expect(evaluateServiceGigReadiness(input).blockingCodes).toEqual(expected)
    expect(evaluateServiceGigReadiness(input).blockingCodes).toEqual(expected)
  })

  it("keeps preview readiness independent of beneficiary publication readiness", () => {
    const preview = evaluateServiceGigReadiness({
      ...readyInput(),
      beneficiaryPublicationReady: "NOT_READY",
    })
    expect(preview.ready).toBe(false)
    expect(preview.previewReady).toBe(true)
  })

  it("does not treat stored advisory readiness as publication authority", () => {
    const inputWithStoredReady = {
      ...readyInput(),
      beneficiaryPublicationReady: "NOT_READY",
      storedReadiness: { ready: true, evaluatedAt: "2026-08-01T00:00:00.000Z" },
    }
    const storedReadyOutcome = evaluateServiceGigReadiness(
      inputWithStoredReady as Parameters<typeof evaluateServiceGigReadiness>[0]
    )
    expect(storedReadyOutcome.ready).toBe(false)
    expect(storedReadyOutcome.previewReady).toBe(true)
    expect(
      evaluateServiceGigReadiness({
        ...readyInput(),
        beneficiaryPublicationReady: "READY",
      }).ready
    ).toBe(true)
  })
})

describe("Service publication readiness hard-off foundation", () => {
  it("returns a bounded hard-off result when no active pointer exists", () => {
    expect(
      evaluateServicePublicationReadiness({
        activePublicationId: null,
        publication: null,
        publicBindings: [],
        currentMedia: [],
      })
    ).toEqual({
      evaluatorVersion: "service-publication-readiness-v1",
      ready: false,
      runtimeState: "HARD_OFF",
      diagnosticState: "INVALID",
      mediaState: "INVALID",
      blockingCodes: [
        "PUBLICATION_RUNTIME_HARD_OFF",
        "ACTIVE_PUBLICATION_POINTER_MISSING",
      ],
    })
  })

  it("rejects stored/client readiness authority and accessors without invoking them", () => {
    const forged = {
      activePublicationId: null,
      publication: null,
      publicBindings: [],
      currentMedia: [],
      ready: true,
    }
    const forgedOutcome = evaluateServicePublicationReadiness(forged)
    expect(forgedOutcome.ready).toBe(false)
    expect(forgedOutcome.blockingCodes).toContain(
      "PUBLICATION_READINESS_INPUT_INVALID"
    )

    let getterCalls = 0
    const accessor = {
      activePublicationId: null,
      publication: null,
      publicBindings: [],
      currentMedia: [],
    }
    Object.defineProperty(accessor, "publication", {
      enumerable: true,
      get() {
        getterCalls += 1
        return { ready: true }
      },
    })
    const accessorOutcome = evaluateServicePublicationReadiness(accessor)
    expect(accessorOutcome.ready).toBe(false)
    expect(accessorOutcome.blockingCodes).toContain(
      "PUBLICATION_READINESS_INPUT_INVALID"
    )
    expect(getterCalls).toBe(0)
  })
})
