import { describe, expect, it } from "vitest"

import {
  assertWritableCollection,
  COLLECTION_NAMES,
  COLLECTION_REGISTRY,
  getCollectionEntry,
  RESERVED_MONETIZATION_COLLECTION_NAMES,
} from "@/lib/db/collection-names"
import { ReservedCollectionError } from "@/lib/db/errors"

describe("collection registry", () => {
  it("registers all 57 approved collections exactly once", () => {
    expect(COLLECTION_NAMES).toHaveLength(57)
    expect(Object.keys(COLLECTION_REGISTRY)).toHaveLength(57)
    expect(COLLECTION_NAMES).toEqual(
      expect.arrayContaining([
        "service_publication_fences",
        "upload_references",
        "upload_holds",
        "upload_governance_work",
        "checkout_sessions",
      ])
    )

    for (const name of COLLECTION_NAMES) {
      expect(COLLECTION_REGISTRY[name].name).toBe(name)
    }
  })

  it("marks monetization collections as reserved and write-disabled", () => {
    expect(RESERVED_MONETIZATION_COLLECTION_NAMES).toHaveLength(6)

    for (const name of RESERVED_MONETIZATION_COLLECTION_NAMES) {
      const entry = getCollectionEntry(name)
      expect(entry.category).toBe("inactive_reserved_monetization")
      expect(entry.writesEnabled).toBe(false)
      expect(() => assertWritableCollection(name)).toThrow(
        ReservedCollectionError
      )
    }
  })

  it("keeps active core and security/governance collections writable", () => {
    const writable = COLLECTION_NAMES.filter(
      (name) =>
        !(RESERVED_MONETIZATION_COLLECTION_NAMES as readonly string[]).includes(
          name
        )
    )

    for (const name of writable) {
      expect(getCollectionEntry(name).writesEnabled).toBe(true)
      expect(() => assertWritableCollection(name)).not.toThrow()
    }

    expect(getCollectionEntry("service_publication_fences")).toEqual({
      name: "service_publication_fences",
      category: "active_core",
      writesEnabled: true,
    })
  })
})
