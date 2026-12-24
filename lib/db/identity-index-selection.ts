import type { CollectionName } from "@/lib/db/collection-names"
import type { IndexDefinition } from "@/lib/db/index-manifest"

export const IDENTITY_INDEX_COLLECTIONS = ["users", "identity_links"] as const satisfies readonly CollectionName[]

export type IdentityIndexCollection = (typeof IDENTITY_INDEX_COLLECTIONS)[number]

export function isIdentityIndexCollection(
  collection: CollectionName
): collection is IdentityIndexCollection {
  return (IDENTITY_INDEX_COLLECTIONS as readonly string[]).includes(collection)
}

export function selectIdentityIndexes(
  manifest: readonly IndexDefinition[]
): readonly IndexDefinition[] {
  return Object.freeze(
    manifest.filter((definition) => isIdentityIndexCollection(definition.collection))
  )
}
