import type { ClientSession, Collection, Db } from "mongodb"

import type { AuthCallbackIdempotencyDocument } from "@/lib/db/repositories/auth-callback-idempotency-document"
import type { AddressDocument } from "@/lib/db/repositories/address-document"
import type { IdentityLinkDocument } from "@/lib/db/repositories/identity-link-document"
import type { NotificationPreferencesDocument } from "@/lib/db/repositories/notification-preferences-document"
import type { MobileDeviceSessionDocument } from "@/lib/db/repositories/mobile-device-session-document"
import type { WebSessionDocument } from "@/lib/db/repositories/web-session-document"
import type { UnsafeCommandIdempotencyDocument } from "@/lib/db/repositories/unsafe-command-idempotency-document"
import type { ProfileDocument } from "@/lib/db/repositories/profile-document"
import type { AccountProfileAuditEventDocument } from "@/lib/db/repositories/account-profile-audit.repository"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import type { SettlementBeneficiaryDocument } from "@/lib/db/repositories/settlement-beneficiary-document"
import { AuthCallbackIdempotencyRepository } from "@/lib/db/repositories/auth-callback-idempotency.repository"
import { AddressRepository } from "@/lib/db/repositories/address.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { NotificationPreferencesRepository } from "@/lib/db/repositories/notification-preferences.repository"
import { MobileDeviceSessionRepository } from "@/lib/db/repositories/mobile-device-session.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import type { UserDocument } from "@/lib/db/repositories/user-document"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type {
  RequiredTransactionOutcome,
  RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"

type InMemoryStore = {
  users: Map<string, UserDocument>
  identityLinks: Map<string, IdentityLinkDocument>
  profiles: Map<string, ProfileDocument>
  auditEvents: Map<string, AccountProfileAuditEventDocument>
  authCallbackIdempotency: Map<string, AuthCallbackIdempotencyDocument>
  addresses: Map<string, AddressDocument>
  settlementBeneficiaries: Map<string, SettlementBeneficiaryDocument>
  notificationPreferences: Map<string, NotificationPreferencesDocument>
  mobileDeviceSessions: Map<string, MobileDeviceSessionDocument>
  webSessions: Map<string, WebSessionDocument>
  unsafeCommandIdempotency: Map<string, UnsafeCommandIdempotencyDocument>
}

const inMemoryStores = new WeakMap<object, InMemoryStore>()

type Projection = Record<string, 1 | 0 | boolean>

function projectDocument<T extends Record<string, unknown>>(
  doc: T,
  projection?: Projection
): T {
  if (!projection) {
    return doc
  }
  const projected: Record<string, unknown> = {}
  for (const key of Object.keys(projection)) {
    projected[key] = doc[key]
  }
  return projected as T
}

function matchesFilter<T extends Record<string, unknown>>(
  doc: T,
  filter: Record<string, unknown>
): boolean {
  if (Array.isArray(filter.$or)) {
    const branches = filter.$or as Record<string, unknown>[]
    if (!branches.some((branch) => matchesFilter(doc, branch))) return false
  }
  for (const [key, value] of Object.entries(filter)) {
    if (key === "$or") continue
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const operator = value as Record<string, unknown>
      if ("$in" in operator) {
        const options = operator.$in as readonly unknown[]
        if (!options.includes(doc[key])) {
          return false
        }
        continue
      }
      if ("$exists" in operator) {
        if ((doc[key] !== undefined) !== operator.$exists) return false
        continue
      }
      if ("$gt" in operator) {
        const current = doc[key]
        const expected = operator.$gt
        const isGreater =
          current instanceof Date && expected instanceof Date
            ? current.getTime() > expected.getTime()
            : (current as number) > (expected as number)
        if (!isGreater) {
          return false
        }
        continue
      }
    }
    if (doc[key] !== value) {
      return false
    }
  }
  return true
}

