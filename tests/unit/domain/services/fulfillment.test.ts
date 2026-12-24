// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  SERVICE_FULFILLMENT_MODES,
  serviceFulfillmentModeSchema,
  serviceFulfillmentIntentV1Schema,
} from "@/lib/contracts/services/service-fulfillment-v1"
import {
  SERVICE_FULFILLMENT_MODES as legacyModes,
  frozenOfferTermsSchema,
} from "@/lib/contracts/services/managed-offer-v1"
import {
  preparePublicationTerms,
  publicationCheckoutSnapshotSchema,
} from "@/lib/domain/services/checkout/publication-selection"
import { parseServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  serviceGigDraftContentSchema,
  createServiceGigDraftInputSchema,
} from "@/lib/domain/services/gigs/command-schemas"
import { parsePublicationCheckoutRecord } from "@/lib/db/repositories/managed-service-checkout.repository"
import {
  parseServiceFulfillmentSnapshot,
  evaluateFulfillmentReadiness,
} from "@/lib/domain/services/fulfillment/fulfillment"
import { checkoutFulfillmentSnapshot } from "@/lib/domain/services/fulfillment/activation-input"
import { projectServicePublicDetail } from "@/lib/domain/services/gigs/public-read-projection"
import {
  fulfillmentCheckout,
  legacy,
  legacyOfferCheckout,
} from "@/tests/helpers/p5g-fulfillment-fixtures"

