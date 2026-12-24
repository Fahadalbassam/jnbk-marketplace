/**
 * @vitest-environment node
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import briefJson from "@/data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json"
import expansionJson from "@/data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json"
import b2bManifestJson from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
import legacyBriefJson from "@/data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json"
import gigJson from "@/data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json"
import legacyGigJson from "@/data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import {
  validateServiceVnx1CBriefCandidate,
  type ServiceVnx1CBriefValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-brief-validation"
import type {
  ServiceVnx1CBriefFieldSpec,
  ServiceVnx1CBuyerRequirementTemplate,
  ServiceVnx1CPlannedBriefField,
} from "@/lib/taxonomy/data/service-vnx1-c-types"
import type { ServiceVnx1CGigValidationSources } from "@/lib/taxonomy/data/service-vnx1-c-gig-validation"
import {
  ServiceVnx1CValidationError,
  type ServiceVnx1CExpansionValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-validation"

const BRIEF_PATH =
  "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json"

const PATHS = {
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  b2bManifest:
    "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json",
  legacyGig:
    "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
  legacyBrief:
    "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
  gig: "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
} as const

const sha256 = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex")

const expansionSources: ServiceVnx1CExpansionValidationSources = {
  structure: structureJson,
  vocabulary: vocabularyJson,
  migration: migrationJson,
  b2bManifest: b2bManifestJson,
  legacyGig: legacyGigJson,
  legacyBrief: legacyBriefJson,
  actualSha256: {
    structure: sha256(PATHS.structure),
    vocabulary: sha256(PATHS.vocabulary),
    migration: sha256(PATHS.migration),
    b2bManifest: sha256(PATHS.b2bManifest),
    legacyGig: sha256(PATHS.legacyGig),
    legacyBrief: sha256(PATHS.legacyBrief),
  },
}

const gigSources: ServiceVnx1CGigValidationSources = {
  expansion: expansionJson,
  expansionSources,
  actualExpansionSha256: sha256(PATHS.expansion),
}

const sources: ServiceVnx1CBriefValidationSources = {
  gig: gigJson,
  gigSources,
  actualGigSha256: sha256(PATHS.gig),
}

const clone = <T>(value: T): T => structuredClone(value)

function expectRejected(value: unknown, message?: RegExp): void {
  const validate = (): void => {
    validateServiceVnx1CBriefCandidate(value, sources)
  }
  expect(validate).toThrow(ServiceVnx1CValidationError)
  if (message) expect(validate).toThrow(message)
}

describe("VNX1-C private Gig-bound Client Brief schema candidate", () => {
  it("validates exact identity, pins, 136-category coverage, and recalculated summary", () => {
    const candidate = validateServiceVnx1CBriefCandidate(briefJson, sources)

    expect(candidate.release).toMatchObject({
      id: "service-brief-schema-vnext-candidate-2026-08-10",
      version: "0.2.0-candidate.1",
      status: "candidate",
      briefKind: "GIG_BOUND_PRIVATE_CLIENT_BRIEF",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(Object.keys(candidate.categoryBriefSpecs)).toHaveLength(136)
    expect(Object.keys(candidate.fieldDefinitions)).toHaveLength(129)
    expect(Object.keys(candidate.buyerRequirementTemplates)).toHaveLength(136)
    expect(candidate.summary).toEqual({
      categoryBriefSpecCount: 136,
      fieldDefinitionCount: 129,
      materializedFieldReferenceCount: 1793,
      requiredFieldReferenceCount: 1057,
      optionalFieldReferenceCount: 736,
      categorySpecificFieldReferenceCount: 841,
      inputTypeDefinitionCounts: {
        bullets: 11,
        file: 11,
        links: 3,
        text: 25,
        textarea: 79,
      },
      inputTypeReferenceCounts: {
        bullets: 501,
        file: 101,
        links: 150,
        text: 344,
        textarea: 697,
      },
      fileFieldReferenceCount: 101,
      governedUploadReferenceCount: 101,
      linkFieldReferenceCount: 150,
      buyerRequirementTemplateCount: 136,
      buyerRequirementDefinitionReferenceCount: 1793,
      buyerRequirementSelectedReferenceCount: 1793,
      buyerRequirementMandatoryReferenceCount: 1057,
      safetyReviewLeafCount: 42,
      credentialPolicyLeafCount: 27,
      arabicReviewFieldCount: 129,
      arabicOwnerApprovedFieldCount: 0,
      marketplaceCompatibilityActiveFieldCount: 0,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(sources.actualGigSha256).toBe(
      "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80"
    )
  })

  it("preserves the exact ClientBrief answer-kind bridge and excludes marketplace Brief behavior", () => {
    expect(briefJson.answerKindMapping).toEqual({
      text: "text",
      textarea: "text",
      bullets: "text",
      links: "text",
      "single-select": "single",
      "multi-select": "multi",
      file: "upload_ids",
    })
    expect(briefJson.linkPolicy).toEqual({
      representation: "TEXT_ANSWER_ONLY",
      fetchBehavior: "NEVER_FETCH",
    })
    expect(briefJson.marketplaceBriefCompatibility).toEqual({
      status: "DEFERRED_NON_RUNTIME",
      excludedLegacyTopLevelKeys: [
        "publishFields",
        "conditionalFields",
        "visibilityRules",
      ],
      activeCompatibilityFieldCount: 0,
      consumedByClientBriefResolution: false,
    })
    expect(briefJson).not.toHaveProperty("publishFields")
    expect(briefJson).not.toHaveProperty("conditionalFields")
    expect(briefJson).not.toHaveProperty("visibilityRules")
    expect(briefJson.gigBinding).toMatchObject({
      storesAnswersInGigSchema: false,
      publicationSnapshotPolicy: "RELEASE_ID_AND_SHA256",
    })
  })

  it("keeps every field bilingual, bounded, review-gated, and data-minimized", () => {
    const definitions = Object.values(
      briefJson.fieldDefinitions
    ) as unknown as readonly ServiceVnx1CPlannedBriefField[]
    const forbidden = new Set([
      "phone-number",
      "email-address",
      "whatsapp",
      "external-payment",
      "iban",
      "bank-account",
      "password",
      "credentials",
      "secret",
      "identity-document",
      "exact-health-diagnosis",
      "raw-r2-key",
      "storage-key",
    ])
    for (const field of definitions) {
      expect(field.labels.en.length).toBeGreaterThan(0)
      expect(field.labels.ar.length).toBeGreaterThan(0)
      expect(field.helpTextLocalized.en.length).toBeGreaterThan(0)
      expect(field.helpTextLocalized.ar.length).toBeGreaterThan(0)
      expect(field.translationReviewRequired).toBe(true)
      expect(forbidden.has(field.key)).toBe(false)
      if (field.inputType === "file") {
        expect(field.uploadPurpose).toBe("client_brief_attachment")
      }
      if (field.inputType === "links") {
        expect(field.constraints.fetchBehavior).toBe("NEVER_FETCH")
      }
    }
    for (const fields of Object.values(briefJson.categoryBriefSpecs)) {
      for (const field of fields) {
        if (field.inputType === "file") expect(field.required).toBe(false)
      }
    }
  })

  it("proves intentional domain-specific flows for the required review clusters", () => {
    const specs = briefJson.categoryBriefSpecs as unknown as Record<
      string,
      readonly ServiceVnx1CBriefFieldSpec[]
    >
    const expectedCategoryFields: Readonly<Record<string, readonly string[]>> = {
      "architecture-engineering.interior-design": [
        "space-or-project-type",
        "dimensions-or-area",
        "existing-plans",
        "style-direction",
        "built-deliverable-needs",
      ],
      "photography.event-photography": [
        "shoot-type",
        "broad-location-context",
        "date-window",
        "subject-count-brief",
        "photo-usage-context",
      ],
      "data.ai-agents-automation": [
        "problem-statement",
        "data-readiness",
        "data-sensitivity",
        "integration-deployment-needs",
        "evaluation-goals",
      ],
      "admin-customer-support.customer-support-services": [
        "task-scope",
        "support-channel-context",
        "expected-volume-context",
        "existing-systems-context",
        "language-context",
      ],
      "finance-accounting.tax-vat-services": [
        "finance-service-scope",
        "reporting-period",
        "record-availability",
        "finance-software-context",
        "finance-deliverable",
      ],
      "tutoring-education.coding-instruction": [
        "subject-level-context",
        "learning-goals",
        "current-knowledge",
        "schedule-context",
        "voluntary-accessibility-context",
      ],
      "local-services.cleaning-services": [
        "broad-service-area",
        "delivery-mode-context",
        "availability-window",
        "safety-boundaries",
        "property-task-without-address",
      ],
    }
    for (const [leafKey, expectedKeys] of Object.entries(expectedCategoryFields)) {
      const actualKeys = specs[leafKey].map((field) => field.sectionKey)
      for (const expectedKey of expectedKeys) {
        expect(actualKeys, `${leafKey}:${expectedKey}`).toContain(expectedKey)
      }
    }
  })

  it("binds every Gig category to exact available, selected, and mandatory section keys", () => {
    const specs = briefJson.categoryBriefSpecs as unknown as Record<
      string,
      readonly ServiceVnx1CBriefFieldSpec[]
    >
    const templates = briefJson.buyerRequirementTemplates as unknown as Record<
      string,
      ServiceVnx1CBuyerRequirementTemplate
    >
    expect(Object.keys(templates)).toEqual(Object.keys(gigJson.categorySpecs))
    for (const [leafKey, template] of Object.entries(templates)) {
      const sectionKeys = specs[leafKey].map((field) => field.sectionKey)
      const requiredKeys = specs[leafKey]
        .filter((field) => field.required)
        .map((field) => field.sectionKey)
      expect(template.definitionKeys).toEqual(sectionKeys)
      expect(template.selectedKeys).toEqual(sectionKeys)
      expect(template.mandatoryKeys).toEqual(requiredKeys)
    }
  })

  it("creates a complete Arabic owner-review dictionary without claiming approval", () => {
    expect(briefJson.arabicReviewDictionary).toMatchObject({
      status: "OWNER_NATIVE_REVIEW_REQUIRED",
      ownerApproved: false,
    })
    expect(briefJson.arabicReviewDictionary.fields).toHaveLength(129)
    expect(
      briefJson.arabicReviewDictionary.fields.map((field) => field.sectionKey)
    ).toEqual(expansionJson.definitionPlan.briefFields.map((field) => field.key))
    expect(
      briefJson.arabicReviewDictionary.fields.every(
        (field) =>
          field.arCandidate.length > 0 && field.translationReviewRequired === true
      )
    ).toBe(true)
  })

  it("rejects duplicate sections, unknown types, invalid order, and malformed constraints", () => {
    const duplicate = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<string, unknown[]>
    }
    const duplicateFields = duplicate.categoryBriefSpecs["data.data-analysis"]
    duplicateFields[1] = clone(duplicateFields[0])
    expectRejected(duplicate, /duplicate section key/)

    const unknownType = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<string, { inputType: string }[]>
    }
    unknownType.categoryBriefSpecs["data.data-analysis"][0].inputType = "html"
    expectRejected(unknownType, /unknown input type/)

    const badOrder = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<string, { step: number }[]>
    }
    badOrder.categoryBriefSpecs["data.data-analysis"][0].step = 0
    expectRejected(badOrder, /invalid step\/order/)

    const badConstraints = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<
        string,
        { constraints: { minLength: number; maxLength: number } }[]
      >
    }
    badConstraints.categoryBriefSpecs["data.data-analysis"][0].constraints = {
      minLength: 100,
      maxLength: 10,
    }
    expectRejected(badConstraints, /malformed bounded text constraints/)
  })

  it("rejects duplicate options, oversized limits, and unknown upload purposes", () => {
    const duplicateOptions = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<
        string,
        Array<{
          inputType: string
          constraints: Record<string, unknown>
          localizedOptions?: unknown[]
        }>
      >
    }
    const optionField = duplicateOptions.categoryBriefSpecs["data.data-analysis"][0]
    optionField.inputType = "single-select"
    optionField.constraints = { minSelections: 1, maxSelections: 1 }
    optionField.localizedOptions = [
      {
        value: "same",
        labels: { en: "Same", ar: "نفسه" },
        translationReviewRequired: true,
      },
      {
        value: "same",
        labels: { en: "Same", ar: "نفسه" },
        translationReviewRequired: true,
      },
    ]
    expectRejected(duplicateOptions, /duplicate option/)

    const oversized = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<
        string,
        { constraints: { maxLength: number } }[]
      >
    }
    oversized.categoryBriefSpecs["data.data-analysis"][0].constraints.maxLength =
      20_001
    expectRejected(oversized, /malformed bounded text constraints/)

    const uploadPurpose = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<string, Array<{ inputType: string; uploadPurpose?: string }>>
    }
    const fileField = uploadPurpose.categoryBriefSpecs[
      "data.ai-agents-automation"
    ].find((field) => field.inputType === "file")!
    fileField.uploadPurpose = "raw_r2_key"
    expectRejected(uploadPurpose, /unknown upload purpose/)
  })

  it("rejects cross-category selection, missing Arabic, and false translation approval", () => {
    const crossCategory = clone(briefJson) as unknown as {
      buyerRequirementTemplates: Record<string, { selectedKeys: string[] }>
    }
    crossCategory.buyerRequirementTemplates[
      "local-services.cleaning-services"
    ].selectedKeys[0] = "redacted-sample-data"
    expectRejected(crossCategory)

    const missingArabic = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<string, Array<{ labels: { ar: string } }>>
    }
    missingArabic.categoryBriefSpecs["data.data-analysis"][0].labels.ar = ""
    expectRejected(missingArabic, /expected non-empty string/)

    const falseApproval = clone(briefJson) as unknown as {
      categoryBriefSpecs: Record<string, Array<{ translationReviewRequired: boolean }>>
    }
    falseApproval.categoryBriefSpecs[
      "data.data-analysis"
    ][0].translationReviewRequired = false
    expectRejected(falseApproval, /false translation approval/)
  })

  it("rejects raw storage/contact fields, unsafe keys, and active marketplace fields", () => {
    for (const forbiddenKey of ["raw-r2-key", "email-address", "payment-method"]) {
      const forbidden = clone(briefJson) as unknown as {
        categoryBriefSpecs: Record<
          string,
          Array<{ sectionKey: string; definitionKey: string }>
        >
      }
      const field = forbidden.categoryBriefSpecs["data.data-analysis"][0]
      field.sectionKey = forbiddenKey
      field.definitionKey = forbiddenKey
      expectRejected(forbidden, /forbidden contact, payment, secret, or raw-storage field/)
    }

    const dotted = clone(briefJson) as unknown as {
      fieldDefinitions: Record<string, unknown>
    }
    dotted.fieldDefinitions["unsafe.path"] = {}
    expectRejected(dotted, /unsafe dynamic key/)

    const dollar = clone(briefJson) as unknown as Record<string, unknown>
    dollar.$set = {}
    expectRejected(dollar, /unsafe dynamic key/)

    const prototypeKey = clone(briefJson) as unknown as Record<string, unknown>
    Object.defineProperty(prototypeKey, "__proto__", {
      value: {},
      enumerable: true,
    })
    expectRejected(prototypeKey, /unsafe dynamic key/)

    const marketplace = clone(briefJson) as unknown as Record<string, unknown>
    marketplace.publishFields = ["budget"]
    expectRejected(marketplace, /unknown key publishFields/)
  })
})
