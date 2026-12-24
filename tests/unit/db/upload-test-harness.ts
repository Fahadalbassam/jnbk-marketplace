import type {
  ClientSession,
  Collection,
  Db,
  Document,
  Filter,
  MongoClient,
} from "mongodb"

import { parseInternalUserId } from "@/lib/db/object-id"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  digestUploadParentAuthority,
} from "@/lib/uploads/canonical"
import type { UploadResolvedParent } from "@/lib/uploads/contracts"
import {
  recomputeUploadPurposePolicyDigest,
  type UploadPurposePolicy,
} from "@/lib/uploads/policy"
import {
  recomputeUploadEvidenceRetentionPolicyDigest,
  recomputeUploadRetentionPolicyDigest,
  type UploadEvidenceRetentionPolicy,
  type UploadRetentionPolicy,
} from "@/lib/uploads/retention"
import type { UploadRuntimeAuthority } from "@/lib/uploads/runtime-boundary"

export const TEST_OWNER_ID = parseInternalUserId(
  "11111111-1111-4111-8111-111111111111"
)
export const TEST_OTHER_USER_ID = parseInternalUserId(
  "22222222-2222-4222-8222-222222222222"
)
export const TEST_PARENT_ID = "33333333-3333-4333-8333-333333333333"

export function uploadTestContext(
  actorUserId = TEST_OWNER_ID,
  suffix = "001"
): RepositoryContext {
  return Object.freeze({
    requestId: `req_${suffix}`,
    correlationId: `corr_${suffix}`,
    actorUserId,
    securityVersion: 1,
  })
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

function valueAt(document: Record<string, unknown>, path: string): unknown {
  let current: unknown = document
  for (const segment of path.split(".")) {
    if (
      current === null ||
      typeof current !== "object" ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

function equal(left: unknown, right: unknown): boolean {
  if (left instanceof Date && right instanceof Date) {
    return left.getTime() === right.getTime()
  }
  if (
    left !== null &&
    right !== null &&
    typeof left === "object" &&
    typeof right === "object"
  ) return JSON.stringify(left) === JSON.stringify(right)
  return Object.is(left, right)
}

function conditionMatches(actual: unknown, expected: unknown): boolean {
  if (
    expected !== null &&
    typeof expected === "object" &&
    !Array.isArray(expected) &&
    !(expected instanceof Date)
  ) {
    const operations = expected as Record<string, unknown>
    const keys = Object.keys(operations)
    if (keys.some((key) => key.startsWith("$"))) {
      return keys.every((operation) => {
        const operand = operations[operation]
        switch (operation) {
          case "$eq":
            return equal(actual, operand)
          case "$gt":
            return actual instanceof Date && operand instanceof Date
              ? actual.getTime() > operand.getTime()
              : (actual as number) > (operand as number)
          case "$gte":
            return actual instanceof Date && operand instanceof Date
              ? actual.getTime() >= operand.getTime()
              : (actual as number) >= (operand as number)
          case "$lt":
            return actual instanceof Date && operand instanceof Date
              ? actual.getTime() < operand.getTime()
              : (actual as number) < (operand as number)
          case "$lte":
            return actual instanceof Date && operand instanceof Date
              ? actual.getTime() <= operand.getTime()
              : (actual as number) <= (operand as number)
          case "$in":
            return Array.isArray(operand) &&
              operand.some((candidate) => equal(actual, candidate))
          case "$nin":
            return Array.isArray(operand) &&
              !operand.some((candidate) => equal(actual, candidate))
          case "$ne":
            return !equal(actual, operand)
          case "$type":
            return operand === "string"
              ? typeof actual === "string"
              : operand === "date"
                ? actual instanceof Date
                : false
          default:
            return false
        }
      })
    }
  }
  return equal(actual, expected)
}

function matches(
  document: Record<string, unknown>,
  filter: Filter<Document> | undefined
): boolean {
  if (!filter) return true
  return Object.entries(filter as Record<string, unknown>).every(
    ([path, expected]) => conditionMatches(valueAt(document, path), expected)
  )
}

function project(
  document: Record<string, unknown>,
  projection?: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  if (!projection) return clone(document)
  const result: Record<string, unknown> = {}
  for (const [key, included] of Object.entries(projection)) {
    if (included === 1 && Object.prototype.hasOwnProperty.call(document, key)) {
      result[key] = clone(document[key])
    }
  }
  return result
}

function compareForSort(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
  sort: Readonly<Record<string, 1 | -1>>
): number {
  for (const [path, direction] of Object.entries(sort)) {
    const a = valueAt(left, path)
    const b = valueAt(right, path)
    const aValue = a instanceof Date ? a.getTime() : a
    const bValue = b instanceof Date ? b.getTime() : b
    if (aValue === bValue) continue
    return (aValue as string | number) < (bValue as string | number)
      ? -direction
      : direction
  }
  return 0
}

function setPath(
  document: Record<string, unknown>,
  path: string,
  value: unknown
): void {
  const segments = path.split(".")
  let current = document
  for (const segment of segments.slice(0, -1)) {
    if (
      current[segment] === null ||
      typeof current[segment] !== "object" ||
      Array.isArray(current[segment])
    ) current[segment] = {}
    current = current[segment] as Record<string, unknown>
  }
  current[segments.at(-1)!] = clone(value)
}

function duplicateKeyError(): { name: "MongoServerError"; code: 11000 } {
  return { name: "MongoServerError", code: 11000 }
}

function indexPredicateMatches(
  predicate: Readonly<Record<string, unknown>> | undefined,
  document: Record<string, unknown>
): boolean {
  return (
    predicate === undefined ||
    Object.entries(predicate).every(([path, expected]) =>
      conditionMatches(valueAt(document, path), expected)
    )
  )
}

function uniqueConflict(
  collectionName: string,
  candidate: Record<string, unknown>,
  documents: readonly Record<string, unknown>[]
): boolean {
  if (documents.some((document) => equal(document._id, candidate._id))) return true
  return INDEX_MANIFEST.filter(
    (definition) =>
      definition.collection === collectionName &&
      definition.unique === true &&
      indexPredicateMatches(definition.partialFilterExpression, candidate)
  ).some((definition) => {
    const candidateKey = Object.keys(definition.keys).map((path) =>
      valueAt(candidate, path)
    )
    return documents.some(
      (document) =>
        indexPredicateMatches(definition.partialFilterExpression, document) &&
        candidateKey.every((value, index) =>
          equal(
            value,
            valueAt(document, Object.keys(definition.keys)[index]!)
          )
        )
    )
  })
}

type FailureOperation =
  | "findOne"
  | "find"
  | "insertOne"
  | "updateOne"
  | "findOneAndUpdate"

type SyntheticSessionState = {
  active: boolean
  operationActive: boolean
  poisoned: boolean
  didWrite: boolean
  pendingExternalCommit:
    | Readonly<Record<string, readonly Record<string, unknown>[]>>
    | null
}

export type UploadTestHarness = ReturnType<typeof createUploadTestHarness>

export function createUploadTestHarness() {
  let store = new Map<string, Record<string, unknown>[]>()
  const failures = new Map<string, number>()
  const duplicateRaces = new Map<
    string,
    Readonly<Record<string, readonly Record<string, unknown>[]>>
  >()
  let transactionTail: Promise<void> = Promise.resolve()
  const sessionStates = new WeakMap<object, SyntheticSessionState>()
  let operationObserver:
    | ((
        collectionName: string,
        operation: FailureOperation
      ) => void | Promise<void>)
    | null = null
  let transactionCount = 0

  const stateFor = (session: ClientSession | undefined) =>
    session ? sessionStates.get(session as object) : undefined

  const runOperation = async <T>(
    session: ClientSession | undefined,
    run: () => T | Promise<T>
  ): Promise<T> => {
    const state = stateFor(session)
    if (!state?.active) return run()
    if (state.operationActive) {
      throw new Error("synthetic Mongo session rejects parallel operations")
    }
    state.operationActive = true
    await Promise.resolve()
    try {
      return run()
    } finally {
      state.operationActive = false
    }
  }

  const collectionDocuments = (name: string) => {
    let documents = store.get(name)
    if (!documents) {
      documents = []
      store.set(name, documents)
    }
    return documents
  }

  const consumeFailure = (
    name: string,
    operation: FailureOperation,
    state: SyntheticSessionState | undefined
  ) => {
    if (state?.poisoned) {
      throw new Error("synthetic aborted transaction cannot be reused")
    }
    const key = `${name}:${operation}`
    const remaining = failures.get(key) ?? 0
    if (remaining > 0) {
      failures.set(key, remaining - 1)
      throw new Error("synthetic mongo failure containing secret internals")
    }
  }

  const consumeDuplicateRace = (
    name: string,
    operation: FailureOperation,
    state: SyntheticSessionState | undefined
  ): boolean => {
    const key = `${name}:${operation}`
    const externalCommit = duplicateRaces.get(key)
    if (!externalCommit) return false
    duplicateRaces.delete(key)
    if (!state) throw new Error("Synthetic duplicate race requires a session")
    state.pendingExternalCommit = externalCommit
    state.poisoned = true
    return true
  }

  const fakeCollection = (name: string) => {
    const api = {
      async findOne(
        filter: Filter<Document>,
        options?: {
          projection?: Readonly<Record<string, unknown>>
          session?: ClientSession
        }
      ) {
        return runOperation(options?.session, async () => {
          await operationObserver?.(name, "findOne")
          consumeFailure(name, "findOne", stateFor(options?.session))
          const found = collectionDocuments(name).find((item) =>
            matches(item, filter)
          )
          return found ? project(found, options?.projection) : null
        })
      },
      find(
        filter: Filter<Document>,
        options?: {
          projection?: Readonly<Record<string, unknown>>
          session?: ClientSession
        }
      ) {
        let sortSpec: Readonly<Record<string, 1 | -1>> | undefined
        const cursor = {
          sort(spec: Readonly<Record<string, 1 | -1>>) {
            sortSpec = spec
            return cursor
          },
          async toArray() {
            return runOperation(options?.session, async () => {
              await operationObserver?.(name, "find")
              consumeFailure(name, "find", stateFor(options?.session))
              const found = collectionDocuments(name).filter((item) =>
                matches(item, filter)
              )
              if (sortSpec) {
                found.sort((a, b) => compareForSort(a, b, sortSpec!))
              }
              return found.map((item) => project(item, options?.projection))
            })
          },
        }
        return cursor
      },
      async insertOne(
        document: Record<string, unknown>,
        options?: { session?: ClientSession }
      ) {
        return runOperation(options?.session, async () => {
          await operationObserver?.(name, "insertOne")
          const state = stateFor(options?.session)
          consumeFailure(name, "insertOne", state)
          if (consumeDuplicateRace(name, "insertOne", state)) {
            throw duplicateKeyError()
          }
          const candidate = clone(document)
          const documents = collectionDocuments(name)
          if (uniqueConflict(name, candidate, documents)) {
            throw duplicateKeyError()
          }
          documents.push(candidate)
          if (state) state.didWrite = true
          return { acknowledged: true, insertedId: candidate._id }
        })
      },
      async updateOne(
        filter: Filter<Document>,
        update: {
          $set?: Record<string, unknown>
          $inc?: Record<string, number>
        },
        options?: { session?: ClientSession }
      ) {
        return runOperation(options?.session, async () => {
          await operationObserver?.(name, "updateOne")
          const state = stateFor(options?.session)
          consumeFailure(name, "updateOne", state)
          const documents = collectionDocuments(name)
          const index = documents.findIndex((item) => matches(item, filter))
          if (index < 0) {
            return {
              acknowledged: true,
              matchedCount: 0,
              modifiedCount: 0,
            }
          }
          const after = clone(documents[index]!)
          for (const [path, value] of Object.entries(update.$set ?? {})) {
            setPath(after, path, value)
          }
          for (const [path, increment] of Object.entries(update.$inc ?? {})) {
            const current = valueAt(after, path)
            if (typeof current !== "number") {
              throw new TypeError("Cannot increment a non-number")
            }
            setPath(after, path, current + increment)
          }
          const others = documents.filter(
            (_, candidateIndex) => candidateIndex !== index
          )
          if (uniqueConflict(name, after, others)) throw duplicateKeyError()
          documents[index] = after
          if (state) state.didWrite = true
          return {
            acknowledged: true,
            matchedCount: 1,
            modifiedCount: 1,
          }
        })
      },
      async findOneAndUpdate(
        filter: Filter<Document>,
        update: {
          $set?: Record<string, unknown>
          $inc?: Record<string, number>
        },
        options?: {
          projection?: Readonly<Record<string, unknown>>
          returnDocument?: "after" | "before"
          session?: ClientSession
        }
      ) {
        return runOperation(options?.session, async () => {
          await operationObserver?.(name, "findOneAndUpdate")
          const state = stateFor(options?.session)
          consumeFailure(name, "findOneAndUpdate", state)
          if (consumeDuplicateRace(name, "findOneAndUpdate", state)) {
            throw duplicateKeyError()
          }
          const documents = collectionDocuments(name)
          const index = documents.findIndex((item) => matches(item, filter))
          if (index < 0) return null
          const before = clone(documents[index]!)
          const after = clone(documents[index]!)
          for (const [path, value] of Object.entries(update.$set ?? {})) {
            setPath(after, path, value)
          }
          for (const [path, increment] of Object.entries(update.$inc ?? {})) {
            const current = valueAt(after, path)
            if (typeof current !== "number") {
              throw new TypeError("Cannot increment a non-number")
            }
            setPath(after, path, current + increment)
          }
          const others = documents.filter(
            (_, candidateIndex) => candidateIndex !== index
          )
          if (uniqueConflict(name, after, others)) throw duplicateKeyError()
          documents[index] = after
          if (state) state.didWrite = true
          return project(
            options?.returnDocument === "before" ? before : after,
            options?.projection
          )
        })
      },
    }
    return api as unknown as Collection
  }

  const db = {
    collection(name: string) {
      return fakeCollection(name)
    },
  } as unknown as Db

  const syntheticClient = (serializeTransactions: boolean) =>
    ({
      startSession() {
        const state: SyntheticSessionState = {
          active: false,
          operationActive: false,
          poisoned: false,
          didWrite: false,
          pendingExternalCommit: null,
        }
        const session = {
          inTransaction: () => state.active,
          async withTransaction(run: () => Promise<void>) {
            let release = () => {}
            if (serializeTransactions) {
              const previous = transactionTail
              transactionTail = new Promise<void>((resolve) => {
                release = resolve
              })
              await previous
            }
            const snapshot = clone(
              [...store.entries()] as [string, Record<string, unknown>[]][]
            )
            transactionCount += 1
            state.poisoned = false
            state.operationActive = false
            state.didWrite = false
            state.pendingExternalCommit = null
            state.active = true
            try {
              await run()
            } catch (error) {
              if (state.didWrite) store = new Map(snapshot)
              const externalCommit = state.pendingExternalCommit
              if (externalCommit) {
                for (const [name, documents] of Object.entries(
                  externalCommit
                ) as [string, readonly Record<string, unknown>[]][]) {
                  const existing = collectionDocuments(name)
                  for (const document of documents) {
                    if (
                      !existing.some((item) => equal(item._id, document._id))
                    ) {
                      existing.push(clone(document))
                    }
                  }
                }
              }
              throw error
            } finally {
              state.active = false
              state.operationActive = false
              state.poisoned = false
              state.didWrite = false
              state.pendingExternalCommit = null
              release()
            }
          },
          async endSession() {},
        }
        sessionStates.set(session, state)
        return session as unknown as ClientSession
      },
    }) as unknown as MongoClient

  const client = syntheticClient(true)
  const overlappingClient = syntheticClient(false)

  return Object.freeze({
    db,
    client,
    overlappingClient,
    documents(name: string): readonly Record<string, unknown>[] {
      return clone(collectionDocuments(name))
    },
    replace(name: string, id: string, value: Record<string, unknown>): void {
      const documents = collectionDocuments(name)
      const index = documents.findIndex((item) => item._id === id)
      if (index < 0) throw new Error("Missing test document")
      documents[index] = clone(value)
    },
    failNext(name: string, operation: FailureOperation, count = 1): void {
      failures.set(`${name}:${operation}`, count)
    },
    raceNextDuplicate(
      name: string,
      operation: FailureOperation,
      externalCommit: Readonly<
        Record<string, readonly Record<string, unknown>[]>
      >
    ): void {
      duplicateRaces.set(`${name}:${operation}`, clone(externalCommit))
    },
    transactionCount(): number {
      return transactionCount
    },
    observeOperations(
      observer: (
        collectionName: string,
        operation: FailureOperation
      ) => void | Promise<void>
    ): void {
      operationObserver = observer
    },
  })
}

export function createUploadRuntimeAuthority(input?: Readonly<{
  actorUserId?: typeof TEST_OWNER_ID
  ownerUserId?: typeof TEST_OWNER_ID
  parentVersion?: number
  retentionPeriodMs?: number
  intentTtlMs?: number
  deliveryAuthorizationTtlMs?: number
}>): UploadRuntimeAuthority {
  const actorUserId = input?.actorUserId ?? TEST_OWNER_ID
  const ownerUserId = input?.ownerUserId ?? TEST_OWNER_ID
  const maximumExposure = "public-derivative" as const
  const parentFacts = Object.freeze({
    purpose: "avatar" as const,
    actorUserId,
    ownerUserId,
    parentType: "account_profile" as const,
    parentId: TEST_PARENT_ID,
    parentVersion: input?.parentVersion ?? 1,
    relationship: "OWNER" as const,
    resolvedAtIso: "2026-08-24T00:00:00.000Z",
  })
  const exactParent: UploadResolvedParent = Object.freeze({
    ...parentFacts,
    authorityDigest: digestUploadParentAuthority(parentFacts),
  })
  const purposeFacts = Object.freeze({
    purpose: "avatar" as const,
    runtimeEnabled: true,
    policyVersion: "avatar-policy-v1",
    exposureClass: maximumExposure,
    maximumExposure,
    allowedParentTypes: Object.freeze(["account_profile"] as const),
    allowedDeclaredMimeTypes: Object.freeze(["image/png"] as const),
    maxSizeBytes: 1_000_000,
    maxActiveCount: 10,
    intentTtlMs: input?.intentTtlMs ?? 60_000,
    deliveryAuthorizationTtlMs:
      input?.deliveryAuthorizationTtlMs ?? 30_000,
    governancePolicyVersion: "avatar-governance-v1",
    requiredDecisions: Object.freeze([
      Object.freeze({
        decisionType: "MALWARE_SCAN" as const,
        policyId: "malware-policy",
        policyVersion: "v1",
      }),
    ]),
    targetRules: Object.freeze([
      Object.freeze({
        role: "PRIVATE_FINAL" as const,
        variants: Object.freeze(["PRIMARY"] as const),
        relationships: Object.freeze(["IDENTITY_PRIVATE"] as const),
        detectedMimeTypes: Object.freeze(["image/png"] as const),
        transformPolicyId: "identity-copy",
        transformPolicyVersion: "v1",
        transformParametersDigests: Object.freeze([null] as const),
        bindingPolicyId: "test-finalization",
        bindingPolicyVersion: "v1",
        required: true,
      }),
      Object.freeze({
        role: "PUBLIC_DERIVATIVE" as const,
        variants: Object.freeze(["PREVIEW", "THUMBNAIL"] as const),
        relationships: Object.freeze([
          "SANITIZED_DERIVATIVE",
          "THUMBNAIL_DERIVATIVE",
        ] as const),
        detectedMimeTypes: Object.freeze(["image/png"] as const),
        transformPolicyId: "avatar-sanitize",
        transformPolicyVersion: "v1",
        transformParametersDigests: Object.freeze(["d".repeat(64)]),
        bindingPolicyId: "test-finalization",
        bindingPolicyVersion: "v1",
        required: false,
      }),
    ]),
    retentionPolicyVersion: "avatar-retention-v1",
    retentionClass: "avatar-retention",
  })
  const purposePolicy: UploadPurposePolicy = Object.freeze({
    ...purposeFacts,
    policyDigest: recomputeUploadPurposePolicyDigest(purposeFacts),
  })
  const retentionFacts = Object.freeze({
    purpose: "avatar" as const,
    policyVersion: "avatar-retention-v1",
    retentionClass: "avatar-retention",
    authorityEpoch: 1,
    approvalState: "APPROVED" as const,
    retentionPeriodMs: input?.retentionPeriodMs ?? 1,
    rootPurgeDelayMs: 86_400_000,
    maximumExposure,
    holdBehavior: "BLOCK_DELETION" as const,
    deletionBehavior: "GOVERNED_TOMBSTONE" as const,
  })
  const retentionPolicy: UploadRetentionPolicy = Object.freeze({
    ...retentionFacts,
    policyDigest: recomputeUploadRetentionPolicyDigest(retentionFacts),
  })
  const evidenceFacts = Object.freeze({
    retentionClass: "upload-security-evidence",
    policyVersion: "upload-evidence-v1",
    authorityEpoch: 1,
    evidencePurgeAfter: null,
  })
  const evidenceRetentionPolicy: UploadEvidenceRetentionPolicy = Object.freeze({
    ...evidenceFacts,
    policyDigest: recomputeUploadEvidenceRetentionPolicyDigest(evidenceFacts),
  })
  return Object.freeze({
    purposePolicy,
    retentionPolicy,
    evidenceRetentionPolicy,
    parent: exactParent,
  })
}
