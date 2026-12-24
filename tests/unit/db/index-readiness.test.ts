import type { MongoClient } from "mongodb"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  listCollectionIndexes: vi.fn(),
}))

vi.mock("@/lib/db/identity-index-tool", () => ({
  listCollectionIndexes: mocks.listCollectionIndexes,
}))

import { evaluateIndexManifestSatisfied } from "@/lib/db/index-readiness"
import type { ExistingIndexMetadata } from "@/lib/db/index-planner"

const SYNTHETIC_COLLECTION = "health_test_col" as Parameters<
  typeof evaluateIndexManifestSatisfied
>[2][number]["collection"]

const DESIRED_INDEX = Object.freeze({
  name: "ix_health_test_required",
  collection: SYNTHETIC_COLLECTION,
  keys: Object.freeze({ userId: 1 }) as Record<string, 1 | -1>,
})

const DESIRED_INDEX_UNIQUE = Object.freeze({
  name: "ix_health_test_unique",
  collection: SYNTHETIC_COLLECTION,
  keys: Object.freeze({ email: 1 }) as Record<string, 1 | -1>,
  unique: true,
})

const mockClient = {} as MongoClient
const DB_NAME = "health_test_db"

function mockIndexesForCollection(
  indexes: ExistingIndexMetadata[]
): void {
  mocks.listCollectionIndexes.mockResolvedValue(indexes)
}

describe("evaluateIndexManifestSatisfied", () => {
  beforeEach(() => {
    mocks.listCollectionIndexes.mockReset()
  })

  it("returns true when all required active indexes are satisfied", async () => {
    mockIndexesForCollection([
      {
        name: DESIRED_INDEX.name,
        key: DESIRED_INDEX.keys as Record<string, number>,
      },
    ])

    await expect(
      evaluateIndexManifestSatisfied(mockClient, DB_NAME, [DESIRED_INDEX])
    ).resolves.toBe(true)
  })

  it("returns false when a required active index is missing", async () => {
    mockIndexesForCollection([])

    await expect(
      evaluateIndexManifestSatisfied(mockClient, DB_NAME, [DESIRED_INDEX])
    ).resolves.toBe(false)
  })

  it("returns false when a required active index has different keys", async () => {
    mockIndexesForCollection([
      { name: DESIRED_INDEX.name, key: { differentField: 1 } },
    ])

    await expect(
      evaluateIndexManifestSatisfied(mockClient, DB_NAME, [DESIRED_INDEX])
    ).resolves.toBe(false)
  })

  it("returns false when unsafe-change-requires-review applies", async () => {
    mockIndexesForCollection([
      {
        name: DESIRED_INDEX_UNIQUE.name,
        key: DESIRED_INDEX_UNIQUE.keys as Record<string, number>,
      },
    ])

    await expect(
      evaluateIndexManifestSatisfied(mockClient, DB_NAME, [DESIRED_INDEX_UNIQUE])
    ).resolves.toBe(false)
  })

  it("returns true when an unexpected extra index exists", async () => {
    mockIndexesForCollection([
      {
        name: DESIRED_INDEX.name,
        key: DESIRED_INDEX.keys as Record<string, number>,
      },
      { name: "ix_unexpected_extra", key: { unrelatedField: 1 } },
    ])

    await expect(
      evaluateIndexManifestSatisfied(mockClient, DB_NAME, [DESIRED_INDEX])
    ).resolves.toBe(true)
  })

  it("returns true when reservedInactive indexes are absent from the active manifest", async () => {
    // reservedInactive entries are filtered upstream into ACTIVE_INDEX_MANIFEST.
    // Passing only the active subset must not fail when inactive DB indexes are absent.
    mockIndexesForCollection([
      {
        name: DESIRED_INDEX.name,
        key: DESIRED_INDEX.keys as Record<string, number>,
      },
    ])

    await expect(
      evaluateIndexManifestSatisfied(mockClient, DB_NAME, [DESIRED_INDEX])
    ).resolves.toBe(true)
  })
})