function createCollection<T extends { _id: string }>(
  store: Map<string, T>
): Collection<T> {
  const collection = {
    findOne: async (
      filter: Record<string, unknown> = {},
      options?: { projection?: Projection; session?: unknown }
    ) => {
      void options?.session
      const match = [...store.values()].find((doc) =>
        matchesFilter(doc as Record<string, unknown>, filter)
      )
      if (!match) return null
      return projectDocument(
        match as Record<string, unknown>,
        options?.projection
      ) as T
    },
    find: (
      filter: Record<string, unknown> = {},
      options?: { projection?: Projection; session?: unknown }
    ) => {
      void options?.session
      const entries = [...store.values()].filter((doc) =>
        matchesFilter(doc as Record<string, unknown>, filter)
      )
      let limit = entries.length
      const cursor = {
        limit: (value: number) => {
          limit = value
          return cursor
        },
        toArray: async () =>
          entries
            .slice(0, limit)
            .map((doc) =>
              projectDocument(
                doc as Record<string, unknown>,
                options?.projection
              )
            ) as T[],
      }
      return cursor
    },
    insertOne: async (doc: T, options?: { session?: unknown }) => {
      void options?.session
      const raw = doc as Record<string, unknown>
      const duplicateActiveInstallation = [...store.values()].some(
        (candidate) => {
          const current = candidate as Record<string, unknown>
          return (
            raw.status === "active" &&
            current.status === "active" &&
            raw.userId !== undefined &&
            raw.userId === current.userId &&
            raw.installationId !== undefined &&
            raw.installationId === current.installationId
          )
        }
      )
      const duplicateCommandKey = [...store.values()].some((candidate) => {
        const current = candidate as Record<string, unknown>
        return (
          raw.actorUserId !== undefined &&
          raw.actorUserId === current.actorUserId &&
          raw.operation === current.operation &&
          raw.keyFingerprint === current.keyFingerprint
        )
      })
      const duplicateTokenDigest = [...store.values()].some((candidate) => {
        const current = candidate as Record<string, unknown>
        return (
          raw.tokenDigest !== undefined &&
          raw.tokenDigest === current.tokenDigest
        )
      })
      const duplicateProfileOwner = [...store.values()].some((candidate) => {
        const current = candidate as Record<string, unknown>
        return (
          raw.bio !== undefined &&
          raw.userId !== undefined &&
          raw.userId === current.userId
        )
      })
      const duplicatePrincipalDigest = [...store.values()].some((candidate) => {
        const current = candidate as Record<string, unknown>
        return (
          raw.principalDigest !== undefined &&
          raw.principalDigest === current.principalDigest
        )
      })
      const duplicateAuditSource = [...store.values()].some((candidate) => {
        const current = candidate as Record<string, unknown>
        return (
          raw.sourceSystem !== undefined &&
          raw.sourceEventDigest !== undefined &&
          raw.sourceSystem === current.sourceSystem &&
          raw.sourceEventDigest === current.sourceEventDigest
        )
      })
      if (
        store.has(String(doc._id)) ||
        duplicateActiveInstallation ||
        duplicateCommandKey ||
        duplicateTokenDigest ||
        duplicateProfileOwner ||
        duplicatePrincipalDigest ||
        duplicateAuditSource
      ) {
        throw Object.assign(new Error("duplicate key"), {
          code: 11000,
          name: "MongoServerError",
        })
      }
      store.set(String(doc._id), doc)
      return { acknowledged: true, insertedId: doc._id }
    },
    deleteOne: async (
      filter: Record<string, unknown>,
      options?: { session?: unknown }
    ) => {
      void options?.session
      const match = [...store.entries()].find(([, doc]) =>
        matchesFilter(doc as Record<string, unknown>, filter)
      )
      if (!match) {
        return { acknowledged: true, deletedCount: 0 }
      }
      store.delete(match[0])
      return { acknowledged: true, deletedCount: 1 }
    },
    findOneAndUpdate: async (
      filter: Record<string, unknown>,
      update: {
        $set?: Record<string, unknown>
        $setOnInsert?: Record<string, unknown>
        $inc?: Record<string, number>
      },
      options?: {
        projection?: Projection
        returnDocument?: string
        session?: unknown
        upsert?: boolean
      }
    ) => {
      void options?.session
      // Keep the compare-and-update operation atomic in the test double. A
      // yield between the filter match and write would let two callers both
      // satisfy the same CAS version, unlike MongoDB findOneAndUpdate.
      const doc =
        [...store.values()].find((candidate) =>
          matchesFilter(candidate as Record<string, unknown>, filter)
        ) ?? null
      if (!doc && !options?.upsert) return null
      if (!doc) {
        const filterFields = Object.fromEntries(
          Object.entries(filter).filter(
            ([, value]) => typeof value !== "object" || value === null
          )
        )
        const inserted = {
          ...filterFields,
          ...(update.$setOnInsert ?? {}),
          ...(update.$set ?? {}),
        } as T
        const duplicateOwner = [...store.values()].some((candidate) => {
          const current = candidate as Record<string, unknown>
          const next = inserted as Record<string, unknown>
          return (
            (next.ownerUserId !== undefined &&
              current.ownerUserId === next.ownerUserId) ||
            (next.userId !== undefined && current.userId === next.userId)
          )
        })
        if (duplicateOwner || store.has(String(inserted._id))) {
          throw Object.assign(new Error("duplicate key"), {
            code: 11000,
            name: "MongoServerError",
          })
        }
        store.set(String(inserted._id), inserted)
        return projectDocument(
          inserted as Record<string, unknown>,
          options?.projection
        ) as T
      }
      const full = store.get(String(doc._id))!
      const increments = Object.fromEntries(
        Object.entries(update.$inc ?? {}).map(([key, amount]) => [
          key,
          Number((full as Record<string, unknown>)[key] ?? 0) + amount,
        ])
      )
      const updated = { ...full, ...(update.$set ?? {}), ...increments } as T
      store.set(String(full._id), updated)
      return projectDocument(
        updated as Record<string, unknown>,
        options?.projection
      ) as T
    },
    countDocuments: async (filter: Record<string, unknown> = {}) =>
      [...store.values()].filter((doc) =>
        matchesFilter(doc as Record<string, unknown>, filter)
      ).length,
    updateMany: async (
      filter: Record<string, unknown>,
      update: { $set?: Record<string, unknown>; $inc?: Record<string, number> }
    ) => {
      let modifiedCount = 0
      for (const [key, doc] of store.entries()) {
        if (!matchesFilter(doc as Record<string, unknown>, filter)) continue
        const increments = Object.fromEntries(
          Object.entries(update.$inc ?? {}).map(([name, amount]) => [
            name,
            Number((doc as Record<string, unknown>)[name] ?? 0) + amount,
          ])
        )
        store.set(key, { ...doc, ...(update.$set ?? {}), ...increments } as T)
        modifiedCount += 1
      }
      return { acknowledged: true, matchedCount: modifiedCount, modifiedCount }
    },
  }

  return collection as unknown as Collection<T>
}

