import "server-only"

import type { IndexDefinition } from "@/lib/db/index-manifest"

export type IndexPlanStatus =
  | "satisfied"
  | "missing"
  | "different"
  | "unexpected"
  | "unsafe-change-requires-review"

export type ExistingIndexMetadata = Readonly<{
  name: string
  key: Readonly<Record<string, number>>
  unique?: boolean
  sparse?: boolean
  expireAfterSeconds?: number
  partialFilterExpression?: Readonly<Record<string, unknown>>
  collation?: Readonly<Record<string, unknown>>
  hidden?: boolean
}>

export type IndexPlanItem = Readonly<{
  name: string
  collection?: string
  status: IndexPlanStatus
  desired?: IndexDefinition
  existing?: ExistingIndexMetadata
  reason?: string
}>

export type IndexPlanResult = Readonly<{
  items: readonly IndexPlanItem[]
  summary: Readonly<Record<IndexPlanStatus, number>>
}>

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(",")}]`
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => a.localeCompare(b)
  )

  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`)
    .join(",")}}`
}

/** Preserve exact MongoDB key order; do not sort compound index keys. */
function serializeExactKeys(keys: Readonly<Record<string, number>>): string {
  return `{${Object.entries(keys)
    .map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`)
    .join(",")}}`
}

export function indexMetadataMatchesManifest(
  desired: IndexDefinition,
  existing: ExistingIndexMetadata
): boolean {
  return optionsMatch(desired, existing)
}

function optionsMatch(
  desired: IndexDefinition,
  existing: ExistingIndexMetadata
): boolean {
  if (serializeExactKeys(desired.keys) !== serializeExactKeys(existing.key)) {
    return false
  }

  if (Boolean(desired.unique) !== Boolean(existing.unique)) {
    return false
  }

  if (Boolean(desired.sparse) !== Boolean(existing.sparse)) {
    return false
  }

  if (
    (desired.expireAfterSeconds ?? null) !==
    (existing.expireAfterSeconds ?? null)
  ) {
    return false
  }

  if (existing.collation !== undefined || Boolean(existing.hidden)) {
    return false
  }

  const desiredPartial = desired.partialFilterExpression
    ? stableSerialize(desired.partialFilterExpression)
    : ""
  const existingPartial = existing.partialFilterExpression
    ? stableSerialize(existing.partialFilterExpression)
    : ""

  return desiredPartial === existingPartial
}

function isUnsafeChange(
  desired: IndexDefinition,
  existing: ExistingIndexMetadata
): boolean {
  if (serializeExactKeys(desired.keys) !== serializeExactKeys(existing.key)) {
    return true
  }

  if (Boolean(desired.unique) !== Boolean(existing.unique)) {
    return true
  }

  if (
    (desired.expireAfterSeconds ?? null) !==
    (existing.expireAfterSeconds ?? null)
  ) {
    return true
  }

  if (existing.collation !== undefined || Boolean(existing.hidden)) {
    return true
  }

  const desiredPartial = desired.partialFilterExpression
    ? stableSerialize(desired.partialFilterExpression)
    : ""
  const existingPartial = existing.partialFilterExpression
    ? stableSerialize(existing.partialFilterExpression)
    : ""

  return desiredPartial !== existingPartial
}

export function planIndexes(
  desired: readonly IndexDefinition[],
  existing: readonly ExistingIndexMetadata[]
): IndexPlanResult {
  const existingByName = new Map(existing.map((item) => [item.name, item]))
  const desiredNames = new Set(desired.map((item) => item.name))
  const items: IndexPlanItem[] = []

  for (const definition of desired) {
    const current = existingByName.get(definition.name)

    if (!current) {
      items.push({
        name: definition.name,
        collection: definition.collection,
        status: "missing",
        desired: definition,
      })
      continue
    }

    if (optionsMatch(definition, current)) {
      items.push({
        name: definition.name,
        collection: definition.collection,
        status: "satisfied",
        desired: definition,
        existing: current,
      })
      continue
    }

    if (isUnsafeChange(definition, current)) {
      items.push({
        name: definition.name,
        collection: definition.collection,
        status: "unsafe-change-requires-review",
        desired: definition,
        existing: current,
        reason: "Index options differ in a way that requires manual review",
      })
      continue
    }

    items.push({
      name: definition.name,
      collection: definition.collection,
      status: "different",
      desired: definition,
      existing: current,
      reason: "Index metadata differs from manifest",
    })
  }

  for (const current of existing) {
    if (current.name === "_id_") {
      continue
    }

    if (!desiredNames.has(current.name)) {
      items.push({
        name: current.name,
        status: "unexpected",
        existing: current,
        reason: "Index exists in database but is not in manifest",
      })
    }
  }

  const summary: Record<IndexPlanStatus, number> = {
    satisfied: 0,
    missing: 0,
    different: 0,
    unexpected: 0,
    "unsafe-change-requires-review": 0,
  }

  for (const item of items) {
    summary[item.status] += 1
  }

  return Object.freeze({
    items: Object.freeze(items),
    summary: Object.freeze(summary),
  })
}

export const INDEX_APPLY_FORBIDDEN = true as const

export function assertNoIndexApplyCapability(): void {
  if (!INDEX_APPLY_FORBIDDEN) {
    throw new Error("Index apply capability must remain disabled")
  }
}
