import { isDeepStrictEqual } from "node:util"

import {
  MongoServerError,
  type ClientSession,
  type Collection,
  type Db,
  type MongoClient,
} from "mongodb"

import { PhoneVerificationAuditRepository } from "@/lib/db/repositories/phone-verification-audit.repository"
import { PhoneVerificationChallengeRepository } from "@/lib/db/repositories/phone-verification-challenge.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import type {
  RepositoryContext,
  RepositoryResult,
  TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import {
  runRequiredTransaction as runProductionRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"
import type { RateLimitPolicyDefinition } from "@/lib/security/rate-limit/policies"
import { MongoRateLimitAdapter } from "@/lib/security/rate-limit/mongo-adapter"

export const PHONE_RUNTIME_MONGO_COLLECTIONS = Object.freeze({
  users: "users",
  identityLinks: "identity_links",
  webSessions: "sessions",
  challenges: "phone_verification_challenges",
  evidence: "phone_verification_evidence",
  audit: "audit_events",
  idempotency: "unsafe_command_idempotency",
  rateLimit: "rate_limit_state",
} as const)

export type PhoneRuntimeMongoCollectionName =
  | (typeof PHONE_RUNTIME_MONGO_COLLECTIONS)[keyof typeof PHONE_RUNTIME_MONGO_COLLECTIONS]
  | (string & {})

type StoredDocument = Record<string, unknown>
type FilterDocument = Record<string, unknown>
type Projection = Record<string, 0 | 1 | boolean>
type Sort = Record<string, 1 | -1>
type Store = Map<string, Map<string, StoredDocument>>

type FindOptions = Readonly<{
  projection?: Projection
  session?: ClientSession
  sort?: Sort
}>

type UpdateOptions = FindOptions &
  Readonly<{
    returnDocument?: "before" | "after"
    upsert?: boolean
  }>

type ClassicUpdate = Readonly<{
  $set?: Record<string, unknown>
  $setOnInsert?: Record<string, unknown>
  $inc?: Record<string, number>
  $unset?: Record<string, unknown>
}>

type PipelineUpdate = readonly Readonly<{
  $set?: Record<string, unknown>
  $unset?: string | readonly string[] | Record<string, unknown>
}>[]

type AnyUpdate = ClassicUpdate | PipelineUpdate

export type PhoneRuntimeMongoWriteOperation = Readonly<{
  namespace: string
  operation:
    "insertOne" | "findOneAndUpdate" | "updateOne" | "updateMany" | "deleteOne"
  transactional: boolean
}>

export type PhoneRuntimeMongoDoubleMetrics = Readonly<{
  seedCount: number
  readCount: number
  countCount: number
  transactionCount: number
  sessionCount: number
  endedSessionCount: number
  writeCount: number
  writeNamespaces: readonly string[]
  transactionWriteNamespaces: readonly string[]
  writeOperations: readonly PhoneRuntimeMongoWriteOperation[]
  phoneInsertInputExtensible: Readonly<{
    challenge: readonly boolean[]
    evidence: readonly boolean[]
  }>
  simulatedDriverIdAssignments: number
}>

export type PhoneRuntimeMongoDouble = Readonly<{
  client: MongoClient
  db: Db
  seed: (
    namespace: PhoneRuntimeMongoCollectionName,
    documents: StoredDocument | readonly StoredDocument[]
  ) => void
  read: (
    namespace: PhoneRuntimeMongoCollectionName
  ) => readonly StoredDocument[]
  count: (
    namespace: PhoneRuntimeMongoCollectionName,
    filter?: FilterDocument
  ) => number
  metrics: PhoneRuntimeMongoDoubleMetrics
  repositories: Readonly<{
    users: UserRepository
    identityLinks: IdentityLinkRepository
    webSessions: WebSessionRepository
    phoneChallenges: PhoneVerificationChallengeRepository
    phoneEvidence: PhoneVerificationEvidenceRepository
    phoneAudit: PhoneVerificationAuditRepository
    idempotency: UnsafeCommandIdempotencyRepository
  }>
  createRateLimitAdapter: (
    policies?: readonly RateLimitPolicyDefinition[],
    keyMaterial?: string
  ) => MongoRateLimitAdapter
  runRequiredTransaction: RequiredTransactionRunner
}>

const MISSING = Symbol("mongo-double-missing")
const ACTIVE_CHALLENGE_STATUSES = new Set([
  "DISPATCHING",
  "PENDING",
  "VERIFYING",
  "DELIVERY_UNCERTAIN",
  "VERIFICATION_UNCERTAIN",
])

function clone<T>(value: T): T {
  return structuredClone(value)
}

function readPath(
  document: Record<string, unknown>,
  path: string
): Readonly<{ exists: boolean; value: unknown }> {
  let current: unknown = document
  for (const segment of path.split(".")) {
    if (
      typeof current !== "object" ||
      current === null ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return { exists: false, value: MISSING }
    }
    current = (current as Record<string, unknown>)[segment]
  }
  return { exists: true, value: current }
}

function setPath(
  document: Record<string, unknown>,
  path: string,
  value: unknown
): void {
  const parts = path.split(".")
  let current = document
  for (const part of parts.slice(0, -1)) {
    const candidate = current[part]
    if (typeof candidate !== "object" || candidate === null) {
      current[part] = {}
    }
    current = current[part] as Record<string, unknown>
  }
  current[parts.at(-1)!] = clone(value)
}

function deletePath(document: Record<string, unknown>, path: string): void {
  const parts = path.split(".")
  let current: Record<string, unknown> = document
  for (const part of parts.slice(0, -1)) {
    const candidate = current[part]
    if (typeof candidate !== "object" || candidate === null) return
    current = candidate as Record<string, unknown>
  }
  delete current[parts.at(-1)!]
}

function comparable(value: unknown): unknown {
  return value instanceof Date ? value.getTime() : value
}

function compare(left: unknown, right: unknown): number {
  const normalizedLeft = comparable(left)
  const normalizedRight = comparable(right)
  if (normalizedLeft === normalizedRight) return 0
  if (normalizedLeft === MISSING) return -1
  if (normalizedRight === MISSING) return 1
  return (normalizedLeft as never) < (normalizedRight as never) ? -1 : 1
}

function resolveExpression(
  expression: unknown,
  document: StoredDocument
): unknown {
  if (typeof expression === "string" && expression.startsWith("$")) {
    return readPath(document, expression.slice(1)).value
  }
  if (Array.isArray(expression)) {
    return expression.map((entry) => resolveExpression(entry, document))
  }
  if (typeof expression !== "object" || expression === null) return expression

  const operator = expression as Record<string, unknown>
  if ("$literal" in operator) return operator.$literal
  if ("$ifNull" in operator) {
    const candidates = operator.$ifNull as readonly unknown[]
    for (const candidate of candidates) {
      const value = resolveExpression(candidate, document)
      if (value !== null && value !== undefined && value !== MISSING)
        return value
    }
    return null
  }
  if ("$add" in operator) {
    const values = (operator.$add as readonly unknown[]).map((entry) =>
      resolveExpression(entry, document)
    )
    const date = values.find((value) => value instanceof Date)
    const total = values.reduce<number>(
      (sum, value) =>
        sum + (value instanceof Date ? value.getTime() : Number(value)),
      0
    )
    return date ? new Date(total) : total
  }

  for (const name of ["$lt", "$lte", "$gt", "$gte", "$eq", "$ne"] as const) {
    if (!(name in operator)) continue
    const [left, right] = (operator[name] as readonly unknown[]).map((entry) =>
      resolveExpression(entry, document)
    )
    const order = compare(left, right)
    if (name === "$lt") return order < 0
    if (name === "$lte") return order <= 0
    if (name === "$gt") return order > 0
    if (name === "$gte") return order >= 0
    if (name === "$eq") return order === 0
    return order !== 0
  }

  return Object.fromEntries(
    Object.entries(operator).map(([key, value]) => [
      key,
      resolveExpression(value, document),
    ])
  )
}

function matchesField(
  document: StoredDocument,
  path: string,
  expected: unknown
): boolean {
  const actual = readPath(document, path)
  if (
    typeof expected !== "object" ||
    expected === null ||
    Array.isArray(expected) ||
    expected instanceof Date
  ) {
    return actual.exists && isDeepStrictEqual(actual.value, expected)
  }

  const operators = expected as Record<string, unknown>
  const operatorKeys = Object.keys(operators).filter((key) =>
    key.startsWith("$")
  )
  if (operatorKeys.length === 0) {
    return actual.exists && isDeepStrictEqual(actual.value, expected)
  }

  for (const operator of operatorKeys) {
    const operand = operators[operator]
    if (operator === "$exists") {
      if (actual.exists !== Boolean(operand)) return false
      continue
    }
    if (operator === "$in") {
      if (
        !actual.exists ||
        !(operand as readonly unknown[]).some((candidate) =>
          isDeepStrictEqual(actual.value, candidate)
        )
      ) {
        return false
      }
      continue
    }
    if (operator === "$nin") {
      if (
        actual.exists &&
        (operand as readonly unknown[]).some((candidate) =>
          isDeepStrictEqual(actual.value, candidate)
        )
      ) {
        return false
      }
      continue
    }
    if (operator === "$ne") {
      if (actual.exists && isDeepStrictEqual(actual.value, operand))
        return false
      continue
    }
    if (!actual.exists) return false
    const order = compare(actual.value, operand)
    if (operator === "$gt" && order <= 0) return false
    if (operator === "$gte" && order < 0) return false
    if (operator === "$lt" && order >= 0) return false
    if (operator === "$lte" && order > 0) return false
  }
  return true
}

function matches(document: StoredDocument, filter: FilterDocument): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    if (key === "$or") {
      if (
        !(expected as readonly FilterDocument[]).some((branch) =>
          matches(document, branch)
        )
      ) {
        return false
      }
      continue
    }
    if (key === "$and") {
      if (
        !(expected as readonly FilterDocument[]).every((branch) =>
          matches(document, branch)
        )
      ) {
        return false
      }
      continue
    }
    if (key === "$expr") {
      if (resolveExpression(expected, document) !== true) return false
      continue
    }
    if (!matchesField(document, key, expected)) return false
  }
  return true
}

