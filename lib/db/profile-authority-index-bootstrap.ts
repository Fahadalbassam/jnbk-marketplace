import "server-only"

import type { MongoClient } from "mongodb"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import type { IndexPlanResult } from "@/lib/db/index-planner"
import {
  runIdentityIndexTool,
  type IdentityIndexToolMode,
  type IdentityIndexToolResult,
} from "@/lib/db/identity-index-tool"
import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"
import {
  readProfileAuthorityInventory,
  type ProfileAuthorityInventory,
} from "@/lib/db/profile-authority-index-proof"
import {
  PROFILE_AUTHORITY_INDEX_COLLECTIONS,
  PROFILE_AUTHORITY_INDEX_NAMES,
  selectProfileAuthorityIndexes,
  type ProfileAuthorityIndexCollection,
} from "@/lib/db/profile-authority-index-selection"

export type ProfileAuthorityIndexBootstrapMode = IdentityIndexToolMode

export type ProfileAuthorityIndexBootstrapEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
  JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM?: string
}>

export const PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM_EXPECTED =
  "cluster0/jnbk_v2_dev/profile-authority-v1" as const

export type ProfileAuthorityIndexBootstrapRefusal =
  | "APP_ENV_NOT_DEVELOPMENT"
  | "DATABASE_NOT_JNBK_V2_DEV"
  | "MONGO_TARGET_POLICY_REJECTED"
  | "APPLY_CONFIRMATION_MISMATCH"
  | "INVENTORY_UNAVAILABLE"
  | "CORRUPT_PROFILE_DOCUMENTS"
  | "ORPHAN_PROFILE_DOCUMENTS"
  | "DUPLICATE_PROFILE_OWNERS"
  | "DUPLICATE_PROFILE_HANDLES"
  | "CORRUPT_AUTH_CALLBACK_IDEMPOTENCY_DOCUMENTS"
  | "DUPLICATE_AUTH_CALLBACK_PRINCIPALS"
  | "CORRUPT_AUDIT_EVENTS"
  | "DUPLICATE_AUDIT_SOURCES"
  | "INDEX_PROOF_UNAVAILABLE"
  | "INDEX_CONFLICT_OR_UNEXPECTED"
  | "DOCUMENT_COUNTS_CHANGED_DURING_APPLY"

export type SanitizedProfileAuthorityIndexProof = Readonly<{
  selectedCount: number
  summary: IndexPlanResult["summary"]
  items: readonly Readonly<{
    collection: ProfileAuthorityIndexCollection | null
    name: string
    status: IndexPlanResult["items"][number]["status"]
  }>[]
}>

export type ProfileAuthorityIndexBootstrapResult = Readonly<{
  mode: ProfileAuthorityIndexBootstrapMode
  status:
    | "DRY_RUN"
    | "ALREADY_EXACT"
    | "APPLIED"
    | "REFUSED"
    | "POST_APPLY_MISMATCH"
    | "MUTATION_UNCERTAIN"
  databaseTarget: "jnbk_v2_dev"
  inventory: ProfileAuthorityInventory | null
  indexProof: SanitizedProfileAuthorityIndexProof | null
  appliedIndexes: readonly string[]
  refusalReason: ProfileAuthorityIndexBootstrapRefusal | null
  documentCountsUnchanged: boolean | null
  documentMutationPerformed: false
  indexDeletionPerformed: false
  piiOutput: false
  secretOutput: false
}>

const SELECTED_MANIFEST = selectProfileAuthorityIndexes(INDEX_MANIFEST)
const SELECTED_INDEX_NAMES = new Set<string>(PROFILE_AUTHORITY_INDEX_NAMES)

