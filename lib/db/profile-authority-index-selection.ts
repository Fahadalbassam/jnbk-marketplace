import "server-only"

import type { CollectionName } from "@/lib/db/collection-names"
import type { IndexDefinition } from "@/lib/db/index-manifest"

export const PROFILE_AUTHORITY_INDEX_COLLECTIONS = Object.freeze([
  "profiles",
  "audit_events",
  "auth_callback_idempotency",
] as const satisfies readonly CollectionName[])

export const PROFILE_AUTHORITY_INDEX_NAMES = Object.freeze([
  "uq_profiles_retained_handle",
  "uq_profiles_user",
  "ix_profiles_public_discovery",
  "ix_profiles_purge",
  "ix_audit_request_time",
  "ix_audit_correlation_time",
  "ix_audit_actor_time",
  "ix_audit_target_time",
  "ix_audit_action_time",
  "uq_audit_source_event",
  "ttl_audit_purge",
  "uq_auth_callback_idempotency_principal",
  "ix_auth_callback_idempotency_expires",
] as const)

export type ProfileAuthorityIndexCollection =
  (typeof PROFILE_AUTHORITY_INDEX_COLLECTIONS)[number]

const PROFILE_AUTHORITY_COLLECTION_SET = new Set<CollectionName>(
  PROFILE_AUTHORITY_INDEX_COLLECTIONS
)

export function selectProfileAuthorityIndexes(
  manifest: readonly IndexDefinition[]
): readonly IndexDefinition[] {
  const byName = new Map(
    manifest.map((definition) => [definition.name, definition])
  )
  const selected = PROFILE_AUTHORITY_INDEX_NAMES.map((name) => {
    const definition = byName.get(name)
    if (
      !definition ||
      !PROFILE_AUTHORITY_COLLECTION_SET.has(definition.collection) ||
      definition.reservedInactive
    ) {
      throw new Error(
        `Profile authority index manifest entry is unavailable: ${name}`
      )
    }
    return definition
  })

  return Object.freeze(selected)
}
