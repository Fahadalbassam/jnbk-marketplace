import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { selectIdentityIndexes } from "@/lib/db/identity-index-selection"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { INDEX_APPLY_FORBIDDEN } from "@/lib/db/index-planner"
import { PUBLIC_LISTING_INDEX_NAME } from "@/lib/db/repositories/public-listing.repository"

describe("M2B1 Listing index contract", () => {
  it("contains exactly the reviewed public-newest index", () => {
    const listingIndexes = INDEX_MANIFEST.filter(
      (definition) => definition.collection === "listings"
    )
    expect(listingIndexes).toEqual([
      {
        name: PUBLIC_LISTING_INDEX_NAME,
        collection: "listings",
        keys: {
          schemaVersion: 1,
          lifecycleState: 1,
          moderationState: 1,
          deletionState: 1,
          "taxonomyRelease.status": 1,
          publishedAt: -1,
          _id: 1,
        },
        partialFilterExpression: {
          schemaVersion: 1,
          lifecycleState: "PUBLISHED",
          moderationState: "APPROVED",
          deletionState: "active",
          deletedAt: null,
          publishedAt: { $type: "date" },
          "taxonomyRelease.status": "published",
        },
      },
    ])
    expect(listingIndexes[0]).not.toHaveProperty("unique")
    expect(listingIndexes[0]).not.toHaveProperty("sparse")
    expect(listingIndexes[0]).not.toHaveProperty("expireAfterSeconds")
  })

  it("removes stale listing index contracts and never selects Listing for apply", () => {
    const names = INDEX_MANIFEST.map((definition) => definition.name)
    expect(names).not.toContain("ix_listings_owner_state_updated")
    expect(names).not.toContain("ix_listings_public_category_sort")
    expect(names).not.toContain("ix_listings_public_location_sort")
    expect(names).not.toContain("uq_listings_owner_create_key")
    expect(selectIdentityIndexes(INDEX_MANIFEST)).not.toContainEqual(
      expect.objectContaining({ collection: "listings" })
    )
    expect(INDEX_APPLY_FORBIDDEN).toBe(true)
  })

  it("contains no index apply or drop capability in M2B1 modules", () => {
    const root = process.cwd()
    for (const relative of [
      "lib/db/repositories/listing-document.ts",
      "lib/db/repositories/public-listing.repository.ts",
      "lib/api/v1/public-discovery.ts",
      "app/api/v1/discovery/route.ts",
    ]) {
      const source = readFileSync(path.join(root, relative), "utf8")
      expect(source).not.toMatch(
        /\.(?:createIndex|createIndexes|dropIndex|dropIndexes)\s*\(/u
      )
    }
  })
})