async function runSelectedIndexTools(input: {
  client: MongoClient
  mode: IdentityIndexToolMode
}): Promise<IdentityIndexToolResult> {
  const items: IndexPlanResult["items"][number][] = []
  const applied: string[] = []
  let stopped = false
  let stopReason: string | undefined

  // The delegated planner keys live indexes by name. Keep each invocation
  // collection-scoped so an index in the wrong collection can never satisfy a
  // desired definition or hide an unexpected index.
  for (const collection of PROFILE_AUTHORITY_INDEX_COLLECTIONS) {
    const result = await runIdentityIndexTool({
      client: input.client,
      dbName: "jnbk_v2_dev",
      manifest: SELECTED_MANIFEST.filter(
        (definition) => definition.collection === collection
      ),
      mode: input.mode,
    })
    items.push(
      ...result.plan.items.map((item) =>
        Object.freeze({ ...item, collection: item.collection ?? collection })
      )
    )
    applied.push(...result.applied)
    stopped ||= result.stopped
    stopReason ??= result.stopReason

    if (input.mode === "apply" && result.stopped) break
  }

  const summary: IndexPlanResult["summary"] = Object.freeze({
    satisfied: items.filter((item) => item.status === "satisfied").length,
    missing: items.filter((item) => item.status === "missing").length,
    different: items.filter((item) => item.status === "different").length,
    unexpected: items.filter((item) => item.status === "unexpected").length,
    "unsafe-change-requires-review": items.filter(
      (item) => item.status === "unsafe-change-requires-review"
    ).length,
  })

  return Object.freeze({
    mode: input.mode,
    dbName: "jnbk_v2_dev",
    plan: Object.freeze({ items: Object.freeze(items), summary }),
    applied: Object.freeze(applied),
    stopped,
    ...(stopReason ? { stopReason } : {}),
  })
}

function baseResult(input: {
  mode: ProfileAuthorityIndexBootstrapMode
  status: ProfileAuthorityIndexBootstrapResult["status"]
  inventory: ProfileAuthorityInventory | null
  indexProof: SanitizedProfileAuthorityIndexProof | null
  appliedIndexes?: readonly string[]
  refusalReason?: ProfileAuthorityIndexBootstrapRefusal | null
  documentCountsUnchanged?: boolean | null
}): ProfileAuthorityIndexBootstrapResult {
  return Object.freeze({
    mode: input.mode,
    status: input.status,
    databaseTarget: "jnbk_v2_dev",
    inventory: input.inventory,
    indexProof: input.indexProof,
    appliedIndexes: Object.freeze([...(input.appliedIndexes ?? [])]),
    refusalReason: input.refusalReason ?? null,
    documentCountsUnchanged: input.documentCountsUnchanged ?? null,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
    piiOutput: false,
    secretOutput: false,
  })
}

function inventoryCountsEqual(
  before: ProfileAuthorityInventory,
  after: ProfileAuthorityInventory
): boolean {
  const beforeKeys = Object.keys(
    before.counters
  ) as readonly (keyof ProfileAuthorityInventory["counters"])[]
  const afterKeys = Object.keys(after.counters)
  return (
    beforeKeys.length === afterKeys.length &&
    beforeKeys.every((key) => before.counters[key] === after.counters[key])
  )
}

async function readPostApplyInventory(input: {
  db: ReturnType<MongoClient["db"]>
  before: ProfileAuthorityInventory
}): Promise<
  Readonly<{
    inventory: ProfileAuthorityInventory | null
    documentCountsUnchanged: boolean | null
  }>
> {
  try {
    const inventory = await readProfileAuthorityInventory(input.db)
    return Object.freeze({
      inventory,
      documentCountsUnchanged: inventoryCountsEqual(input.before, inventory),
    })
  } catch {
    return Object.freeze({
      inventory: null,
      documentCountsUnchanged: null,
    })
  }
}

function sanitizeIndexProof(
  result: IdentityIndexToolResult
): SanitizedProfileAuthorityIndexProof {
  return Object.freeze({
    selectedCount: SELECTED_MANIFEST.length,
    summary: result.plan.summary,
    items: Object.freeze(
      result.plan.items.map((item) => ({
        collection: sanitizeCollection(item.collection),
        name: SELECTED_INDEX_NAMES.has(item.name)
          ? item.name
          : "UNEXPECTED_INDEX_REDACTED",
        status: item.status,
      }))
    ),
  })
}

function sanitizeCollection(
  collection: string | undefined
): ProfileAuthorityIndexCollection | null {
  return collection === "profiles" ||
    collection === "audit_events" ||
    collection === "auth_callback_idempotency"
    ? collection
    : null
}