function project(
  document: StoredDocument,
  projection?: Projection
): StoredDocument {
  if (!projection) return clone(document)
  const included = Object.entries(projection).filter(
    ([key, value]) => key !== "_id" && Boolean(value)
  )
  if (included.length === 0) {
    const result = clone(document)
    for (const [key, value] of Object.entries(projection)) {
      if (!value) deletePath(result, key)
    }
    return result
  }

  const result: StoredDocument = {}
  if (projection._id !== 0) {
    const id = readPath(document, "_id")
    if (id.exists) setPath(result, "_id", id.value)
  }
  for (const [path] of included) {
    const candidate = readPath(document, path)
    if (candidate.exists) setPath(result, path, candidate.value)
  }
  return result
}

function sortDocuments(
  documents: StoredDocument[],
  sort?: Sort
): StoredDocument[] {
  if (!sort) return documents
  const entries = Object.entries(sort)
  return documents.sort((left, right) => {
    for (const [path, direction] of entries) {
      const order = compare(
        readPath(left, path).value,
        readPath(right, path).value
      )
      if (order !== 0) return order * direction
    }
    return 0
  })
}

function applyClassicUpdate(
  document: StoredDocument,
  update: ClassicUpdate,
  inserting = false
): StoredDocument {
  const result = clone(document)
  if (inserting) {
    for (const [path, value] of Object.entries(update.$setOnInsert ?? {})) {
      setPath(result, path, value)
    }
  }
  for (const [path, value] of Object.entries(update.$set ?? {})) {
    setPath(result, path, value)
  }
  for (const [path, amount] of Object.entries(update.$inc ?? {})) {
    const current = readPath(result, path)
    setPath(result, path, Number(current.exists ? current.value : 0) + amount)
  }
  for (const path of Object.keys(update.$unset ?? {})) deletePath(result, path)
  return result
}

