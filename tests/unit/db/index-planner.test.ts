import { describe, expect, it } from "vitest"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  assertNoIndexApplyCapability,
  INDEX_APPLY_FORBIDDEN,
  planIndexes,
  type ExistingIndexMetadata,
} from "@/lib/db/index-planner"

describe("index planner", () => {
  it("classifies satisfied, missing, different, unexpected, and unsafe indexes", () => {
    const desired = INDEX_MANIFEST.slice(0, 2)
    const existing: ExistingIndexMetadata[] = [
      {
        name: desired[0]!.name,
        key: desired[0]!.keys,
        unique: desired[0]!.unique,
        partialFilterExpression: desired[0]!.partialFilterExpression,
      },
      {
        name: desired[1]!.name,
        key: { different: 1 },
      },
      {
        name: "unexpected_legacy_index",
        key: { legacy: 1 },
      },
    ]

    const plan = planIndexes(desired, existing)

    expect(plan.summary.satisfied).toBe(1)
    expect(plan.summary["unsafe-change-requires-review"]).toBe(1)
    expect(plan.summary.unexpected).toBe(1)

    const missing = plan.items.find((item) => item.status === "missing")
    expect(missing).toBeUndefined()
  })

  it("reports missing indexes when absent from metadata", () => {
    const desired = INDEX_MANIFEST.slice(0, 1)
    const plan = planIndexes(desired, [])

    expect(plan.summary.missing).toBe(1)
    expect(plan.items[0]?.status).toBe("missing")
  })

  it("treats compound key order differences as unsafe", () => {
    const desired = [
      {
        name: "ix_order_sensitive",
        collection: "users" as const,
        keys: { status: 1 as const, updatedAt: -1 as const },
      },
    ]
    const existing: ExistingIndexMetadata[] = [
      {
        name: "ix_order_sensitive",
        key: { updatedAt: -1, status: 1 },
      },
    ]

    const plan = planIndexes(desired, existing)
    expect(plan.summary["unsafe-change-requires-review"]).toBe(1)
  })

  it("does not expose index apply capability", () => {
    expect(INDEX_APPLY_FORBIDDEN).toBe(true)
    expect(() => assertNoIndexApplyCapability()).not.toThrow()
  })
})
