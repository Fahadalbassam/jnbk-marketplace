import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import type { MongoClient } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM_EXPECTED,
  runProfileAuthorityIndexBootstrap,
  validateProfileAuthorityIndexBootstrapEnv,
} from "@/lib/db/profile-authority-index-bootstrap"
import {
  isAuthCallbackAuthorityInventoryDocumentValid,
  isProfileAuthorityInventoryDocumentValid,
  readProfileAuthorityInventory,
} from "@/lib/db/profile-authority-index-proof"
import {
  PROFILE_AUTHORITY_INDEX_COLLECTIONS,
  PROFILE_AUTHORITY_INDEX_NAMES,
  selectProfileAuthorityIndexes,
} from "@/lib/db/profile-authority-index-selection"

const VALID_ENV = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI:
    "mongodb+srv://cluster0.example.net/?retryWrites=true&w=majority",
  JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM:
    PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM_EXPECTED,
})

type FacetValues = Readonly<Record<string, number>>

type ExistingIndex = Readonly<{
  name: string
  key: Readonly<Record<string, number>>
  unique?: boolean
  sparse?: boolean
  expireAfterSeconds?: number
  partialFilterExpression?: Readonly<Record<string, unknown>>
  collation?: Readonly<Record<string, unknown>>
  hidden?: boolean
}>

type FakeCollectionInput = Readonly<{
  exists?: boolean
  facets?: FacetValues
  indexes?: readonly ExistingIndex[]
}>

function facetRow(values: FacetValues) {
  return Object.fromEntries(
    Object.entries(values).map(([name, count]) => [
      name,
      count === 0 ? [] : [{ count }],
    ])
  )
}

const USER_FACETS = Object.freeze({
  total: 1,
  missingProfile: 1,
  eligibleMissingProfile: 1,
})
const IDENTITY_LINK_FACETS = Object.freeze({ total: 1, active: 1 })
const PROFILE_FACETS = Object.freeze({
  total: 0,
  corrupt: 0,
  orphan: 0,
  duplicateOwners: 0,
  duplicateHandles: 0,
})
const AUTH_CALLBACK_FACETS = Object.freeze({
  total: 0,
  corrupt: 0,
  duplicatePrincipals: 0,
})
const AUDIT_FACETS = Object.freeze({
  total: 0,
  corrupt: 0,
  duplicateSources: 0,
})

function existingIndex(name: string): ExistingIndex {
  const definition = selectProfileAuthorityIndexes(INDEX_MANIFEST).find(
    (item) => item.name === name
  )
  if (!definition) throw new Error(`Missing test index ${name}`)
  return {
    name: definition.name,
    key: definition.keys,
    unique: definition.unique,
    sparse: definition.sparse,
    expireAfterSeconds: definition.expireAfterSeconds,
    partialFilterExpression: definition.partialFilterExpression,
  }
}