function inventoryRefusal(
  inventory: ProfileAuthorityInventory
): ProfileAuthorityIndexBootstrapRefusal | null {
  const counters = inventory.counters
  if (counters.corruptProfiles > 0) return "CORRUPT_PROFILE_DOCUMENTS"
  if (counters.orphanProfiles > 0) return "ORPHAN_PROFILE_DOCUMENTS"
  if (counters.duplicateProfileOwners > 0) return "DUPLICATE_PROFILE_OWNERS"
  if (counters.duplicateProfileHandles > 0) return "DUPLICATE_PROFILE_HANDLES"
  if (counters.corruptAuthCallbackIdempotency > 0) {
    return "CORRUPT_AUTH_CALLBACK_IDEMPOTENCY_DOCUMENTS"
  }
  if (counters.duplicateAuthCallbackPrincipals > 0) {
    return "DUPLICATE_AUTH_CALLBACK_PRINCIPALS"
  }
  if (counters.corruptAuditEvents > 0) return "CORRUPT_AUDIT_EVENTS"
  if (counters.duplicateAuditSources > 0) return "DUPLICATE_AUDIT_SOURCES"
  return null
}

function proofIsExact(proof: SanitizedProfileAuthorityIndexProof): boolean {
  return (
    proof.selectedCount === SELECTED_MANIFEST.length &&
    proof.items.length === SELECTED_MANIFEST.length &&
    proof.summary.satisfied === SELECTED_MANIFEST.length &&
    proof.summary.missing === 0 &&
    proof.summary.different === 0 &&
    proof.summary.unexpected === 0 &&
    proof.summary["unsafe-change-requires-review"] === 0
  )
}

function proofHasConflict(proof: SanitizedProfileAuthorityIndexProof): boolean {
  return (
    proof.summary.different > 0 ||
    proof.summary.unexpected > 0 ||
    proof.summary["unsafe-change-requires-review"] > 0
  )
}

export function validateProfileAuthorityIndexBootstrapEnv(
  env: ProfileAuthorityIndexBootstrapEnv,
  mode: ProfileAuthorityIndexBootstrapMode
): ProfileAuthorityIndexBootstrapRefusal | null {
  if (env.APP_ENV !== "development") return "APP_ENV_NOT_DEVELOPMENT"
  if (env.MONGODB_DB_NAME !== "jnbk_v2_dev") {
    return "DATABASE_NOT_JNBK_V2_DEV"
  }
  if (!env.MONGODB_URI) return "MONGO_TARGET_POLICY_REJECTED"
  try {
    validateMongoUriPolicy(env.MONGODB_URI, "development")
  } catch {
    return "MONGO_TARGET_POLICY_REJECTED"
  }
  if (
    mode === "apply" &&
    env.JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM !==
      PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM_EXPECTED
  ) {
    return "APPLY_CONFIRMATION_MISMATCH"
  }
  return null
}