export function createInMemoryAuthDb(): { db: Db; store: InMemoryStore } {
  const store: InMemoryStore = {
    users: new Map(),
    identityLinks: new Map(),
    profiles: new Map(),
    auditEvents: new Map(),
    authCallbackIdempotency: new Map(),
    addresses: new Map(),
    settlementBeneficiaries: new Map(),
    notificationPreferences: new Map(),
    mobileDeviceSessions: new Map(),
    webSessions: new Map(),
    unsafeCommandIdempotency: new Map(),
  }

  const db = {
    collection: (name: string) => {
      if (name === "users") return createCollection(store.users)
      if (name === "identity_links")
        return createCollection(store.identityLinks)
      if (name === "profiles") return createCollection(store.profiles)
      if (name === "audit_events") return createCollection(store.auditEvents)
      if (name === "auth_callback_idempotency") {
        return createCollection(store.authCallbackIdempotency)
      }
      if (name === "addresses") return createCollection(store.addresses)
      if (name === "seller_settlement_beneficiaries") {
        return createCollection(store.settlementBeneficiaries)
      }
      if (name === "notification_preferences") {
        return createCollection(store.notificationPreferences)
      }
      if (name === "mobile_device_sessions") {
        return createCollection(store.mobileDeviceSessions)
      }
      if (name === "sessions") return createCollection(store.webSessions)
      if (name === "unsafe_command_idempotency") {
        return createCollection(store.unsafeCommandIdempotency)
      }
      throw new Error(`Unknown collection: ${name}`)
    },
  } as unknown as Db

  inMemoryStores.set(db as object, store)

  return { db, store }
}