function fakeMongo(
  overrides: Partial<Record<string, FakeCollectionInput>> = {},
  options: Readonly<{
    failCreateAt?: number
    mutateDocumentCountOnCreate?: boolean
  }> = {}
) {
  const defaults: Record<string, FakeCollectionInput> = {
    users: { exists: true, facets: USER_FACETS },
    identity_links: { exists: true, facets: IDENTITY_LINK_FACETS },
    profiles: { exists: false, facets: PROFILE_FACETS },
    auth_callback_idempotency: {
      exists: false,
      facets: AUTH_CALLBACK_FACETS,
    },
    audit_events: { exists: false, facets: AUDIT_FACETS },
  }
  const states = new Map(
    Object.entries({ ...defaults, ...overrides }).map(([name, value]) => [
      name,
      {
        exists: value?.exists ?? false,
        facets: value?.facets ?? {},
        indexes: [...(value?.indexes ?? [])],
      },
    ])
  )
  const createIndex = vi.fn(
    async (
      collectionName: string,
      keys: Readonly<Record<string, number>>,
      createOptions: Readonly<{
        name: string
        unique?: boolean
        sparse?: boolean
        expireAfterSeconds?: number
        partialFilterExpression?: Readonly<Record<string, unknown>>
      }>
    ) => {
      if (
        options.failCreateAt !== undefined &&
        createIndex.mock.calls.length === options.failCreateAt
      ) {
        throw new Error("injected create uncertainty")
      }
      const state = states.get(collectionName)
      if (!state) throw new Error("Unknown fake collection")
      state.exists = true
      state.indexes.push({ key: keys, ...createOptions })
      if (
        options.mutateDocumentCountOnCreate &&
        createIndex.mock.calls.length === 1
      ) {
        const profileState = states.get("profiles")
        if (!profileState) throw new Error("Missing fake profile collection")
        profileState.exists = true
        profileState.facets = { ...PROFILE_FACETS, total: 1 }
      }
      return createOptions.name
    }
  )
  const forbiddenDocumentWrite = vi.fn(() => {
    throw new Error("Document writes are forbidden")
  })
  const forbiddenIndexDeletion = vi.fn(() => {
    throw new Error("Index deletion is forbidden")
  })
  const db = {
    listCollections: vi.fn((filter: { name: string }) => ({
      hasNext: vi.fn(async () => states.get(filter.name)?.exists ?? false),
    })),
    collection: vi.fn((name: string) => {
      const state = states.get(name)
      if (!state) throw new Error(`Unknown collection ${name}`)
      return {
        aggregate: vi.fn(() => ({
          toArray: vi.fn(async () => [facetRow(state.facets)]),
        })),
        indexes: vi.fn(async () => state.indexes),
        createIndex: vi.fn(
          async (
            keys: Readonly<Record<string, number>>,
            createOptions: Readonly<{
              name: string
              unique?: boolean
              sparse?: boolean
              expireAfterSeconds?: number
              partialFilterExpression?: Readonly<Record<string, unknown>>
            }>
          ) => createIndex(name, keys, createOptions)
        ),
        insertOne: forbiddenDocumentWrite,
        updateOne: forbiddenDocumentWrite,
        deleteOne: forbiddenDocumentWrite,
        dropIndex: forbiddenIndexDeletion,
        dropIndexes: forbiddenIndexDeletion,
      }
    }),
  }
  const client = { db: vi.fn(() => db) } as unknown as MongoClient
  return {
    client,
    db,
    states,
    createIndex,
    forbiddenDocumentWrite,
    forbiddenIndexDeletion,
  }
}

describe("profile authority index selection", () => {
  it("pins exactly thirteen active indexes across the three approved collections", () => {
    const selected = selectProfileAuthorityIndexes(INDEX_MANIFEST)
    expect(selected.map((item) => item.name)).toEqual(
      PROFILE_AUTHORITY_INDEX_NAMES
    )
    expect(selected).toHaveLength(13)
    expect(
      selected.every((item) =>
        (PROFILE_AUTHORITY_INDEX_COLLECTIONS as readonly string[]).includes(
          item.collection
        )
      )
    ).toBe(true)
    expect(selected.every((item) => !item.reservedInactive)).toBe(true)
  })

  it("fails closed if any pinned manifest entry is unavailable", () => {
    expect(() =>
      selectProfileAuthorityIndexes(
        INDEX_MANIFEST.filter(
          (item) => item.name !== PROFILE_AUTHORITY_INDEX_NAMES[0]
        )
      )
    ).toThrow("Profile authority index manifest entry is unavailable")
  })
})

