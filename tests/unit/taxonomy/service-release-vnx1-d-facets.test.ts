import { describe, expect, it } from "vitest"

import type { ServiceVnx1DFacetAuthority } from "@/lib/taxonomy/data/service-vnx1-d-types"
import {
  ServiceVnx1DValidationError,
  validateServiceVnx1DFacetAuthority,
  validateServiceVnx1DFacetQuery,
} from "@/lib/taxonomy/data/service-vnx1-d-validation"
import {
  actualHashes,
  artifacts,
  clone,
  EXPECTED_HASHES,
  facetSources,
} from "@/tests/unit/taxonomy/service-release-vnx1-d-test-helpers"

const validateAuthority = (value: unknown): ServiceVnx1DFacetAuthority =>
  validateServiceVnx1DFacetAuthority(value, facetSources)

const mutableAuthority = () =>
  clone(artifacts.facets as unknown as ServiceVnx1DFacetAuthority)

const expectAuthorityRejected = (value: unknown): void => {
  expect(() => validateAuthority(value)).toThrow(ServiceVnx1DValidationError)
}

const expectQueryRejected = (value: unknown): void => {
  expect(() =>
    validateServiceVnx1DFacetQuery(value, validateAuthority(artifacts.facets))
  ).toThrow(ServiceVnx1DValidationError)
}