export async function runProfileAuthorityIndexBootstrap(input: {
  client: MongoClient
  env: ProfileAuthorityIndexBootstrapEnv
  mode?: ProfileAuthorityIndexBootstrapMode
}): Promise<ProfileAuthorityIndexBootstrapResult> {
  const mode = input.mode ?? "dry-run"
  const envRefusal = validateProfileAuthorityIndexBootstrapEnv(input.env, mode)
  if (envRefusal) {
    return baseResult({
      mode,
      status: "REFUSED",
      inventory: null,
      indexProof: null,
      refusalReason: envRefusal,
    })
  }

  const db = input.client.db("jnbk_v2_dev")
  let inventory: ProfileAuthorityInventory
  try {
    inventory = await readProfileAuthorityInventory(db)
  } catch {
    return baseResult({
      mode,
      status: "REFUSED",
      inventory: null,
      indexProof: null,
      refusalReason: "INVENTORY_UNAVAILABLE",
    })
  }

  const preflightRefusal = inventoryRefusal(inventory)
  if (preflightRefusal) {
    return baseResult({
      mode,
      status: "REFUSED",
      inventory,
      indexProof: null,
      refusalReason: preflightRefusal,
    })
  }

  let preview: IdentityIndexToolResult
  try {
    preview = await runSelectedIndexTools({
      client: input.client,
      mode: "dry-run",
    })
  } catch {
    return baseResult({
      mode,
      status: "REFUSED",
      inventory,
      indexProof: null,
      refusalReason: "INDEX_PROOF_UNAVAILABLE",
    })
  }
  const previewProof = sanitizeIndexProof(preview)
  if (preview.stopped || proofHasConflict(previewProof)) {
    return baseResult({
      mode,
      status: "REFUSED",
      inventory,
      indexProof: previewProof,
      refusalReason: "INDEX_CONFLICT_OR_UNEXPECTED",
    })
  }

  if (mode === "dry-run") {
    return baseResult({
      mode,
      status: "DRY_RUN",
      inventory,
      indexProof: previewProof,
    })
  }
  if (proofIsExact(previewProof)) {
    return baseResult({
      mode,
      status: "ALREADY_EXACT",
      inventory,
      indexProof: previewProof,
      documentCountsUnchanged: true,
    })
  }

  let applied: IdentityIndexToolResult
  try {
    applied = await runSelectedIndexTools({
      client: input.client,
      mode: "apply",
    })
  } catch {
    const postApply = await readPostApplyInventory({ db, before: inventory })
    return baseResult({
      mode,
      status:
        postApply.documentCountsUnchanged === false
          ? "POST_APPLY_MISMATCH"
          : "MUTATION_UNCERTAIN",
      inventory: postApply.inventory ?? inventory,
      indexProof: previewProof,
      refusalReason:
        postApply.documentCountsUnchanged === false
          ? "DOCUMENT_COUNTS_CHANGED_DURING_APPLY"
          : null,
      documentCountsUnchanged: postApply.documentCountsUnchanged,
    })
  }
  const postApply = await readPostApplyInventory({ db, before: inventory })
  if (postApply.documentCountsUnchanged === null) {
    return baseResult({
      mode,
      status: "MUTATION_UNCERTAIN",
      inventory,
      indexProof: sanitizeIndexProof(applied),
      appliedIndexes: applied.applied,
      documentCountsUnchanged: null,
    })
  }
  if (!postApply.documentCountsUnchanged) {
    return baseResult({
      mode,
      status: "POST_APPLY_MISMATCH",
      inventory: postApply.inventory,
      indexProof: sanitizeIndexProof(applied),
      appliedIndexes: applied.applied,
      refusalReason: "DOCUMENT_COUNTS_CHANGED_DURING_APPLY",
      documentCountsUnchanged: false,
    })
  }
  if (applied.stopped) {
    return baseResult({
      mode,
      status:
        applied.applied.length === 0 &&
        proofHasConflict(sanitizeIndexProof(applied))
          ? "REFUSED"
          : "MUTATION_UNCERTAIN",
      inventory: postApply.inventory,
      indexProof: sanitizeIndexProof(applied),
      appliedIndexes: applied.applied,
      refusalReason:
        applied.applied.length === 0 &&
        proofHasConflict(sanitizeIndexProof(applied))
          ? "INDEX_CONFLICT_OR_UNEXPECTED"
          : null,
      documentCountsUnchanged: true,
    })
  }

  let readback: IdentityIndexToolResult
  try {
    readback = await runSelectedIndexTools({
      client: input.client,
      mode: "dry-run",
    })
  } catch {
    return baseResult({
      mode,
      status: "MUTATION_UNCERTAIN",
      inventory: postApply.inventory,
      indexProof: null,
      appliedIndexes: applied.applied,
      documentCountsUnchanged: true,
    })
  }
  const readbackProof = sanitizeIndexProof(readback)
  return baseResult({
    mode,
    status:
      !readback.stopped && proofIsExact(readbackProof)
        ? "APPLIED"
        : "POST_APPLY_MISMATCH",
    inventory: postApply.inventory,
    indexProof: readbackProof,
    appliedIndexes: applied.applied,
    documentCountsUnchanged: true,
  })
}