describe("profile authority proof inventory", () => {
  it("rejects typed-but-invalid callback receipts using runtime validity rules", () => {
    const now = new Date("2026-08-15T00:00:00.000Z")
    const valid = {
      _id: "00000000-0000-4000-8000-000000000811",
      principalDigest: "a".repeat(64),
      issuer: "https://tenant.auth0.com",
      subject: "auth0|inventory-proof",
      status: "completed",
      userId: "00000000-0000-4000-8000-000000000812",
      linkId: "00000000-0000-4000-8000-000000000813",
      createdAt: now,
      updatedAt: new Date(now),
      expiresAt: new Date("2026-08-16T00:00:00.000Z"),
      version: 2,
    }

    expect(isAuthCallbackAuthorityInventoryDocumentValid(valid)).toBe(true)
    expect(
      isAuthCallbackAuthorityInventoryDocumentValid({ ...valid, issuer: "" })
    ).toBe(false)
    expect(
      isAuthCallbackAuthorityInventoryDocumentValid({ ...valid, version: 0 })
    ).toBe(false)
    expect(
      isAuthCallbackAuthorityInventoryDocumentValid({ ...valid, version: 1.5 })
    ).toBe(false)
    expect(
      isAuthCallbackAuthorityInventoryDocumentValid({ ...valid, userId: "" })
    ).toBe(false)
    expect(
      isAuthCallbackAuthorityInventoryDocumentValid({ ...valid, linkId: "" })
    ).toBe(false)
    expect(
      isAuthCallbackAuthorityInventoryDocumentValid({
        ...valid,
        issuer: "😀".repeat(2048),
      })
    ).toBe(true)
  })

  it("rejects typed-but-invalid profile documents using runtime validity rules", () => {
    const createdAt = new Date("2026-08-15T00:00:00.000Z")
    const valid = {
      _id: "00000000-0000-4000-8000-000000000801",
      userId: "00000000-0000-4000-8000-000000000802",
      displayName: "Member",
      bio: "",
      avatarUploadId: null,
      locale: "en",
      state: "active",
      publicHandleKey: null,
      createdAt,
      updatedAt: new Date(createdAt),
      version: 1,
    }

    expect(isProfileAuthorityInventoryDocumentValid(valid)).toBe(true)
    expect(
      isProfileAuthorityInventoryDocumentValid({
        ...valid,
        displayName: " ",
      })
    ).toBe(false)
    expect(
      isProfileAuthorityInventoryDocumentValid({
        ...valid,
        displayName: "x".repeat(81),
      })
    ).toBe(false)
    expect(
      isProfileAuthorityInventoryDocumentValid({ ...valid, version: 0 })
    ).toBe(false)
    expect(
      isProfileAuthorityInventoryDocumentValid({ ...valid, version: 1.5 })
    ).toBe(false)
    expect(
      isProfileAuthorityInventoryDocumentValid({
        ...valid,
        updatedAt: new Date("2026-08-14T23:59:59.999Z"),
      })
    ).toBe(false)
    expect(
      isProfileAuthorityInventoryDocumentValid({ ...valid, _id: "not-a-uuid" })
    ).toBe(false)
    expect(
      isProfileAuthorityInventoryDocumentValid({
        ...valid,
        displayName: "😀".repeat(80),
      })
    ).toBe(true)
  })

  it("returns only sanitized collection states and finite counters", async () => {
    const fake = fakeMongo({
      profiles: { exists: true, facets: PROFILE_FACETS },
      auth_callback_idempotency: {
        exists: true,
        facets: AUTH_CALLBACK_FACETS,
      },
      audit_events: { exists: true, facets: AUDIT_FACETS },
    })
    const inventory = await readProfileAuthorityInventory(fake.db as never)

    expect(inventory).toMatchObject({
      collections: {
        users: "EXISTS",
        identity_links: "EXISTS",
        profiles: "EXISTS",
        auth_callback_idempotency: "EXISTS",
        audit_events: "EXISTS",
      },
      counters: {
        usersTotal: 1,
        activeIdentityLinks: 1,
        eligibleMissingProfileOwners: 1,
        profilesTotal: 0,
        corruptProfiles: 0,
        authCallbackIdempotencyTotal: 0,
        auditEventsTotal: 0,
      },
      piiOutput: false,
      secretOutput: false,
      databaseMutationPerformed: false,
    })
    expect(JSON.stringify(inventory)).not.toMatch(
      /mongodb|issuer|subject|displayName|ownerUserId|email|phone/i
    )
  })
})