function applyPipelineUpdate(
  document: StoredDocument,
  pipeline: PipelineUpdate
): StoredDocument {
  const result = clone(document)
  for (const stage of pipeline) {
    if (stage.$set) {
      const beforeStage = clone(result)
      for (const [path, expression] of Object.entries(stage.$set)) {
        setPath(result, path, resolveExpression(expression, beforeStage))
      }
    }
    if (stage.$unset) {
      const paths = Array.isArray(stage.$unset)
        ? stage.$unset
        : typeof stage.$unset === "string"
          ? [stage.$unset]
          : Object.keys(stage.$unset)
      for (const path of paths) deletePath(result, path)
    }
  }
  return result
}

function applyUpdate(
  document: StoredDocument,
  update: AnyUpdate
): StoredDocument {
  return Array.isArray(update)
    ? applyPipelineUpdate(document, update as PipelineUpdate)
    : applyClassicUpdate(document, update as ClassicUpdate)
}

function equalityFields(filter: FilterDocument): StoredDocument {
  const result: StoredDocument = {}
  for (const [path, value] of Object.entries(filter)) {
    if (path.startsWith("$") || (typeof value === "object" && value !== null)) {
      continue
    }
    setPath(result, path, value)
  }
  return result
}

function cloneStore(store: Store): Store {
  return new Map(
    [...store.entries()].map(([namespace, collection]) => [
      namespace,
      new Map(
        [...collection.entries()].map(([key, document]) => [
          key,
          clone(document),
        ])
      ),
    ])
  )
}

