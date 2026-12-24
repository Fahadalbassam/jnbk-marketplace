/**
 * @vitest-environment node
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import type {
  ServiceVnx1DAvailabilityCandidate,
  ServiceVnx1DFacetAuthority,
  ServiceVnx1DMobileExport,
} from "@/lib/taxonomy/data/service-vnx1-d-types"
import {
  ServiceVnx1DValidationError,
  validateServiceVnx1DMobileExport,
} from "@/lib/taxonomy/data/service-vnx1-d-validation"
import {
  actualHashes,
  artifacts,
  clone,
  EXPECTED_HASHES,
  mobileSources,
  PATHS,
  sha256,
} from "@/tests/unit/taxonomy/service-release-vnx1-d-test-helpers"
import { buildVnx1DDevelopmentCandidateMobileExport } from "../../../scripts/taxonomy/export-mobile-taxonomy.mjs"
import { serializeJson } from "../../../scripts/taxonomy/immutable-artifact-writer.mjs"

const validateMobile = (value: unknown): ServiceVnx1DMobileExport =>
  validateServiceVnx1DMobileExport(value, mobileSources)

const mutableMobile = () =>
  clone(artifacts.mobile as unknown as ServiceVnx1DMobileExport)

const buildMobile = (overrides: Record<string, unknown> = {}) =>
  buildVnx1DDevelopmentCandidateMobileExport({
    structure: artifacts.structure,
    gig: artifacts.gig,
    availability: artifacts.availability,
    facetAuthority: artifacts.facets,
    release: artifacts.mobile.release,
    authorities: artifacts.mobile.authorities,
    ...overrides,
  })

const expectMobileRejected = (value: unknown): void => {
  expect(() => validateMobile(value)).toThrow(ServiceVnx1DValidationError)
}

describe("VNX1-D mobile development-candidate export", () => {
  it("is an exact public-safe 198/14/48/136 projection with no runtime reach", () => {
    const mobile = validateMobile(artifacts.mobile)
    const leaves = mobile.nodes.filter((node) => node.nodeKind === "leaf")
    const businessPlans = leaves.find(
      (node) => node.key === "business.business-plans"
    )!

    expect(actualHashes.mobile).toBe(EXPECTED_HASHES.mobile)
    expect(mobile.summary).toMatchObject({
      nodeCount: 198,
      rootCount: 14,
      groupCount: 48,
      selectableLeafCount: 136,
      candidateSelectableLeafCount: 35,
      runtimeActiveNodeCount: 0,
      effectiveSelectableLeafCount: 0,
      publicFacetDefinitionCount: 126,
      privateFacetCount: 12,
      rejectedFacetCount: 30,
      publicSafe: true,
      runtimeActive: false,
      ownerApproved: false,
      publishReady: false,
    })
    expect(Object.keys(mobile.authorities)).toEqual([
      "taxonomyComponent",
      "gigSchemaCandidate",
      "briefSchemaCandidate",
      "availabilityCandidate",
      "facetAuthority",
    ])
    expect(leaves).toHaveLength(136)
    expect(businessPlans.candidateSelectable).toBe(true)
    expect(businessPlans.effectiveSelectable).toBe(false)
    expect(mobile.nodes.every((node) => !node.runtimeActive)).toBe(true)
    expect(leaves.every((node) => node.effectiveSelectable === false)).toBe(
      true
    )
    expect(mobile.localization).toEqual({
      supportedLocales: ["en", "ar"],
      arabicDirection: "rtl",
      englishDirection: "ltr",
      stableIdsDirectionNeutral: true,
    })
  })

  it("rebuilds byte-for-byte through the existing mobile exporter seam", () => {
    const rebuilt = buildMobile()
    const bytes = Buffer.from(serializeJson(rebuilt), "utf8")
    const digest = createHash("sha256").update(bytes).digest("hex")

    expect(digest).toBe(EXPECTED_HASHES.mobile)
    expect(bytes.equals(readFileSync(PATHS.mobile))).toBe(true)
  })

  it("rejects authority, ancestry, gate, localization, and summary drift", () => {
    const pin = mutableMobile()
    pin.authorities.facetAuthority.sha256 = "0".repeat(64)
    expectMobileRejected(pin)

    const order = mutableMobile()
    ;[order.nodes[0], order.nodes[1]] = [order.nodes[1], order.nodes[0]]
    expectMobileRejected(order)

    const ancestry = mutableMobile()
    const leaf = ancestry.nodes.find((node) => node.nodeKind === "leaf")!
    leaf.ancestryKeys = []
    expectMobileRejected(ancestry)

    const gate = mutableMobile()
    const gatedLeaf = gate.nodes.find((node) => node.nodeKind === "leaf")!
    gatedLeaf.unresolvedPublicGateSummary!.ownerReviewRequired = false
    expectMobileRejected(gate)

    const localization = mutableMobile()
    localization.localization.arabicDirection = "ltr"
    expectMobileRejected(localization)

    const summary = mutableMobile()
    summary.summary.publicSafe = false
    expectMobileRejected(summary)

    const release = clone(artifacts.mobile.release)
    Object.assign(release, {
      contractStatus: "published",
      effectiveSelectable: true,
      ownerApproved: true,
      runtimeActive: true,
      publishReady: true,
    })
    expect(() => buildMobile({ release })).toThrow(/VNX1_D_RELEASE_POSTURE/)

    const authorities = clone(artifacts.mobile.authorities) as Record<
      string,
      unknown
    >
    delete authorities.facetAuthority
    expect(() => buildMobile({ authorities })).toThrow(
      /VNX1_D_PUBLIC_DTO_SHAPE/
    )

    const structure = clone(artifacts.structure)
    Object.assign(
      structure.categories.find((category) => category.nodeType === "leaf")!,
      { parentKey: "missing-parent" }
    )
    expect(() => buildMobile({ structure })).toThrow(/VNX1_D_CATEGORY_GRAPH/)
    expect(() =>
      validateServiceVnx1DMobileExport(artifacts.mobile, {
        ...mobileSources,
        structure,
      })
    ).toThrow(ServiceVnx1DValidationError)
  })

  it("rejects nested private fields both at validation and export time", () => {
    const mobile = mutableMobile()
    Object.assign(mobile.facetDefinitions[0].labels, {
      raw_credential_files: ["secret.pdf"],
    })
    expectMobileRejected(mobile)

    const facets = clone(
      artifacts.facets as unknown as ServiceVnx1DFacetAuthority
    )
    Object.assign(facets.definitions[0], {
      owner_only_policy_notes: "private",
    })
    expect(() => buildMobile({ facetAuthority: facets })).toThrow(
      /VNX1_D_PUBLIC_DTO_SHAPE/
    )
  })

  it("rejects unknown nested DTO keys and activated facet posture at both seams", () => {
    for (const field of [
      "__proto__",
      "$where",
      "nested.path",
      "phoneNumber",
      "emailAddress",
      "rawStorageReference",
      "clientBriefAnswer",
      "paymentData",
    ]) {
      const facets = clone(
        artifacts.facets as unknown as ServiceVnx1DFacetAuthority
      )
      Object.defineProperty(facets.definitions[0], field, {
        value: "private",
        enumerable: true,
        configurable: true,
      })
      expect(() => buildMobile({ facetAuthority: facets })).toThrow(
        /VNX1_D_PUBLIC_DTO_SHAPE/
      )

      const mobile = mutableMobile()
      Object.defineProperty(mobile.facetDefinitions[0], field, {
        value: "private",
        enumerable: true,
        configurable: true,
      })
      expect(() =>
        validateServiceVnx1DMobileExport(mobile, {
          ...mobileSources,
          facets: facets as unknown as ServiceVnx1DFacetAuthority,
        })
      ).toThrow(ServiceVnx1DValidationError)
    }

    const activatedFacets = clone(
      artifacts.facets as unknown as ServiceVnx1DFacetAuthority
    )
    Object.assign(activatedFacets.definitions[0], {
      filterable: true,
      runtimeFilterable: true,
      ownerApproved: true,
    })
    expect(() => buildMobile({ facetAuthority: activatedFacets })).toThrow(
      /VNX1_D_PUBLIC_DTO_POSTURE/
    )
    const activatedMobile = mutableMobile()
    Object.assign(activatedMobile.facetDefinitions[0], {
      filterable: true,
      runtimeFilterable: true,
      ownerApproved: true,
    })
    expect(() =>
      validateServiceVnx1DMobileExport(activatedMobile, {
        ...mobileSources,
        facets: activatedFacets as unknown as ServiceVnx1DFacetAuthority,
      })
    ).toThrow(ServiceVnx1DValidationError)

    const gig = clone(artifacts.gig) as unknown as {
      packageContracts: Record<string, Record<string, unknown>>
    }
    const leafKey = Object.keys(gig.packageContracts)[0]
    Object.assign(gig.packageContracts[leafKey], {
      phoneNumber: "+966000000000",
    })
    expect(() => buildMobile({ gig })).toThrow(/VNX1_D_PUBLIC_DTO_SHAPE/)

    const mobile = mutableMobile()
    Object.assign(
      mobile.nodes.find((node) => node.key === leafKey)!
        .packageContractSummary!,
      { phoneNumber: "+966000000000" }
    )
    expect(() =>
      validateServiceVnx1DMobileExport(mobile, {
        ...mobileSources,
        gig,
      })
    ).toThrow(ServiceVnx1DValidationError)

    for (const mutation of [
      {
        groupKey: "+966555000000",
        allowedValues: ["buyer@example.com"],
      },
      {
        groupKey: "dev-scope",
        allowedValues: [{ client: "buyer@example.com" }],
      },
    ]) {
      const serviceGig = clone(artifacts.gig) as unknown as {
        categorySpecs: Record<
          string,
          {
            serviceType: {
              required: boolean
              groupKey: unknown
              allowedValues: unknown[]
            }
          }
        >
      }
      const serviceLeafKey = Object.keys(serviceGig.categorySpecs).find(
        (key) => serviceGig.categorySpecs[key].serviceType.required
      )!
      Object.assign(
        serviceGig.categorySpecs[serviceLeafKey].serviceType,
        mutation
      )
      expect(() => buildMobile({ gig: serviceGig })).toThrow(
        /VNX1_D_PUBLIC_DTO_SHAPE/
      )

      const serviceMobile = mutableMobile()
      const serviceNode = serviceMobile.nodes.find(
        (node) => node.key === serviceLeafKey
      )!
      Object.assign(serviceNode.serviceType!, {
        groupKey: mutation.groupKey,
        allowedValueIds: mutation.allowedValues,
      })
      expect(() =>
        validateServiceVnx1DMobileExport(serviceMobile, {
          ...mobileSources,
          gig: serviceGig,
        })
      ).toThrow(ServiceVnx1DValidationError)
    }

    const availability = clone(
      artifacts.availability as unknown as ServiceVnx1DAvailabilityCandidate
    )
    const deliveryEntry = availability.entries.find(
      (entry) => entry.supportedDeliveryModes.length > 0
    )!
    Object.assign(deliveryEntry, {
      supportedDeliveryModes: [{ client: "buyer@example.com" }],
    })
    expect(() => buildMobile({ availability })).toThrow(
      /VNX1_D_PUBLIC_DTO_SHAPE/
    )
    const deliveryMobile = mutableMobile()
    Object.assign(
      deliveryMobile.nodes.find((node) => node.key === deliveryEntry.leafKey)!,
      { supportedDeliveryModes: [{ client: "buyer@example.com" }] }
    )
    expect(() =>
      validateServiceVnx1DMobileExport(deliveryMobile, {
        ...mobileSources,
        availability:
          availability as unknown as ServiceVnx1DAvailabilityCandidate,
      })
    ).toThrow(ServiceVnx1DValidationError)

    const boundFacets = clone(
      artifacts.facets as unknown as ServiceVnx1DFacetAuthority
    )
    const boundLeafKey = Object.keys(boundFacets.leafValueBindings)[0]
    boundFacets.leafValueBindings[boundLeafKey]["facet.category"] = [
      "buyer@example.com",
    ]
    expect(() => buildMobile({ facetAuthority: boundFacets })).toThrow(
      /VNX1_D_PUBLIC_DTO_SHAPE/
    )
    const boundMobile = mutableMobile()
    boundMobile.nodes.find(
      (node) => node.key === boundLeafKey
    )!.publicFacetValues["facet.category"] = ["buyer@example.com"]
    expect(() =>
      validateServiceVnx1DMobileExport(boundMobile, {
        ...mobileSources,
        facets: boundFacets as unknown as ServiceVnx1DFacetAuthority,
      })
    ).toThrow(ServiceVnx1DValidationError)

    const postureAvailability = clone(
      artifacts.availability as unknown as ServiceVnx1DAvailabilityCandidate
    )
    Object.assign(postureAvailability.entries[0], {
      candidateRecommendedState: "buyer@example.com",
    })
    expect(() => buildMobile({ availability: postureAvailability })).toThrow(
      /VNX1_D_PUBLIC_DTO_SHAPE/
    )
    const postureMobile = mutableMobile()
    Object.assign(
      postureMobile.nodes.find(
        (node) => node.key === postureAvailability.entries[0].leafKey
      )!,
      { recommendedAvailabilityState: "buyer@example.com" }
    )
    expect(() =>
      validateServiceVnx1DMobileExport(postureMobile, {
        ...mobileSources,
        availability:
          postureAvailability as unknown as ServiceVnx1DAvailabilityCandidate,
      })
    ).toThrow(ServiceVnx1DValidationError)
  })

  it("preserves both historical mobile fixture bytes", () => {
    expect(
      sha256(
        "data/taxonomy/mobile/JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json"
      )
    ).toBe("1381995ef6827a0bdb0b3f977a32e911fef55fb2c49ccdda651bb2f33c71df22")
    expect(
      sha256(
        "data/taxonomy/mobile/JNBK_Mobile_Taxonomy_With_Skills_2026-08-02.json"
      )
    ).toBe("464030adb1094fbeb3ce76fb4680309c1e071e9f69c812c350bebdfad6b57558")
  })
})