describe("profile authority index bootstrap guards", () => {
  it("requires development, exact database, URI policy, and apply confirmation", () => {
    expect(
      validateProfileAuthorityIndexBootstrapEnv(
        { ...VALID_ENV, APP_ENV: "production" },
        "dry-run"
      )
    ).toBe("APP_ENV_NOT_DEVELOPMENT")
    expect(
      validateProfileAuthorityIndexBootstrapEnv(
        { ...VALID_ENV, MONGODB_DB_NAME: "jnbk_v2_test" },
        "dry-run"
      )
    ).toBe("DATABASE_NOT_JNBK_V2_DEV")
    expect(
      validateProfileAuthorityIndexBootstrapEnv(
        { ...VALID_ENV, MONGODB_URI: "mongodb://localhost:27017/?tls=false" },
        "dry-run"
      )
    ).toBe("MONGO_TARGET_POLICY_REJECTED")
    expect(
      validateProfileAuthorityIndexBootstrapEnv(
        {
          ...VALID_ENV,
          JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM: "wrong",
        },
        "apply"
      )
    ).toBe("APPLY_CONFIRMATION_MISMATCH")
    expect(
      validateProfileAuthorityIndexBootstrapEnv(
        {
          ...VALID_ENV,
          JNBK_DEV_PROFILE_AUTHORITY_INDEX_APPLY_CONFIRM: "wrong",
        },
        "dry-run"
      )
    ).toBeNull()
  })

  it.each([
    ["corrupt", { corrupt: 1 }, "CORRUPT_PROFILE_DOCUMENTS"],
    ["orphan", { orphan: 1 }, "ORPHAN_PROFILE_DOCUMENTS"],
    ["duplicate owner", { duplicateOwners: 1 }, "DUPLICATE_PROFILE_OWNERS"],
    ["duplicate handle", { duplicateHandles: 1 }, "DUPLICATE_PROFILE_HANDLES"],
  ] as const)(
    "refuses %s profile inventory before index creation",
    async (_label, anomaly, refusalReason) => {
      const fake = fakeMongo({
        profiles: {
          exists: true,
          facets: { ...PROFILE_FACETS, ...anomaly, total: 1 },
        },
      })
      const result = await runProfileAuthorityIndexBootstrap({
        client: fake.client,
        env: VALID_ENV,
        mode: "apply",
      })
      expect(result).toMatchObject({ status: "REFUSED", refusalReason })
      expect(fake.createIndex).not.toHaveBeenCalled()
    }
  )

  it.each([
    [
      "corrupt callback",
      "auth_callback_idempotency",
      { ...AUTH_CALLBACK_FACETS, total: 1, corrupt: 1 },
      "CORRUPT_AUTH_CALLBACK_IDEMPOTENCY_DOCUMENTS",
    ],
    [
      "duplicate callback principal",
      "auth_callback_idempotency",
      { ...AUTH_CALLBACK_FACETS, total: 2, duplicatePrincipals: 1 },
      "DUPLICATE_AUTH_CALLBACK_PRINCIPALS",
    ],
    [
      "corrupt audit",
      "audit_events",
      { ...AUDIT_FACETS, total: 1, corrupt: 1 },
      "CORRUPT_AUDIT_EVENTS",
    ],
    [
      "duplicate audit source",
      "audit_events",
      { ...AUDIT_FACETS, total: 2, duplicateSources: 1 },
      "DUPLICATE_AUDIT_SOURCES",
    ],
  ] as const)(
    "refuses %s inventory before index creation",
    async (_label, collection, facets, refusalReason) => {
      const fake = fakeMongo({
        [collection]: { exists: true, facets },
      })
      const result = await runProfileAuthorityIndexBootstrap({
        client: fake.client,
        env: VALID_ENV,
        mode: "apply",
      })
      expect(result).toMatchObject({ status: "REFUSED", refusalReason })
      expect(fake.createIndex).not.toHaveBeenCalled()
    }
  )

  it("refuses a differing or unexpected index without changing it", async () => {
    const firstName = PROFILE_AUTHORITY_INDEX_NAMES[0]
    const fake = fakeMongo({
      profiles: {
        exists: true,
        facets: PROFILE_FACETS,
        indexes: [
          { ...existingIndex(firstName), key: { wrong: 1 } },
          { name: "ix_unreviewed_profile_index", key: { createdAt: 1 } },
        ],
      },
    })
    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })
    expect(result).toMatchObject({
      status: "REFUSED",
      refusalReason: "INDEX_CONFLICT_OR_UNEXPECTED",
    })
    expect(result.indexProof?.summary).toMatchObject({
      unexpected: 1,
      "unsafe-change-requires-review": 1,
    })
    expect(JSON.stringify(result)).not.toContain("ix_unreviewed_profile_index")
    expect(JSON.stringify(result)).toContain("UNEXPECTED_INDEX_REDACTED")
    expect(fake.createIndex).not.toHaveBeenCalled()
    expect(fake.forbiddenIndexDeletion).not.toHaveBeenCalled()
  })

  it("refuses a same-name index with non-manifest collation or hidden state", async () => {
    const firstName = PROFILE_AUTHORITY_INDEX_NAMES[0]
    const secondName = PROFILE_AUTHORITY_INDEX_NAMES[1]
    const fake = fakeMongo({
      profiles: {
        exists: true,
        facets: PROFILE_FACETS,
        indexes: [
          {
            ...existingIndex(firstName),
            collation: { locale: "en", strength: 2 },
          },
          { ...existingIndex(secondName), hidden: true },
        ],
      },
    })

    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })

    expect(result).toMatchObject({
      status: "REFUSED",
      refusalReason: "INDEX_CONFLICT_OR_UNEXPECTED",
      indexProof: {
        summary: { "unsafe-change-requires-review": 2 },
      },
    })
    expect(fake.createIndex).not.toHaveBeenCalled()
  })

  it("cannot satisfy an index with a same-named definition in the wrong collection", async () => {
    const profileIndexName = "uq_profiles_user"
    const fake = fakeMongo({
      auth_callback_idempotency: {
        exists: true,
        facets: AUTH_CALLBACK_FACETS,
        indexes: [existingIndex(profileIndexName)],
      },
    })

    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })

    expect(result).toMatchObject({
      status: "REFUSED",
      refusalReason: "INDEX_CONFLICT_OR_UNEXPECTED",
    })
    expect(result.indexProof?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          collection: "profiles",
          name: profileIndexName,
          status: "missing",
        }),
        expect.objectContaining({
          collection: "auth_callback_idempotency",
          name: profileIndexName,
          status: "unexpected",
        }),
      ])
    )
    expect(fake.createIndex).not.toHaveBeenCalled()
  })
})