function restoreStore(target: Store, snapshot: Store): void {
  target.clear()
  for (const [namespace, collection] of snapshot) {
    target.set(
      namespace,
      new Map(
        [...collection.entries()].map(([key, document]) => [
          key,
          clone(document),
        ])
      )
    )
  }
}

function duplicateKeyError(namespace: string): MongoServerError {
  const error = new MongoServerError({
    message: `E11000 duplicate key in test Mongo boundary: ${namespace}`,
  })
  error.code = 11000
  return error
}

function sameFields(
  left: StoredDocument,
  right: StoredDocument,
  fields: readonly string[]
): boolean {
  return fields.every((field) => {
    const leftValue = readPath(left, field)
    const rightValue = readPath(right, field)
    return (
      leftValue.exists &&
      rightValue.exists &&
      isDeepStrictEqual(leftValue.value, rightValue.value)
    )
  })
}

function violatesUniqueIndex(
  namespace: string,
  candidate: StoredDocument,
  existing: StoredDocument
): boolean {
  if (sameFields(candidate, existing, ["_id"])) return true
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.identityLinks) {
    return sameFields(candidate, existing, ["issuer", "subject"])
  }
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.webSessions) {
    return sameFields(candidate, existing, ["tokenDigest"])
  }
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.idempotency) {
    return sameFields(candidate, existing, [
      "actorUserId",
      "operation",
      "keyFingerprint",
    ])
  }
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.rateLimit) {
    return (
      candidate.entryType === "counter" &&
      existing.entryType === "counter" &&
      sameFields(candidate, existing, [
        "entryType",
        "policyCode",
        "scopeDigest",
        "subjectDigest",
        "windowStart",
      ])
    )
  }
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.challenges) {
    if (sameFields(candidate, existing, ["challengeId"])) return true
    if (
      ACTIVE_CHALLENGE_STATUSES.has(String(candidate.status)) &&
      ACTIVE_CHALLENGE_STATUSES.has(String(existing.status))
    ) {
      return (
        sameFields(candidate, existing, ["ownerUserId", "purpose"]) ||
        sameFields(candidate, existing, ["canonicalPhoneDigest", "purpose"])
      )
    }
  }
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.evidence) {
    if (
      sameFields(candidate, existing, ["evidenceId"]) ||
      sameFields(candidate, existing, ["challengeId"])
    ) {
      return true
    }
    return (
      candidate.status === "CURRENT" &&
      existing.status === "CURRENT" &&
      sameFields(candidate, existing, ["ownerUserId", "purpose"])
    )
  }
  if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.audit) {
    return sameFields(candidate, existing, [
      "sourceSystem",
      "sourceEventDigest",
    ])
  }
  return false
}

