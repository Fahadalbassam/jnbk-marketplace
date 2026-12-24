import { describe, expect, it } from "vitest"

import type { ServiceVnx1DAvailabilityCandidate } from "@/lib/taxonomy/data/service-vnx1-d-types"
import {
  ServiceVnx1DValidationError,
  validateServiceVnx1DAvailabilityCandidate,
  validateServiceVnx1DTaxonomyComposition,
} from "@/lib/taxonomy/data/service-vnx1-d-validation"
import {
  actualHashes,
  artifacts,
  availabilitySources,
  clone,
  EXPECTED_HASHES,
  taxonomySources,
} from "@/tests/unit/taxonomy/service-release-vnx1-d-test-helpers"

const validateAvailability = (value: unknown): void => {
  validateServiceVnx1DAvailabilityCandidate(value, availabilitySources)
}

const mutableAvailability = () =>
  clone(artifacts.availability as unknown as ServiceVnx1DAvailabilityCandidate)

const expectAvailabilityRejected = (value: unknown): void => {
  expect(() => validateAvailability(value)).toThrow(ServiceVnx1DValidationError)
}

describe("VNX1-D availability and evidence authority", () => {
  it("binds the immutable taxonomy composition and availability bytes", () => {
    validateServiceVnx1DTaxonomyComposition(artifacts.taxonomy, taxonomySources)
    validateAvailability(artifacts.availability)

    expect(actualHashes.taxonomy).toBe(EXPECTED_HASHES.taxonomy)
    expect(actualHashes.availability).toBe(EXPECTED_HASHES.availability)
    expect(artifacts.taxonomy.summary).toMatchObject({
      structure: {
        nodeCount: 198,
        rootCount: 14,
        groupCount: 48,
        selectableLeafCount: 136,
      },
      semanticVocabulary: {
        registryCount: 12,
        targetCount: 733,
        activeTargetCount: 732,
        semanticRelationshipCount: 92,
        semanticRelationshipRetirementCount: 1,
        crossRegistryRelationshipCount: 7,
      },
      migration: {
        sourceRowCount: 700,
        resolvedSourceRowCount: 635,
        deferredSourceRowCount: 65,
        promotedDeferredSourceRowCount: 0,
      },
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
  })

  it("covers 136 leaves with fail-closed recommendations and exact provenance", () => {
    const entries = artifacts.availability.entries
    const states = entries.map((entry) => entry.candidateRecommendedState)
    const legacySources = new Set(
      entries.flatMap((entry) => entry.sourceLegacyLeafKeys)
    )
    const expectedLegacySources = new Set(
      artifacts.legacyAvailability.entries.map((entry) => entry.categoryKey)
    )
    const traces = entries.flatMap((entry) => entry.legacyAvailabilityTrace)
    const traceCounts = Object.fromEntries(
      ["CARRIED", "NARROWED", "SPLIT", "SUPERSEDED"].map((disposition) => [
        disposition,
        traces.filter((trace) => trace.disposition === disposition).length,
      ])
    )

    expect(entries).toHaveLength(136)
    expect(states.filter((state) => state === "ENABLED")).toHaveLength(35)
    expect(states.filter((state) => state === "COMING_SOON")).toHaveLength(101)
    expect(states).not.toContain("ENABLED_SELF_DECLARED")
    expect(states).not.toContain("DISABLED")
    expect(states).not.toContain("PROHIBITED")
    expect(legacySources).toEqual(expectedLegacySources)
    expect(legacySources.size).toBe(68)
    expect(traces).toHaveLength(77)
    expect(traceCounts).toEqual({
      CARRIED: 36,
      NARROWED: 1,
      SPLIT: 11,
      SUPERSEDED: 29,
    })
    expect(entries.filter((entry) => entry.safetyReviewRequired)).toHaveLength(
      42
    )
    expect(
      entries.filter((entry) => entry.credentialEvidenceReviewRequired)
    ).toHaveLength(27)
    expect(
      entries.filter((entry) => entry.supportedDeliveryModes.length > 0)
    ).toHaveLength(20)
    expect(
      entries.filter(
        (entry) =>
          entry.supportedDeliveryModes.join(",") === "REMOTE,ON_SITE,HYBRID"
      )
    ).toHaveLength(15)
    expect(
      entries.filter(
        (entry) => entry.supportedDeliveryModes.join(",") === "REMOTE,ON_SITE"
      )
    ).toHaveLength(5)
    expect(
      entries.every(
        (entry) =>
          entry.publicEvidenceSummary
            .ordinaryProfileCredentialSelfDeclarationPermitted &&
          !entry.publicEvidenceSummary
            .selfDeclaredEvidenceSatisfiesCategoryGate &&
          !entry.publicEvidenceSummary.enabledSelfDeclaredStateAuthorized &&
          !entry.effectiveRuntimeActive &&
          !entry.effectiveRuntimeSelectable &&
          !entry.ownerApproved &&
          !entry.runtimeActive &&
          !entry.publishReady &&
          entry.ownerReviewRequired
      )
    ).toBe(true)
  })

  it("rejects recommendation swaps, policy drift, and private evidence leakage", () => {
    const swapped = mutableAvailability()
    const enabled = swapped.entries.find(
      (entry) => entry.leafKey === "business.business-plans"
    )!
    const gated = swapped.entries.find(
      (entry) =>
        entry.leafKey === "architecture-engineering.engineering-consulting"
    )!
    enabled.candidateRecommendedState = "COMING_SOON"
    enabled.candidateSelectable = false
    gated.candidateRecommendedState = "ENABLED"
    gated.candidateSelectable = true
    expectAvailabilityRejected(swapped)

    const risk = mutableAvailability()
    risk.entries[0].regulatedOrHighRisk = !risk.entries[0].regulatedOrHighRisk
    expectAvailabilityRejected(risk)

    const location = mutableAvailability()
    const onSite = location.entries.find((entry) =>
      entry.supportedDeliveryModes.includes("ON_SITE")
    )!
    onSite.privateLocationDetails = []
    expectAvailabilityRejected(location)

    const rationale = mutableAvailability()
    rationale.entries[0].rationale = `${rationale.entries[0].leafKey} hacked`
    expectAvailabilityRejected(rationale)

    const summary = mutableAvailability()
    summary.summary.coverage = "0/136"
    expectAvailabilityRejected(summary)

    const trace = mutableAvailability()
    const traced = trace.entries.find(
      (entry) => entry.legacyAvailabilityTrace.length > 0
    )!
    traced.legacyAvailabilityTrace[0].rationale += " hacked"
    expectAvailabilityRejected(trace)

    const disclosure = mutableAvailability()
    Object.assign(disclosure.entries[0].publicEvidenceSummary.disclosure, {
      rawCredentialDocument: "secret.pdf",
    })
    expectAvailabilityRejected(disclosure)
  })

  it("rejects missing pins and taxonomy path or summary substitutions", () => {
    const missingPins = mutableAvailability()
    for (const key of Object.keys(missingPins.pinnedAuthorities)) {
      Reflect.deleteProperty(missingPins.pinnedAuthorities, key)
    }
    expectAvailabilityRejected(missingPins)

    const pathSwap = clone(artifacts.taxonomy)
    pathSwap.components.structureCandidate.artifactPath =
      "data/taxonomy/services/releases/not-the-sealed-structure.json"
    expect(() =>
      validateServiceVnx1DTaxonomyComposition(pathSwap, taxonomySources)
    ).toThrow(ServiceVnx1DValidationError)

    const summarySwap = clone(artifacts.taxonomy)
    summarySwap.summary.runtimeActive = true
    expect(() =>
      validateServiceVnx1DTaxonomyComposition(summarySwap, taxonomySources)
    ).toThrow(ServiceVnx1DValidationError)
  })
})