describe("profile authority index bootstrap execution", () => {
  it("defaults to a dry run and never creates missing indexes", async () => {
    const fake = fakeMongo()
    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
    })
    expect(result).toMatchObject({
      mode: "dry-run",
      status: "DRY_RUN",
      indexProof: {
        selectedCount: 13,
        summary: { satisfied: 0, missing: 13 },
      },
      appliedIndexes: [],
      documentCountsUnchanged: null,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      piiOutput: false,
      secretOutput: false,
    })
    expect(fake.createIndex).not.toHaveBeenCalled()
  })

  it("creates only missing indexes and proves an exact readback", async () => {
    const exactNames = PROFILE_AUTHORITY_INDEX_NAMES.slice(0, 3)
    const fake = fakeMongo({
      profiles: {
        exists: true,
        facets: PROFILE_FACETS,
        indexes: exactNames.map(existingIndex),
      },
    })
    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })
    expect(result).toMatchObject({
      status: "APPLIED",
      documentCountsUnchanged: true,
      indexProof: {
        selectedCount: 13,
        summary: { satisfied: 13, missing: 0 },
      },
    })
    expect(result.appliedIndexes).toEqual(
      PROFILE_AUTHORITY_INDEX_NAMES.slice(3)
    )
    expect(fake.createIndex).toHaveBeenCalledTimes(10)
    expect(fake.forbiddenDocumentWrite).not.toHaveBeenCalled()
    expect(fake.forbiddenIndexDeletion).not.toHaveBeenCalled()
  })

  it("is idempotent when all thirteen indexes are already exact", async () => {
    const byCollection = Object.groupBy(
      selectProfileAuthorityIndexes(INDEX_MANIFEST),
      (item) => item.collection
    )
    const fake = fakeMongo({
      profiles: {
        exists: true,
        facets: PROFILE_FACETS,
        indexes: byCollection.profiles?.map((item) => existingIndex(item.name)),
      },
      audit_events: {
        exists: true,
        facets: AUDIT_FACETS,
        indexes: byCollection.audit_events?.map((item) =>
          existingIndex(item.name)
        ),
      },
      auth_callback_idempotency: {
        exists: true,
        facets: AUTH_CALLBACK_FACETS,
        indexes: byCollection.auth_callback_idempotency?.map((item) =>
          existingIndex(item.name)
        ),
      },
    })
    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })
    expect(result).toMatchObject({
      status: "ALREADY_EXACT",
      documentCountsUnchanged: true,
    })
    expect(fake.createIndex).not.toHaveBeenCalled()
  })

  it("reports a bounded uncertain result without retrying a failed create", async () => {
    const fake = fakeMongo({}, { failCreateAt: 1 })
    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })
    expect(result).toMatchObject({ status: "MUTATION_UNCERTAIN" })
    expect(fake.createIndex).toHaveBeenCalledTimes(1)
  })

  it("fails closed when post-apply document counts differ", async () => {
    const fake = fakeMongo({}, { mutateDocumentCountOnCreate: true })
    const result = await runProfileAuthorityIndexBootstrap({
      client: fake.client,
      env: VALID_ENV,
      mode: "apply",
    })

    expect(result).toMatchObject({
      status: "POST_APPLY_MISMATCH",
      refusalReason: "DOCUMENT_COUNTS_CHANGED_DURING_APPLY",
      documentCountsUnchanged: false,
      inventory: { counters: { profilesTotal: 1 } },
    })
    expect(fake.forbiddenDocumentWrite).not.toHaveBeenCalled()
  })

  it("contains no document write, index deletion, or collection deletion API", () => {
    const sources = [
      "lib/db/profile-authority-index-selection.ts",
      "lib/db/profile-authority-index-proof.ts",
      "lib/db/profile-authority-index-bootstrap.ts",
    ]
      .map((file) => readFileSync(resolve(file), "utf8"))
      .join("\n")

    expect(sources).not.toMatch(
      /\.(?:insert|insertOne|insertMany|update|updateOne|updateMany|replace|replaceOne|delete|deleteOne|deleteMany|findOneAndUpdate|bulkWrite)\s*\(/u
    )
    expect(sources).not.toMatch(
      /\.(?:dropIndex|dropIndexes|dropCollection|renameCollection)\s*\(/u
    )
    expect(sources).not.toMatch(/mongodb(?:\+srv)?:\/\//iu)
  })
})