/**
 * A deliberately small Mongo driver boundary for phone route composition tests.
 * It performs no network, filesystem, timer, or live-database work.
 */
export function createPhoneRuntimeMongoDouble(): PhoneRuntimeMongoDouble {
  const store: Store = new Map()
  const writeNamespaces = new Set<string>()
  const transactionWriteNamespaces = new Set<string>()
  const writeOperations: PhoneRuntimeMongoWriteOperation[] = []
  const insertExtensible = {
    challenge: [] as boolean[],
    evidence: [] as boolean[],
  }
  const counters = {
    seedCount: 0,
    readCount: 0,
    countCount: 0,
    transactionCount: 0,
    sessionCount: 0,
    endedSessionCount: 0,
    writeCount: 0,
    simulatedDriverIdAssignments: 0,
  }
  let generatedId = 0

  const collectionStore = (namespace: string): Map<string, StoredDocument> => {
    let collection = store.get(namespace)
    if (!collection) {
      collection = new Map()
      store.set(namespace, collection)
    }
    return collection
  }

  const recordWrite = (
    namespace: string,
    operation: PhoneRuntimeMongoWriteOperation["operation"],
    session: ClientSession | undefined
  ): void => {
    const transactional = session?.inTransaction() === true
    counters.writeCount += 1
    writeNamespaces.add(namespace)
    if (transactional) transactionWriteNamespaces.add(namespace)
    writeOperations.push(Object.freeze({ namespace, operation, transactional }))
  }

  const assertUnique = (
    namespace: string,
    candidate: StoredDocument,
    replacingKey?: string
  ): void => {
    for (const [key, existing] of collectionStore(namespace)) {
      if (
        key !== replacingKey &&
        violatesUniqueIndex(namespace, candidate, existing)
      ) {
        throw duplicateKeyError(namespace)
      }
    }
  }

  const assignDriverId = (namespace: string, input: StoredDocument): void => {
    if (Object.prototype.hasOwnProperty.call(input, "_id")) return
    if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.challenges) {
      insertExtensible.challenge.push(Object.isExtensible(input))
    }
    if (namespace === PHONE_RUNTIME_MONGO_COLLECTIONS.evidence) {
      insertExtensible.evidence.push(Object.isExtensible(input))
    }
    generatedId += 1
    input._id = `phone-runtime-mongo-double-${generatedId}`
    counters.simulatedDriverIdAssignments += 1
  }

  const createCollection = (namespace: string): Collection<StoredDocument> => {
    const api = {
      findOne: async (
        filter: FilterDocument = {},
        options: FindOptions = {}
      ): Promise<StoredDocument | null> => {
        const candidates = sortDocuments(
          [...collectionStore(namespace).values()].filter((document) =>
            matches(document, filter)
          ),
          options.sort
        )
        return candidates[0] ? project(candidates[0], options.projection) : null
      },

      find: (filter: FilterDocument = {}, options: FindOptions = {}) => {
        let limit = Number.POSITIVE_INFINITY
        let cursorSort = options.sort
        let cursorProjection = options.projection
        const cursor = {
          sort(value: Sort) {
            cursorSort = value
            return cursor
          },
          project(value: Projection) {
            cursorProjection = value
            return cursor
          },
          limit(value: number) {
            limit = value
            return cursor
          },
          async toArray(): Promise<StoredDocument[]> {
            return sortDocuments(
              [...collectionStore(namespace).values()].filter((document) =>
                matches(document, filter)
              ),
              cursorSort
            )
              .slice(0, limit)
              .map((document) => project(document, cursorProjection))
          },
        }
        return cursor
      },

      insertOne: async (
        input: StoredDocument,
        options: Readonly<{ session?: ClientSession }> = {}
      ) => {
        recordWrite(namespace, "insertOne", options.session)
        assignDriverId(namespace, input)
        const document = clone(input)
        assertUnique(namespace, document)
        collectionStore(namespace).set(String(document._id), document)
        return Object.freeze({ acknowledged: true, insertedId: document._id })
      },

      findOneAndUpdate: async (
        filter: FilterDocument,
        update: AnyUpdate,
        options: UpdateOptions = {}
      ): Promise<StoredDocument | null> => {
        recordWrite(namespace, "findOneAndUpdate", options.session)
        const collection = collectionStore(namespace)
        const found = sortDocuments(
          [...collection.values()].filter((document) =>
            matches(document, filter)
          ),
          options.sort
        )[0]
        if (!found && !options.upsert) return null
        if (!found) {
          const base = equalityFields(filter)
          const document = applyClassicUpdate(
            base,
            update as ClassicUpdate,
            true
          )
          assignDriverId(namespace, document)
          assertUnique(namespace, document)
          collection.set(String(document._id), document)
          return options.returnDocument === "before"
            ? null
            : project(document, options.projection)
        }
        const key = String(found._id)
        const updated = applyUpdate(found, update)
        assertUnique(namespace, updated, key)
        collection.set(key, updated)
        return project(
          options.returnDocument === "before" ? found : updated,
          options.projection
        )
      },

      updateOne: async (
        filter: FilterDocument,
        update: AnyUpdate,
        options: Readonly<{ session?: ClientSession }> = {}
      ) => {
        recordWrite(namespace, "updateOne", options.session)
        const collection = collectionStore(namespace)
        const found = [...collection.values()].find((document) =>
          matches(document, filter)
        )
        if (!found) {
          return Object.freeze({
            acknowledged: true,
            matchedCount: 0,
            modifiedCount: 0,
          })
        }
        const key = String(found._id)
        const updated = applyUpdate(found, update)
        assertUnique(namespace, updated, key)
        collection.set(key, updated)
        return Object.freeze({
          acknowledged: true,
          matchedCount: 1,
          modifiedCount: 1,
        })
      },

      updateMany: async (
        filter: FilterDocument,
        update: AnyUpdate,
        options: Readonly<{ session?: ClientSession }> = {}
      ) => {
        recordWrite(namespace, "updateMany", options.session)
        const collection = collectionStore(namespace)
        let matchedCount = 0
        let modifiedCount = 0
        for (const [key, document] of [...collection.entries()]) {
          if (!matches(document, filter)) continue
          matchedCount += 1
          const updated = applyUpdate(document, update)
          assertUnique(namespace, updated, key)
          collection.set(key, updated)
          if (!isDeepStrictEqual(document, updated)) modifiedCount += 1
        }
        return Object.freeze({
          acknowledged: true,
          matchedCount,
          modifiedCount,
        })
      },

      countDocuments: async (filter: FilterDocument = {}) =>
        [...collectionStore(namespace).values()].filter((document) =>
          matches(document, filter)
        ).length,

      deleteOne: async (
        filter: FilterDocument,
        options: Readonly<{ session?: ClientSession }> = {}
      ) => {
        recordWrite(namespace, "deleteOne", options.session)
        const collection = collectionStore(namespace)
        const found = [...collection.entries()].find(([, document]) =>
          matches(document, filter)
        )
        if (!found) {
          return Object.freeze({ acknowledged: true, deletedCount: 0 })
        }
        collection.delete(found[0])
        return Object.freeze({ acknowledged: true, deletedCount: 1 })
      },
    }
    return api as unknown as Collection<StoredDocument>
  }

  const db = {
    databaseName: "phone_runtime_test",
    collection: (namespace: string) => createCollection(namespace),
  } as unknown as Db

  const clientApi: {
    connect: () => Promise<MongoClient>
    db: (_name?: string) => Db
    startSession: () => ClientSession
    close: () => Promise<void>
  } = {
    async connect() {
      return clientApi as unknown as MongoClient
    },
    db: () => db,
    startSession() {
      counters.sessionCount += 1
      let active = false
      let ended = false
      const session = {
        inTransaction: () => active,
        async withTransaction<T>(callback: () => Promise<T>): Promise<T> {
          if (active || ended)
            throw new Error("Invalid test Mongo session state")
          counters.transactionCount += 1
          const snapshot = cloneStore(store)
          active = true
          try {
            const result = await callback()
            active = false
            return result
          } catch (error) {
            restoreStore(store, snapshot)
            active = false
            throw error
          }
        },
        async endSession(): Promise<void> {
          if (!ended) counters.endedSessionCount += 1
          ended = true
          active = false
        },
      } as unknown as ClientSession
      return session
    },
    async close() {},
  }
  const client = clientApi as unknown as MongoClient

  const seed = (
    namespace: PhoneRuntimeMongoCollectionName,
    documents: StoredDocument | readonly StoredDocument[]
  ): void => {
    const values = Array.isArray(documents) ? documents : [documents]
    for (const input of values) {
      counters.seedCount += 1
      const document = clone(input)
      if (!Object.prototype.hasOwnProperty.call(document, "_id")) {
        generatedId += 1
        document._id = `phone-runtime-mongo-double-seed-${generatedId}`
      }
      assertUnique(namespace, document)
      collectionStore(namespace).set(String(document._id), document)
    }
  }

  const read = (namespace: PhoneRuntimeMongoCollectionName) => {
    counters.readCount += 1
    return [...collectionStore(namespace).values()].map((document) =>
      clone(document)
    )
  }

  const count = (
    namespace: PhoneRuntimeMongoCollectionName,
    filter: FilterDocument = {}
  ): number => {
    counters.countCount += 1
    return [...collectionStore(namespace).values()].filter((document) =>
      matches(document, filter)
    ).length
  }

  const metrics: PhoneRuntimeMongoDoubleMetrics = {
    get seedCount() {
      return counters.seedCount
    },
    get readCount() {
      return counters.readCount
    },
    get countCount() {
      return counters.countCount
    },
    get transactionCount() {
      return counters.transactionCount
    },
    get sessionCount() {
      return counters.sessionCount
    },
    get endedSessionCount() {
      return counters.endedSessionCount
    },
    get writeCount() {
      return counters.writeCount
    },
    get writeNamespaces() {
      return [...writeNamespaces]
    },
    get transactionWriteNamespaces() {
      return [...transactionWriteNamespaces]
    },
    get writeOperations() {
      return writeOperations.map((operation) => clone(operation))
    },
    phoneInsertInputExtensible: {
      get challenge() {
        return [...insertExtensible.challenge]
      },
      get evidence() {
        return [...insertExtensible.evidence]
      },
    },
    get simulatedDriverIdAssignments() {
      return counters.simulatedDriverIdAssignments
    },
  }

  const repositories = Object.freeze({
    users: new UserRepository({ db }),
    identityLinks: new IdentityLinkRepository({ db }),
    webSessions: new WebSessionRepository({ db }),
    phoneChallenges: new PhoneVerificationChallengeRepository({ db }),
    phoneEvidence: new PhoneVerificationEvidenceRepository({ db }),
    phoneAudit: new PhoneVerificationAuditRepository({ db }),
    idempotency: new UnsafeCommandIdempotencyRepository({ db }),
  })

  const runRequiredTransaction: RequiredTransactionRunner = <T>(
    context: RepositoryContext,
    run: (
      context: TransactionalRepositoryContext
    ) => Promise<RepositoryResult<T>>
  ): Promise<RequiredTransactionOutcome<T>> =>
    runProductionRequiredTransaction(client, context, run)

  return Object.freeze({
    client,
    db,
    seed,
    read,
    count,
    metrics,
    repositories,
    createRateLimitAdapter: (
      policies?: readonly RateLimitPolicyDefinition[],
      keyMaterial?: string
    ) => new MongoRateLimitAdapter(db, policies, keyMaterial),
    runRequiredTransaction,
  })
}
