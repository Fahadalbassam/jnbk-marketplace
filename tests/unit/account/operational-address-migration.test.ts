import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  LEGACY_ADDRESS_MIGRATION_CLASSIFICATIONS,
  planLegacyAddressV2Migration,
} from "@/lib/account/addresses/migration"

const OWNER_1 = "11111111-1111-4111-8111-111111111111"
const OWNER_2 = "22222222-2222-4222-8222-222222222222"

function legacyRow(overrides: Record<string, unknown> = {}) {
  return {
    _id: "legacy-1",
    ownerUserId: OWNER_1,
    purpose: "buyer_destination",
    state: "active",
    isDefault: true,
    version: 1,
    createdAt: "2026-08-10T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z",
    label: "Private home",
    recipientName: "Private recipient",
    phone: "+966551234567",
    line1: "Private street address",
    city: "Riyadh",
    district: "Al Olaya",
    ...overrides,
  }
}

const exactCandidate = {
  captureSource: "SHORT_ADDRESS",
  locationRevision: "location-legacy-1",
  location: {
    countryCode: "SA",
    regionKey: "riyadh-region",
    cityKey: "riyadh",
    districtKey: "al-olaya",
    catalogSource: "JNBK_SA_LOCATION_CATALOG",
    catalogRevision: "jnbk-sa-catalog-2026-08",
  },
  nationalAddress: {
    mode: "SHORT_ADDRESS",
    shortAddressCode: "RHOD3474",
  },
}