const expected = [
  "READY",
  "REMOTE_SESSION_PREREQUISITES_MISSING",
  "ONSITE_PREREQUISITES_MISSING",
  "PHYSICAL_FULFILLMENT_FACTS_MISSING",
  "HYBRID_COMPONENT_PREREQUISITES_MISSING",
]
describe("P5G immutable fulfillment", () => {
  it("owns exactly the unchanged five spellings and rejects ambiguous or forged intent", () => {
    expect(SERVICE_FULFILLMENT_MODES).toBe(legacyModes)
    expect(SERVICE_FULFILLMENT_MODES).toEqual([
      "DIGITAL",
      "REMOTE_SESSION",
      "ONSITE",
      "PHYSICAL_SHIPMENT",
      "HYBRID",
    ])
    for (const mode of [
      null,
      undefined,
      "remote",
      "digital",
      " DIGITAL",
      "ZOOM",
      "SHOP",
      1,
    ])
      expect(serviceFulfillmentModeSchema.safeParse(mode).success).toBe(false)
    expect(
      serviceFulfillmentIntentV1Schema.safeParse({
        schemaVersion: 1,
        mode: "ONSITE",
        address: "invented",
      }).success
    ).toBe(false)
  })
  it("retains literal P5D, P5E and publication golden hashes captured before edits", () => {
    expect(
      hashCanonicalJson(
        publicationCheckoutSnapshotSchema.parse(legacy.checkout)
      )
    ).toBe(legacy.checkoutHash)
    expect(legacy.checkoutHash).toBe(
      "sha256:31062f47643e9205ec071116ceb25f20f8c18593547918fd45ba02d869bdfac8"
    )
    expect(parseServiceGigImmutableSnapshotV2(legacy.publication)).toEqual(
      legacy.publication
    )
    expect(legacy.publication.publicationSnapshotHash).toBe(
      "sha256:a43f834a5f311021fd096c66ee4fb0ec16ff7cbec003b39f3c17e53ec1b6b666"
    )
    const offer = legacyOfferCheckout()
    expect(offer.snapshotHash).toBe(legacy.offerHash)
    expect(legacy.offerHash).toBe(
      "sha256:569da72ff0ffd446ad887dd355b912215b74c00c9cc12bfb8d0431de79c5f0fd"
    )
    expect(frozenOfferTermsSchema.parse(legacy.offer.terms)).toEqual(
      legacy.offer.terms
    )
    expect(fulfillmentCheckout("DIGITAL", true).record.snapshotHash).toBe(
      legacy.checkoutHash
    )
    expect(legacy.publication.snapshot.content).not.toHaveProperty(
      "fulfillmentIntent"
    )
  })
  it.each(SERVICE_FULFILLMENT_MODES)(
    "binds %s through authoring, publication, selection, snapshot and safe public projection",
    (mode) => {
      const { record, publication, selection, policy } =
        fulfillmentCheckout(mode)
      expect(
        serviceGigDraftContentSchema.parse(publication.snapshot.content)
          .fulfillmentIntent?.mode
      ).toBe(mode)
      const { mediaUploadIds: ignored, ...content } =
        publication.snapshot.content
      void ignored
      expect(
        createServiceGigDraftInputSchema.parse({ content }).content
          .fulfillmentIntent?.mode
      ).toBe(mode)
      expect(parseServiceGigImmutableSnapshotV2(publication)).toEqual(
        publication
      )
      const f = checkoutFulfillmentSnapshot(record)
      expect(f.mode).toBe(mode)
      expect(parseServiceFulfillmentSnapshot(f)).toEqual(f)
      expect(Object.isFrozen(f)).toBe(true)
      expect(
        evaluateFulfillmentReadiness({
          mode,
          policyAvailable: true,
          providerAvailable: true,
          sourceCurrent: true,
        })
      ).toBe(expected[SERVICE_FULFILLMENT_MODES.indexOf(mode)])
      if (mode === "DIGITAL")
        expect(
          preparePublicationTerms(publication, selection, policy, "test")
            .fulfillmentMode
        ).toBe(mode)
      else
        expect(() =>
          preparePublicationTerms(publication, selection, policy, "test")
        ).toThrow("FULFILLMENT_UNAVAILABLE")
      const dto = projectServicePublicDetail(
        {
          dispositionState: "ACTIVE",
          activatedAt: new Date(publication.snapshot.createdAt),
          serviceId: publication.snapshot.serviceId,
          publicationId: publication.snapshot.publicationId,
          providerProfileId: publication.snapshot.providerProfileId,
          ownerUserId: publication.snapshot.ownerUserId,
          snapshot: publication,
        },
        new Date(publication.snapshot.createdAt),
        "en",
        "http://localhost:3000"
      )
      expect(dto.fulfillmentMode).toBe(mode)
      for (const forbidden of [
        "address",
        "location",
        "phone",
        "beneficiary",
        "missingPrerequisiteCodes",
        "remoteSession",
        "physical",
        "snapshotHash",
      ])
        expect(dto).not.toHaveProperty(forbidden)
      expect(dto.deliveryMode).toBeNull()
    }
  )
  it("keeps physical subordinate, absent on other modes, and gates both hybrid components", () => {
    for (const mode of SERVICE_FULFILLMENT_MODES) {
      const f = checkoutFulfillmentSnapshot(fulfillmentCheckout(mode).record)
      expect(!!f.physical).toBe(
        mode === "HYBRID" || mode === "PHYSICAL_SHIPMENT"
      )
      if (f.physical) {
        expect(f.physical.requiredFactsState).toBe("UNAVAILABLE")
        expect(f.physical.missingPrerequisiteCodes).toContain(
          "OTO_AUTHORITY_DEFERRED"
        )
        for (const key of [
          "address",
          "trackingNumber",
          "carrier",
          "cost",
          "shipmentState",
          "providerId",
          "quantity",
          "weight",
          "dimensions",
        ])
          expect(f.physical).not.toHaveProperty(key)
      }
      if (mode === "HYBRID") {
        expect(f.nonphysicalWorkRequired).toBe(true)
        expect(f.digitalWorkRequired).toBe(false)
        expect(f.hybridNonphysicalComponent).toBe(
          "UNSPECIFIED_REQUIRES_AUTHORITY"
        )
        expect(f.missingPrerequisiteCodes).toContain(
          "HYBRID_NONPHYSICAL_COMPONENT_AUTHORITY_MISSING"
        )
        expect(f.missingPrerequisiteCodes).toContain(
          "PHYSICAL_FACTS_AUTHORITY_MISSING"
        )
      }
    }
  })
  it("rejects nested tampering even when an attacker recomputes hashes", () => {
    const { record } = fulfillmentCheckout("HYBRID"),
      f = checkoutFulfillmentSnapshot(record)
    const { snapshotHash: ignored, ...core } = f
    void ignored
    const changed = { ...core, missingPrerequisiteCodes: [] }
    expect(() =>
      parseServiceFulfillmentSnapshot({
        ...changed,
        snapshotHash: hashCanonicalJson(changed),
      })
    ).toThrow()
    const altered = {
      ...record.snapshot,
      terms: { ...record.snapshot.terms, fulfillmentMode: "DIGITAL" },
    }
    expect(() =>
      parsePublicationCheckoutRecord({
        ...record,
        snapshot: altered,
        snapshotHash: hashCanonicalJson(altered),
      })
    ).toThrow()
  })
  it("keeps unknown, stale, missing policy and unavailable provider gates independent", () => {
    const input = {
      mode: "DIGITAL",
      sourceCurrent: true,
      policyAvailable: true,
      providerAvailable: true,
    }
    expect(evaluateFulfillmentReadiness({ ...input, mode: "UNKNOWN" })).toBe(
      "SOURCE_MODE_UNSUPPORTED"
    )
    expect(
      evaluateFulfillmentReadiness({ ...input, sourceCurrent: false })
    ).toBe("SOURCE_STALE")
    expect(
      evaluateFulfillmentReadiness({ ...input, policyAvailable: false })
    ).toBe("POLICY_UNAVAILABLE")
    expect(
      evaluateFulfillmentReadiness({ ...input, providerAvailable: false })
    ).toBe("PROVIDER_UNAVAILABLE")
    for (const mode of SERVICE_FULFILLMENT_MODES)
      expect(checkoutFulfillmentSnapshot(legacyOfferCheckout(mode)).mode).toBe(
        mode
      )
  })
})
