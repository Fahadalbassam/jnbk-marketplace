import type { MongoClient } from "mongodb"

import type { IndexDefinition } from "@/lib/db/index-manifest"
import { listCollectionIndexes } from "@/lib/db/identity-index-tool"
import { planIndexes } from "@/lib/db/index-planner"

/**
 * Returns true when every ACTIVE index in the manifest is satisfied in the
 * live database. Extra ("unexpected") indexes that are not in the desired
 * manifest do not block readiness — they may be reserved-inactive entries,
 * legacy operator indexes, or indexes from a future migration.
 *
 * Blocking conditions (required active indexes only):
 *  - "missing"                        → an active index is absent
 *  - "different"                      → keys/options differ from manifest
 *  - "unsafe-change-requires-review"  → options differ in a way requiring DBA review
 */
export async function evaluateIndexManifestSatisfied(
  client: MongoClient,
  dbName: string,
  manifest: readonly IndexDefinition[]
): Promise<boolean> {
  if (manifest.length === 0) {
    return true
  }

  const existingByCollection = new Map<
    string,
    Awaited<ReturnType<typeof listCollectionIndexes>>
  >()

  for (const collection of new Set(manifest.map((item) => item.collection))) {
    existingByCollection.set(
      collection,
      await listCollectionIndexes(client, dbName, collection)
    )
  }

  const plan = planIndexes(manifest, [...existingByCollection.values()].flat())

  const blocking = plan.items.some(
    (item) =>
      item.status === "different" ||
      item.status === "unsafe-change-requires-review"
  )

  return !blocking && (plan.summary.missing ?? 0) === 0
}