describe("VNX1-D public facet authority", () => {
  it("seals the exact finite, source-derived, runtime-inert authority", () => {
    const authority = validateAuthority(artifacts.facets)
    const sourceKinds = Object.groupBy(
      authority.definitions,
      (definition) => definition.sourceAuthority.kind
    )
    const dataTypes = Object.groupBy(
      authority.definitions,
      (definition) => definition.dataType
    )

    expect(actualHashes.facets).toBe(EXPECTED_HASHES.facets)
    expect(authority.definitions).toHaveLength(126)
    expect(Object.keys(authority.leafFacetBindings)).toHaveLength(136)
    expect(authority.privateFacetCandidates).toHaveLength(12)
    expect(authority.rejectedFacetCandidates).toHaveLength(30)
    expect(sourceKinds.TAXONOMY).toHaveLength(1)
    expect(sourceKinds.AVAILABILITY).toHaveLength(1)
    expect(sourceKinds.GIG_FIELD).toHaveLength(117)
    expect(sourceKinds.B2B_CONTEXT).toHaveLength(7)
    expect(dataTypes.BOOLEAN).toHaveLength(24)
    expect(dataTypes.BOUNDED_INTEGER).toHaveLength(6)
    expect(dataTypes.ENUM).toHaveLength(38)
    expect(dataTypes.MULTI_ENUM).toHaveLength(58)
    expect(
      authority.definitions.every(
        (definition) =>
          definition.candidateFilterEligible &&
          !definition.filterable &&
          !definition.sortable &&
          !definition.runtimeFilterable &&
          !definition.runtimeSortable &&
          !definition.ownerApproved
      )
    ).toBe(true)
    expect(authority.queryContract).toMatchObject({
      authorityOnly: true,
      routeImplemented: false,
      indexesDefined: false,
      indexesApplied: false,
      exactKeysOnly: true,
      arbitraryTextSearch: false,
      arbitrarySort: false,
      arbitraryProjection: false,
      rawAggregation: false,
    })
  })

  it("exposes only exact optional B2B context values", () => {
    const authority = validateAuthority(artifacts.facets)
    const b2bDefinitions = authority.definitions.filter(
      (definition) => definition.sourceAuthority.kind === "B2B_CONTEXT"
    )
    const b2bIds = new Set(
      b2bDefinitions.flatMap((definition) =>
        definition.allowedValues.map((value) => value.id)
      )
    )
    const b2bFacetIds = new Set(
      b2bDefinitions.map((definition) => definition.id)
    )
    const references = Object.values(authority.leafValueBindings).flatMap(
      (bindings) =>
        Object.entries(bindings)
          .filter(([facetId]) => b2bFacetIds.has(facetId))
          .flatMap(([, values]) => values)
    )
    const applicableLeaves = Object.values(authority.leafFacetBindings).filter(
      (bindings) => bindings.some((id) => b2bFacetIds.has(id))
    )
    const deferredIds = new Set(
      artifacts.expansion.leaves.flatMap(
        (leaf) => leaf.vocabularyDependencies.deferredSourceIds
      )
    )

    expect(b2bIds.size).toBe(570)
    expect(references).toHaveLength(897)
    expect(applicableLeaves).toHaveLength(67)
    expect([...b2bIds].some((id) => deferredIds.has(id))).toBe(false)
    expect(
      b2bDefinitions.some(
        (definition) =>
          definition.sourceAuthority.fieldOrRegistry === "providerEvidenceTypes"
      )
    ).toBe(false)
  })

  it("normalizes bounded exact-key queries and rejects mass-assignment shapes", () => {
    const authority = validateAuthority(artifacts.facets)
    const numeric = authority.definitions.find(
      (definition) => definition.id === "facet.gig-expected-volume"
    )!
    const leafKey = numeric.applicableLeafKeys[0]
    const pricingMode =
      authority.leafValueBindings[leafKey]["facet.pricing-mode"][0]
    const normalized = validateServiceVnx1DFacetQuery(
      {
        leafKey,
        filters: [
          { facetKey: "pricing-mode", values: [pricingMode] },
          { facetKey: numeric.publicKey, values: [100] },
        ],
        limit: 20,
      },
      authority
    )
    expect(normalized).toEqual({
      leafKey,
      filters: [
        { facetKey: "pricing-mode", values: [pricingMode] },
        { facetKey: numeric.publicKey, values: [100] },
      ],
      limit: 20,
    })
    expect(Object.isFrozen(normalized)).toBe(true)

    for (const unsafeLeafKey of [
      "__proto__",
      "prototype",
      "constructor",
      "toString",
    ]) {
      expectQueryRejected({ leafKey: unsafeLeafKey, filters: [], limit: 1 })
    }
    expectQueryRejected({ leafKey: "missing.leaf", filters: [], limit: 1 })
    expectQueryRejected({ leafKey, filters: [], limit: 51 })
    expectQueryRejected({ leafKey, filters: [], limit: 1, q: "best match" })
    expectQueryRejected(
      JSON.parse(`{"leafKey":"${leafKey}","filters":[],"limit":1,"$where":"x"}`)
    )
    expectQueryRejected({
      leafKey,
      filters: [{ facetKey: numeric.publicKey, values: [1_000_001] }],
      limit: 1,
    })
    expectQueryRejected({
      leafKey,
      filters: [{ facetKey: "unknown", values: ["x"] }],
      limit: 1,
    })

    const deeplyNested: Record<string, unknown> = {}
    let cursor = deeplyNested
    for (let index = 0; index < 20_000; index += 1) {
      const child: Record<string, unknown> = {}
      cursor.unexpected = child
      cursor = child
    }
    expectQueryRejected({
      leafKey,
      filters: [
        {
          facetKey: numeric.publicKey,
          values: [1],
          unexpected: deeplyNested,
        },
      ],
      limit: 1,
    })
    expectQueryRejected({
      leafKey,
      filters: Array.from({ length: 20_000 }, () => ({
        facetKey: numeric.publicKey,
        values: [1],
      })),
      limit: 1,
    })
  })

  it("rejects core, Gig, B2B, private-register, and nested-label drift", () => {
    const core = mutableAuthority()
    core.definitions.find(
      (definition) => definition.id === "facet.delivery-mode"
    )!.allowedValues[0].id = "drone"
    expectAuthorityRejected(core)

    const gig = mutableAuthority()
    gig.definitions.find(
      (definition) => definition.id === "facet.gig-language"
    )!.labels.en = "Raw upload secret"
    expectAuthorityRejected(gig)

    const b2b = mutableAuthority()
    const skill = b2b.definitions.find(
      (definition) => definition.id === "facet.skill"
    )!
    skill.sourceAuthority.fieldOrRegistry = "providerEvidenceTypes"
    expectAuthorityRejected(b2b)

    const b2bLabel = mutableAuthority()
    Object.assign(
      b2bLabel.definitions.find(
        (definition) => definition.id === "facet.skill"
      )!.allowedValues[0].labels!,
      { adminNotes: "private" }
    )
    expectAuthorityRejected(b2bLabel)

    const crossLeaf = mutableAuthority()
    const skillDefinition = crossLeaf.definitions.find(
      (definition) => definition.id === "facet.skill"
    )!
    const skillLeaf = Object.keys(crossLeaf.leafValueBindings).find(
      (key) => crossLeaf.leafValueBindings[key]["facet.skill"]?.length
    )!
    const current = new Set(
      crossLeaf.leafValueBindings[skillLeaf]["facet.skill"]
    )
    const foreign = skillDefinition.allowedValues.find(
      (value) => !current.has(value.id)
    )!.id
    crossLeaf.leafValueBindings[skillLeaf]["facet.skill"][0] = foreign
    expectAuthorityRejected(crossLeaf)

    const registers = mutableAuthority()
    registers.privateFacetCandidates = []
    registers.rejectedFacetCandidates = []
    expectAuthorityRejected(registers)

    const pins = mutableAuthority()
    pins.pinnedAuthorities.taxonomyComponent.sha256 = "0".repeat(64)
    expectAuthorityRejected(pins)
  })
})