export function createInMemoryRepositories() {
  const { db } = createInMemoryAuthDb()
  return {
    users: new UserRepository({ db }),
    identityLinks: new IdentityLinkRepository({ db }),
    profiles: new ProfileRepository({ db }),
    auditEvents: new AccountProfileAuditRepository({ db }),
    idempotency: new AuthCallbackIdempotencyRepository({ db }),
    addresses: new AddressRepository({ db }),
    settlementBeneficiaries: new SettlementBeneficiaryRepository({ db }),
    notificationPreferences: new NotificationPreferencesRepository({ db }),
    mobileDeviceSessions: new MobileDeviceSessionRepository({ db }),
    webSessions: new WebSessionRepository({ db }),
    unsafeCommandIdempotency: new UnsafeCommandIdempotencyRepository({ db }),
  }
}

export const TEST_ISSUER = "https://tenant.auth0.com"
export const TEST_CONNECTION = "jnbk-test-db"
export const TEST_ALLOWED_CONNECTIONS = [TEST_CONNECTION] as const

export function testClaims(overrides: Record<string, unknown> = {}) {
  return {
    iss: TEST_ISSUER,
    sub: "auth0|test-user-1",
    connectionClaim: TEST_CONNECTION,
    ...overrides,
  }
}

export function testRepositoryContext() {
  return {
    requestId: "req-test",
    correlationId: "corr-test",
    actorUserId: parseInternalUserId("00000000-0000-4000-8000-000000000001"),
    securityVersion: 1,
  }
}

function cloneStore(store: InMemoryStore): InMemoryStore {
  return Object.fromEntries(
    Object.entries(store).map(([name, values]) => [
      name,
      new Map(
        [...values.entries()].map(([key, value]) => [
          key,
          structuredClone(value),
        ])
      ),
    ])
  ) as InMemoryStore
}

function restoreStore(target: InMemoryStore, snapshot: InMemoryStore): void {
  for (const name of Object.keys(target) as (keyof InMemoryStore)[]) {
    target[name].clear()
    for (const [key, value] of snapshot[name]) {
      target[name].set(key, value as never)
    }
  }
}

export function createTestTransactionRunner(db: Db): RequiredTransactionRunner {
  return async <T>(
    context: RepositoryContext,
    run: (
      context: TransactionalRepositoryContext
    ) => Promise<RepositoryResult<T>>
  ): Promise<RequiredTransactionOutcome<T>> => {
    const store = inMemoryStores.get(db as object)
    const snapshot = store ? cloneStore(store) : null
    const session = {
      inTransaction: () => true,
    } as unknown as ClientSession
    try {
      const candidate = await run({
        ...context,
        session,
        transactionAttemptIdentity:
          createRepositoryTransactionAttemptIdentity(),
      })
      if (!candidate.ok) {
        if (store && snapshot) restoreStore(store, snapshot)
        return Object.freeze({
          ok: false,
          code: "BUSINESS_OPERATION_REJECTED",
          mayHaveCommitted: false,
          retryBusinessCommand: false,
          failure: candidate,
        })
      }
      return Object.freeze({ ok: true, value: candidate.value })
    } catch {
      if (store && snapshot) restoreStore(store, snapshot)
      return Object.freeze({
        ok: false,
        code: "TRANSACTION_FAILED",
        mayHaveCommitted: false,
        retryBusinessCommand: false,
      })
    }
  }
}

export function createProvisioningDeps(db?: Db) {
  const database = db ?? createInMemoryAuthDb().db
  return {
    identityLinks: new IdentityLinkRepository({ db: database }),
    users: new UserRepository({ db: database }),
    profiles: new ProfileRepository({ db: database }),
    auditEvents: new AccountProfileAuditRepository({ db: database }),
    idempotency: new AuthCallbackIdempotencyRepository({ db: database }),
    runTransaction: createTestTransactionRunner(database),
    expectedIssuer: TEST_ISSUER,
    connectionClaimNamespace: "https://jnbk.sa/claims/connection",
    allowedConnections: TEST_ALLOWED_CONNECTIONS,
  }
}
