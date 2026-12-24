import { describe, expect, it } from "vitest"

import { ACTIVE_INDEX_MANIFEST, INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { getOperationalAddressRequiredIndexManifest } from "@/lib/db/operational-address-activation-proof"

const V2_ADDRESS_INDEX_NAMES = [
  "ix_addresses_v2_owner_purpose_state_default",
  "ix_addresses_v2_owner_purpose_state_created",
  "ix_addresses_v2_reconfirm_required",
  "ix_addresses_v2_precise_pii_purge",
  "ix_addresses_v2_tombstone_purge",
] as const

describe("OperationalAddressV2 index manifest", () => {
  it("defines the exact active V2 query indexes", () => {
    const indexes = INDEX_MANIFEST.filter(({ name }) =>
      V2_ADDRESS_INDEX_NAMES.includes(
        name as (typeof V2_ADDRESS_INDEX_NAMES)[number]
      )
    )
    expect(indexes).toEqual([
      expect.objectContaining({
        name: "ix_addresses_v2_owner_purpose_state_default",
        collection: "addresses",
        keys: {
          ownerUserId: 1,
          purpose: 1,
          state: 1,
          isDefault: -1,
          updatedAt: -1,
          _id: 1,
        },
        partialFilterExpression: { schemaVersion: 2 },
      }),
      expect.objectContaining({
        name: "ix_addresses_v2_owner_purpose_state_created",
        keys: {
          ownerUserId: 1,
          purpose: 1,
          state: 1,
          createdAt: -1,
          _id: 1,
        },
      }),
      expect.objectContaining({
        name: "ix_addresses_v2_reconfirm_required",
        keys: {
          schemaVersion: 1,
          state: 1,
          reconfirmRequiredAt: 1,
          _id: 1,
        },
      }),
      expect.objectContaining({
        name: "ix_addresses_v2_precise_pii_purge",
        keys: { schemaVersion: 1, precisePiiPurgeAfter: 1, _id: 1 },
      }),
      expect.objectContaining({
        name: "ix_addresses_v2_tombstone_purge",
        keys: { schemaVersion: 1, tombstonePurgeAfter: 1, _id: 1 },
      }),
    ])
    expect(
      ACTIVE_INDEX_MANIFEST.filter(({ name }) =>
        V2_ADDRESS_INDEX_NAMES.includes(
          name as (typeof V2_ADDRESS_INDEX_NAMES)[number]
        )
      ).map(({ name }) => name)
    ).toEqual(V2_ADDRESS_INDEX_NAMES)
    expect(indexes.every((item) => item.reservedInactive === undefined)).toBe(
      true
    )
  })

  it("retrieves exactly the seven reviewed address indexes from the manifest", () => {
    expect(
      getOperationalAddressRequiredIndexManifest().map(({ name }) => name)
    ).toEqual([
      "uq_addresses_owner_purpose_default",
      "ix_addresses_owner_purpose_state",
      ...V2_ADDRESS_INDEX_NAMES,
    ])
  })

  it("retains the unique default backstop and indexes no encrypted PII", () => {
    expect(
      INDEX_MANIFEST.find(
        ({ name }) => name === "uq_addresses_owner_purpose_default"
      )
    ).toEqual(
      expect.objectContaining({
        collection: "addresses",
        keys: { ownerUserId: 1, purpose: 1, isDefault: 1 },
        unique: true,
        partialFilterExpression: { state: "active", isDefault: true },
      })
    )
    const v2Keys = V2_ADDRESS_INDEX_NAMES.flatMap((name) =>
      Object.keys(INDEX_MANIFEST.find((item) => item.name === name)!.keys)
    )
    expect(v2Keys).not.toContain("encryptedPii")
    expect(v2Keys).not.toContain("canonicalPhoneDigest")
    expect(v2Keys.join(" ")).not.toMatch(
      /cipher|phone|street|postal|coordinate/i
    )
  })
})