describe("AddressV1 migration classifier and planner", () => {
  it("classifies a complete adversarial fixture without enabling commerce", () => {
    const plan = planLegacyAddressV2Migration([
      legacyRow({ operationalCandidate: exactCandidate }),
      legacyRow({
        _id: "legacy-reconfirm",
        purpose: "seller_origin",
        operationalCandidate: undefined,
      }),
      legacyRow({
        _id: "legacy-repair",
        ownerUserId: OWNER_2,
        isDefault: false,
      }),
      legacyRow({
        _id: "legacy-duplicate-a",
        ownerUserId: OWNER_2,
        purpose: "seller_origin",
      }),
      legacyRow({
        _id: "legacy-duplicate-b",
        ownerUserId: OWNER_2,
        purpose: "seller_origin",
      }),
      legacyRow({ _id: "legacy-invalid-owner", ownerUserId: "not-a-user" }),
      legacyRow({ _id: "legacy-invalid-state", state: "archived" }),
      legacyRow({ _id: "legacy-corrupt", version: 0 }),
    ])

    expect(plan.counts).toEqual({
      MIGRATABLE_EXACT: 1,
      RECONFIRM_REQUIRED: 1,
      DEFAULT_REPAIR_REQUIRED: 1,
      DUPLICATE_DEFAULT_CONFLICT: 2,
      INVALID_OWNER_OR_PURPOSE: 1,
      INVALID_LEGACY_STATE: 1,
      CORRUPT_OR_UNCLASSIFIED: 1,
    })
    expect(Object.keys(plan.counts)).toEqual([
      ...LEGACY_ADDRESS_MIGRATION_CLASSIFICATIONS,
    ])
    expect(plan.applySupported).toBe(false)
    expect(plan.productionApplyEligible).toBe(false)
    expect(plan.productionV1Policy).toBe("RECONFIRM_REQUIRED")
    expect(plan.reservedStructuredEvidenceCandidates).toBe(1)
    expect(plan.containsRawPii).toBe(false)
    expect(
      plan.items.find(({ opaqueId }) => opaqueId === "legacy-1")?.reasonCodes
    ).toContain("COMMERCE_READINESS_DISABLED")
    expect(plan.items[0]).toMatchObject({
      classification: "MIGRATABLE_EXACT",
      productionClassification: "RECONFIRM_REQUIRED",
      productionApplyEligible: false,
      reservedStructuredEvidenceCandidate: true,
    })
  })

  it("normally sends incomplete free-text legacy rows to reconfirmation", () => {
    const plan = planLegacyAddressV2Migration([
      legacyRow({ _id: "legacy-free-text" }),
    ])
    expect(plan.items[0]).toMatchObject({
      opaqueId: "legacy-free-text",
      classification: "RECONFIRM_REQUIRED",
      reasonCodes: [
        "LEGACY_FREE_TEXT_REQUIRES_RECONFIRMATION",
        "COMMERCE_READINESS_DISABLED",
      ],
    })
    expect(JSON.stringify(plan)).not.toContain("RHOD3474")
    expect(plan.items[0]).toMatchObject({
      productionClassification: "RECONFIRM_REQUIRED",
      productionApplyEligible: false,
      reservedStructuredEvidenceCandidate: false,
    })
  })

  it("never treats ordinary production V1 as automatic V2 apply authority", () => {
    const ordinary = planLegacyAddressV2Migration([
      legacyRow({ _id: "ordinary-production-v1" }),
    ])
    expect(ordinary).toMatchObject({
      productionV1Policy: "RECONFIRM_REQUIRED",
      productionApplyEligible: false,
      applySupported: false,
    })
    expect(ordinary.items[0]).toMatchObject({
      classification: "RECONFIRM_REQUIRED",
      productionClassification: "RECONFIRM_REQUIRED",
      productionApplyEligible: false,
    })
    expect(JSON.stringify(ordinary)).not.toMatch(
      /shortAddressCode|cityKey|districtKey|commerceReady/i
    )
  })

  it("surfaces duplicate defaults and plans missing-default repair deterministically", () => {
    const rows = [
      legacyRow({
        _id: "earliest-b",
        isDefault: false,
        createdAt: "2026-08-09T00:00:00.000Z",
        updatedAt: "2026-08-14T00:00:00.000Z",
      }),
      legacyRow({
        _id: "later",
        isDefault: false,
        createdAt: "2026-08-11T00:00:00.000Z",
        updatedAt: "2026-08-12T00:00:00.000Z",
      }),
      legacyRow({
        _id: "earliest-a",
        isDefault: false,
        createdAt: "2026-08-09T00:00:00.000Z",
        updatedAt: "2026-08-13T00:00:00.000Z",
      }),
    ]
    const first = planLegacyAddressV2Migration(rows)
    const second = planLegacyAddressV2Migration(rows)
    expect(first).toEqual(second)
    expect(
      first.items.find(
        ({ classification }) => classification === "DEFAULT_REPAIR_REQUIRED"
      )?.opaqueId
    ).toBe("earliest-a")
  })

  it("fails closed when migration ordering facts are missing or invalid", () => {
    const plan = planLegacyAddressV2Migration([
      legacyRow({ _id: "missing-created", createdAt: undefined }),
      legacyRow({ _id: "invalid-created", createdAt: "not-a-date" }),
      legacyRow({
        _id: "created-after-updated",
        createdAt: "2026-08-14T00:00:00.000Z",
        updatedAt: "2026-08-13T00:00:00.000Z",
      }),
      legacyRow({
        _id: "noncanonical-date",
        createdAt: "2026-08-10",
      }),
    ])
    expect(plan.items).toEqual(
      expect.arrayContaining(
        [
          "missing-created",
          "invalid-created",
          "created-after-updated",
          "noncanonical-date",
        ].map((opaqueId) =>
          expect.objectContaining({
            opaqueId,
            classification: "CORRUPT_OR_UNCLASSIFIED",
            reasonCodes: ["ROW_SHAPE_CORRUPT"],
          })
        )
      )
    )
  })

  it("fails corrupt rows closed and emits no raw PII in summaries", () => {
    const plan = planLegacyAddressV2Migration([
      null,
      legacyRow({
        _id: "unsafe id containing spaces",
        label: "Secret label marker",
        phone: "+966559999999",
        line1: "Secret address marker",
      }),
    ])
    expect(plan.items.map(({ classification }) => classification)).toEqual([
      "CORRUPT_OR_UNCLASSIFIED",
      "CORRUPT_OR_UNCLASSIFIED",
    ])
    const serialized = JSON.stringify(plan)
    expect(serialized).not.toMatch(
      /Secret label marker|Secret address marker|\+966559999999/
    )
    expect(plan.items[1]?.opaqueId).toBe("legacy-row-2")
  })

  it("has no database, URI, network, or apply mode", () => {
    const source = readFileSync(
      resolve("lib/account/addresses/migration.ts"),
      "utf8"
    )
    expect(source).not.toMatch(/mongodb|MongoClient|DATABASE_URL|MONGODB_URI/i)
    expect(source).not.toMatch(/\bfetch\s*\(|axios|applyMigration|apply mode/i)
  })
})
