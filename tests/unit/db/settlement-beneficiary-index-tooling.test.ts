import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import type { Db } from "mongodb"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import type { IndexDefinition } from "@/lib/db/index-manifest"
import {
  APPROVED_A2_APPLY_INDEX_NAMES,
  classifyA2Indexes,
  evaluatePreflightRefusal,
  parseSettlementBeneficiaryIndexCliArgs,
  REQUIRED_A2_INDEX_NAMES,
  runA2PreflightCounts,
  runSettlementBeneficiaryIndexTool,
  selectApprovedA2ApplyDefinitions,
  selectRequiredA2Definitions,
  settlementBeneficiaryIndexExitCode,
  SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
  validateApplyAcknowledgement,
  validateSettlementBeneficiaryIndexToolEnv,
  type CollectionReadSnapshot,
  type PreflightCounts,
  type SettlementBeneficiaryIndexToolEnv,
} from "@/lib/db/settlement-beneficiary-index-selection"

const DEV_ENV: SettlementBeneficiaryIndexToolEnv = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI: "mongodb://replica-a.example.net:27017/?ssl=true",
})

const ZERO_PREFLIGHT: PreflightCounts = Object.freeze({
  TOTAL_BENEFICIARY_ROWS: 0,
  CURRENT_ACTIVE_BENEFICIARY_ROWS: 0,
  UNIQUE_CONSTRAINT_VIOLATION_GROUPS: 0,
  TOTAL_NOTIFICATION_ROWS: 0,
  NOTIFICATION_UNIQUE_CONSTRAINT_VIOLATION_GROUPS: 0,
  A2_V2_UNCERTAIN_ROWS_WITHOUT_DATE_RECONCILE_AFTER: 0,
  A2_V2_NON_UNCERTAIN_ROWS_WITH_NON_NULL_RECONCILE_AFTER: 0,
  A2_V2_TERMINAL_ROWS_WITHOUT_DATE_PURGE_AFTER: 0,
  A2_V2_NONTERMINAL_ROWS_WITH_NON_NULL_PURGE_AFTER: 0,
  TOTAL_RELEVANT_IDEMPOTENCY_ROWS: 11,
  ROWS_WITH_VALID_DATE_PURGE_AFTER: 5,
  ROWS_MISSING_OR_NULL_PURGE_AFTER: 6,
  ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER: 0,
  ROWS_WITH_DUE_VALID_PURGE_AFTER: 0,
  ROWS_WITH_FUTURE_VALID_PURGE_AFTER: 5,
  LEGACY_TERMINAL_ROWS_MISSING_PURGE_AFTER: 6,
  NOTIFICATION_ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER: 0,
  NOTIFICATION_ROWS_WITH_DUE_VALID_PURGE_AFTER: 0,
})

type LiveIndex = Readonly<{
  name: string
  key: Readonly<Record<string, number>>
  unique?: boolean
  sparse?: boolean
  expireAfterSeconds?: number
  partialFilterExpression?: Readonly<Record<string, unknown>>
}>

function definition(name: string): IndexDefinition {
  const value = INDEX_MANIFEST.find((candidate) => candidate.name === name)
  if (!value) throw new Error(`Missing index definition: ${name}`)
  return value
}

function manifestIndexes(names: readonly string[]): readonly LiveIndex[] {
  return names.map((name) => {
    const item = definition(name)
    return {
      name: item.name,
      key: item.keys,
      ...(item.unique === undefined ? {} : { unique: item.unique }),
      ...(item.sparse === undefined ? {} : { sparse: item.sparse }),
      ...(item.expireAfterSeconds === undefined
        ? {}
        : { expireAfterSeconds: item.expireAfterSeconds }),
      ...(item.partialFilterExpression === undefined
        ? {}
        : { partialFilterExpression: item.partialFilterExpression }),
    }
  })
}

const EXACT_SHARED_A2_INDEXES = [
  "uq_unsafe_command_idempotency_scope",
  "uq_rate_replay_key",
  "ix_rate_replay_expiry",
  "ttl_rate_purge",
  "uq_security_source_event",
  "ix_security_user_time",
  "ix_security_type_time",
  "ix_security_request",
  "ttl_security_purge",
] as const

const EXACT_SIBLING_INDEXES = [
  "uq_rate_counter_bucket",
  "ix_rate_exhausted",
  "ix_security_provider_correlation",
  "ix_security_session_family",
] as const

function developmentInventoryIndexes(): Record<string, readonly LiveIndex[]> {
  const exact = manifestIndexes([
    ...EXACT_SHARED_A2_INDEXES,
    ...EXACT_SIBLING_INDEXES,
  ])
  const byCollection = new Map<string, LiveIndex[]>()
  for (const index of exact) {
    const collection = definition(index.name).collection
    const current = byCollection.get(collection) ?? []
    current.push(index)
    byCollection.set(collection, current)
  }
  return Object.fromEntries(byCollection)
}

function snapshotsFromIndexes(
  indexesByCollection: Record<string, readonly LiveIndex[]>
): readonly CollectionReadSnapshot[] {
  return Object.freeze(
    [
      "seller_settlement_beneficiaries",
      "unsafe_command_idempotency",
      "rate_limit_state",
      "account_security_events",
      "notifications",
    ].map((collection) =>
      Object.freeze({
        collection,
        collectionStatus: indexesByCollection[collection] ? "EXISTS" : "ABSENT",
        collationRefused: false,
        indexes: Object.freeze(indexesByCollection[collection] ?? []),
      })
    )
  ) as readonly CollectionReadSnapshot[]
}

function createMultiCollectionDbStub(
  options: Readonly<{
    indexesByCollection?: Record<string, readonly LiveIndex[]>
    aggregateRows?: (
      input: Readonly<{
        collection: string
        pipeline: readonly unknown[]
        invocation: number
      }>
    ) => readonly Readonly<Record<string, unknown>>[]
    createIndexThrowsFor?: readonly string[]
    createIndexNoopFor?: readonly string[]
    createdIndexOverrides?: Readonly<Record<string, LiveIndex>>
    afterCreateIndexes?: Record<string, readonly LiveIndex[]>
    afterCreateStateFor?: Readonly<
      Record<string, Record<string, readonly LiveIndex[]>>
    >
    readbackThrowsAfterCreateFor?: readonly string[]
    collationRefusedCollections?: readonly string[]
    databaseName?: string
  }> = {}
) {
  const calls = {
    listedCollections: [] as string[],
    collections: [] as string[],
    aggregates: [] as Array<{
      collection: string
      pipeline: readonly unknown[]
    }>,
    createIndex: [] as Array<{
      collection: string
      keys: unknown
      options: { name?: string } & Record<string, unknown>
    }>,
    dropIndex: 0,
    collMod: 0,
    documentWrites: 0,
  }
  let lastCreateIndexName: string | null = null

  let indexesByCollection = structuredClone(
    options.indexesByCollection ?? developmentInventoryIndexes()
  ) as Record<string, LiveIndex[]>

  const db = {
    databaseName: options.databaseName ?? "jnbk_v2_dev",
    listCollections: (filter: { name: string }) => {
      if (
        lastCreateIndexName &&
        options.readbackThrowsAfterCreateFor?.includes(lastCreateIndexName)
      ) {
        throw new Error("readback dependency failed")
      }
      calls.listedCollections.push(filter.name)
      const exists = Boolean(indexesByCollection[filter.name])
      const collationRefused =
        options.collationRefusedCollections?.includes(filter.name) ?? false
      return {
        toArray: async () =>
          exists || collationRefused
            ? [
                {
                  name: filter.name,
                  options: collationRefused
                    ? { collation: { locale: "en", strength: 2 } }
                    : {},
                },
              ]
            : [],
      }
    },
    collection: (name: string) => {
      calls.collections.push(name)
      const current = indexesByCollection[name] ?? []
      return {
        listIndexes: () => ({
          toArray: async () => current.map((item) => ({ ...item })),
        }),
        aggregate: (pipeline: readonly unknown[]) => {
          calls.aggregates.push({ collection: name, pipeline })
          const invocation = calls.aggregates.length
          return {
            toArray: async () =>
              options.aggregateRows?.({
                collection: name,
                pipeline,
                invocation,
              }) ?? [],
          }
        },
        createIndex: async (
          keys: unknown,
          createOptions: { name?: string } & Record<string, unknown>
        ) => {
          calls.createIndex.push({
            collection: name,
            keys,
            options: createOptions,
          })
          const indexName = createOptions.name ?? "unknown"
          lastCreateIndexName = indexName
          if (options.createIndexThrowsFor?.includes(indexName)) {
            if (options.afterCreateIndexes?.[name]) {
              indexesByCollection = {
                ...indexesByCollection,
                [name]: [...options.afterCreateIndexes[name]],
              }
            }
            throw new Error("createIndex failed")
          }
          if (!options.createIndexNoopFor?.includes(indexName)) {
            const created: LiveIndex = options.createdIndexOverrides?.[
              indexName
            ] ?? {
              name: indexName,
              key: keys as Readonly<Record<string, number>>,
              ...(typeof createOptions.unique === "boolean"
                ? { unique: createOptions.unique }
                : {}),
              ...(typeof createOptions.sparse === "boolean"
                ? { sparse: createOptions.sparse }
                : {}),
              ...(typeof createOptions.expireAfterSeconds === "number"
                ? { expireAfterSeconds: createOptions.expireAfterSeconds }
                : {}),
              ...(createOptions.partialFilterExpression &&
              typeof createOptions.partialFilterExpression === "object"
                ? {
                    partialFilterExpression:
                      createOptions.partialFilterExpression as Readonly<
                        Record<string, unknown>
                      >,
                  }
                : {}),
            }
            const latest = indexesByCollection[name] ?? []
            indexesByCollection = {
              ...indexesByCollection,
              [name]: [...latest, created],
            }
          }
          const afterCreateState = options.afterCreateStateFor?.[indexName]
          if (afterCreateState) {
            indexesByCollection = structuredClone(afterCreateState) as Record<
              string,
              LiveIndex[]
            >
          }
          return indexName
        },
        dropIndex: async () => {
          calls.dropIndex += 1
        },
        updateOne: async () => {
          calls.documentWrites += 1
        },
        deleteMany: async () => {
          calls.documentWrites += 1
        },
        dropIndexes: async () => {
          calls.dropIndex += 1
        },
        replaceOne: async () => {
          calls.documentWrites += 1
        },
        findOneAndUpdate: async () => {
          calls.documentWrites += 1
        },
        findOneAndDelete: async () => {
          calls.documentWrites += 1
        },
        updateMany: async () => {
          calls.documentWrites += 1
        },
        deleteOne: async () => {
          calls.documentWrites += 1
        },
        insertOne: async () => {
          calls.documentWrites += 1
        },
        insertMany: async () => {
          calls.documentWrites += 1
        },
        bulkWrite: async () => {
          calls.documentWrites += 1
        },
        rename: async () => {
          calls.collMod += 1
        },
      }
    },
    command: async () => {
      calls.collMod += 1
    },
  } as unknown as Db

  return { db, calls, getIndexes: () => indexesByCollection }
}

describe("settlement beneficiary A2 manifest selection", () => {
  it("selects exactly eight approved apply definitions in manifest order", () => {
    const selected = selectApprovedA2ApplyDefinitions(INDEX_MANIFEST)
    expect(selected.map((item) => item.name)).toEqual([
      ...APPROVED_A2_APPLY_INDEX_NAMES,
    ])
    expect(selected).toHaveLength(8)
    expect(
      selected.every((definition) =>
        (INDEX_MANIFEST as readonly IndexDefinition[]).includes(definition)
      )
    ).toBe(true)
  })

  it("selects exactly seventeen required A2 definitions", () => {
    const selected = selectRequiredA2Definitions(INDEX_MANIFEST)
    expect(selected.map((item) => item.name)).toEqual([
      ...REQUIRED_A2_INDEX_NAMES,
    ])
    expect(selected).toHaveLength(17)
  })

  it("fails closed when an approved manifest name is duplicated", () => {
    expect(() =>
      selectApprovedA2ApplyDefinitions([
        ...INDEX_MANIFEST,
        definition("uq_notifications_event_consumer"),
      ])
    ).toThrow(/duplicated/i)
  })
})

describe("settlement beneficiary index CLI parsing", () => {
  it("defaults to read-only dry-run development-a2 without acknowledgement", () => {
    expect(parseSettlementBeneficiaryIndexCliArgs([])).toEqual({
      mode: "dry-run",
      scope: "development-a2",
      applyAcknowledgement: null,
    })
  })

  it("rejects acknowledgement outside apply mode", () => {
    expect(() =>
      parseSettlementBeneficiaryIndexCliArgs([
        "dry-run",
        "development-a2",
        "--acknowledge-database=jnbk_v2_dev",
      ])
    ).toThrow(/invalid/i)
  })

  it("accepts apply only with the exact acknowledgement value", () => {
    expect(
      parseSettlementBeneficiaryIndexCliArgs([
        "apply",
        "development-a2",
        "--acknowledge-database=jnbk_v2_dev",
      ])
    ).toEqual({
      mode: "apply",
      scope: "development-a2",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
  })

  it("rejects apply without acknowledgement during argument parsing", () => {
    expect(() =>
      parseSettlementBeneficiaryIndexCliArgs(["apply", "development-a2"])
    ).toThrow(/required/i)
    expect(() =>
      parseSettlementBeneficiaryIndexCliArgs([
        "apply",
        "development-a2",
        "--acknowledge-database=jnbk_v2_prod",
      ])
    ).toThrow(/invalid/i)
  })

  it("rejects duplicate or unknown arguments", () => {
    expect(() =>
      parseSettlementBeneficiaryIndexCliArgs([
        "apply",
        "development-a2",
        "--acknowledge-database=jnbk_v2_dev",
        "--acknowledge-database=jnbk_v2_dev",
      ])
    ).toThrow(/duplicate/i)
    expect(() =>
      parseSettlementBeneficiaryIndexCliArgs(["apply", "--force"])
    ).toThrow(/unknown/i)
  })
})

describe("settlement beneficiary index target policy", () => {
  it.each([
    [{ ...DEV_ENV, APP_ENV: "production" }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, APP_ENV: undefined }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, APP_ENV: "Development" }, "APP_ENV_NOT_DEVELOPMENT"],
    [
      { ...DEV_ENV, MONGODB_DB_NAME: "jnbk_v2_prod" },
      "DATABASE_NOT_JNBK_V2_DEV",
    ],
    [{ ...DEV_ENV, MONGODB_DB_NAME: undefined }, "DATABASE_NOT_JNBK_V2_DEV"],
    [{ ...DEV_ENV, MONGODB_URI: undefined }, "MONGO_TARGET_POLICY_REJECTED"],
  ])("refuses unsafe target %#", (env, expected) => {
    expect(
      validateSettlementBeneficiaryIndexToolEnv(
        env as SettlementBeneficiaryIndexToolEnv
      )
    ).toBe(expected)
  })

  it("accepts only the governed development target", () => {
    expect(validateSettlementBeneficiaryIndexToolEnv(DEV_ENV)).toBeNull()
  })

  it("requires exact apply acknowledgement only in apply mode", () => {
    expect(validateApplyAcknowledgement("dry-run", null)).toBeNull()
    expect(validateApplyAcknowledgement("apply", null)).toBe(
      "APPLY_ACKNOWLEDGEMENT_REQUIRED"
    )
    expect(
      validateApplyAcknowledgement(
        "apply",
        SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE
      )
    ).toBeNull()
  })
})

describe("settlement beneficiary index classification", () => {
  it("plans the exact eight missing approved indexes from inventory shape", () => {
    const summary = classifyA2Indexes(
      snapshotsFromIndexes(developmentInventoryIndexes())
    )
    expect(summary.plannedMissing).toEqual([...APPROVED_A2_APPLY_INDEX_NAMES])
    expect(summary.selectedAlreadyExact).toEqual([])
    expect(summary.exactValidSiblings).toEqual([...EXACT_SIBLING_INDEXES])
    expect(summary.verification.exact).toBe(9)
    expect(summary.verification.missing).toBe(8)
  })

  it("treats already exact approved indexes as no-op candidates", () => {
    const indexes = developmentInventoryIndexes()
    indexes.seller_settlement_beneficiaries = manifestIndexes([
      "uq_seller_settlement_beneficiaries_owner_active",
      "ix_seller_settlement_beneficiaries_owner_status",
      "ix_seller_settlement_beneficiaries_fingerprint",
    ])
    const summary = classifyA2Indexes(snapshotsFromIndexes(indexes))
    expect(summary.selectedAlreadyExact).toEqual([
      "uq_seller_settlement_beneficiaries_owner_active",
      "ix_seller_settlement_beneficiaries_owner_status",
      "ix_seller_settlement_beneficiaries_fingerprint",
    ])
    expect(summary.plannedMissing).toEqual([
      "ix_unsafe_command_idempotency_reconcile",
      "ttl_unsafe_command_idempotency_purge",
      "uq_notifications_event_consumer",
      "ix_notifications_delivery",
      "ttl_notifications_purge",
    ])
  })

  it("refuses same-name key or option mismatches", () => {
    const indexes = developmentInventoryIndexes()
    indexes.notifications = manifestIndexes([
      "uq_notifications_event_consumer",
    ]).map((index) => ({
      ...index,
      expireAfterSeconds: 60,
    }))
    const summary = classifyA2Indexes(snapshotsFromIndexes(indexes))
    expect(
      summary.classifications.some(
        (item) => item.classification === "EXPECTED_A2_MISMATCH"
      )
    ).toBe(true)

    indexes.notifications = [
      {
        ...manifestIndexes(["uq_notifications_event_consumer"])[0],
        key: { sourceEventId: 1, wrongConsumerKey: 1 },
      },
    ]
    const keySummary = classifyA2Indexes(snapshotsFromIndexes(indexes))
    expect(
      keySummary.classifications.some(
        (item) => item.classification === "EXPECTED_A2_MISMATCH"
      )
    ).toBe(true)
  })

  it("refuses unknown live conflicts but tolerates exact siblings", () => {
    const indexes = developmentInventoryIndexes()
    indexes.rate_limit_state = [
      ...(indexes.rate_limit_state ?? []),
      { name: "ix_unknown_rate", key: { unknown: 1 } },
    ]
    const summary = classifyA2Indexes(snapshotsFromIndexes(indexes))
    expect(summary.verification.unexpectedConflicts).toBe(1)
    expect(summary.exactValidSiblings.length).toBeGreaterThan(0)
  })

  it("flags missing formerly exact shared indexes as unapproved missing", () => {
    const indexes = developmentInventoryIndexes()
    indexes.rate_limit_state = (indexes.rate_limit_state ?? []).filter(
      (item) => item.name !== "uq_rate_replay_key"
    )
    const summary = classifyA2Indexes(snapshotsFromIndexes(indexes))
    expect(summary.missingUnapproved).toContain("uq_rate_replay_key")
  })
})

describe("settlement beneficiary index preflights", () => {
  it("passes aggregate-only inventory-compatible counts", () => {
    expect(evaluatePreflightRefusal(ZERO_PREFLIGHT)).toBeNull()
  })

  it("refuses beneficiary and notification duplicate groups without tuple output", () => {
    expect(
      evaluatePreflightRefusal({
        ...ZERO_PREFLIGHT,
        UNIQUE_CONSTRAINT_VIOLATION_GROUPS: 1,
      })
    ).toBe("BENEFICIARY_UNIQUE_VIOLATION")
    expect(
      evaluatePreflightRefusal({
        ...ZERO_PREFLIGHT,
        NOTIFICATION_UNIQUE_CONSTRAINT_VIOLATION_GROUPS: 2,
      })
    ).toBe("NOTIFICATION_UNIQUE_VIOLATION")
  })

  it("supports six legacy missing purgeAfter rows without requiring mutation", () => {
    expect(ZERO_PREFLIGHT.ROWS_MISSING_OR_NULL_PURGE_AFTER).toBe(6)
    expect(ZERO_PREFLIGHT.LEGACY_TERMINAL_ROWS_MISSING_PURGE_AFTER).toBe(6)
    expect(evaluatePreflightRefusal(ZERO_PREFLIGHT)).toBeNull()
  })

  it("refuses invalid or due purgeAfter states", () => {
    expect(
      evaluatePreflightRefusal({
        ...ZERO_PREFLIGHT,
        ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER: 1,
      })
    ).toBe("IDEMPOTENCY_INVALID_PURGE_AFTER")
    expect(
      evaluatePreflightRefusal({
        ...ZERO_PREFLIGHT,
        ROWS_WITH_DUE_VALID_PURGE_AFTER: 1,
      })
    ).toBe("IDEMPOTENCY_DUE_PURGE_AFTER")
    expect(
      evaluatePreflightRefusal({
        ...ZERO_PREFLIGHT,
        NOTIFICATION_ROWS_WITH_DUE_VALID_PURGE_AFTER: 1,
      })
    ).toBe("NOTIFICATION_DUE_PURGE_AFTER")
  })

  it("derives unique grouping from manifest keys and ends every pipeline in a count", async () => {
    const { db, calls } = createMultiCollectionDbStub()
    await runA2PreflightCounts(db)

    expect(calls.aggregates.length).toBeGreaterThan(0)
    for (const { pipeline } of calls.aggregates) {
      expect(pipeline.at(-1)).toEqual({ $count: "count" })
    }

    const beneficiaryDuplicate = calls.aggregates.find(
      ({ collection, pipeline }) =>
        collection === "seller_settlement_beneficiaries" &&
        pipeline.some((stage) => "$group" in (stage as Record<string, unknown>))
    )
    expect(beneficiaryDuplicate?.pipeline).toContainEqual({
      $group: { _id: "$ownerUserId", count: { $sum: 1 } },
    })

    const notificationDuplicate = calls.aggregates.find(
      ({ collection, pipeline }) =>
        collection === "notifications" &&
        pipeline.some((stage) => "$group" in (stage as Record<string, unknown>))
    )
    expect(notificationDuplicate?.pipeline).toContainEqual({
      $group: {
        _id: {
          sourceEventId: "$sourceEventId",
          consumerCode: "$consumerCode",
          recipientKey: "$recipientKey",
          channel: "$channel",
        },
        count: { $sum: 1 },
      },
    })
  })

  it("reports legacy missing purgeAfter rows from Mongo counts without mutation", async () => {
    const { db, calls } = createMultiCollectionDbStub({
      aggregateRows: ({ collection, pipeline }) => {
        if (collection !== "unsafe_command_idempotency") return []
        const encoded = JSON.stringify(pipeline)
        if (encoded.includes('"$and"')) return [{ count: 6 }]
        if (
          encoded.includes('"purgeAfter":{"$exists":false}') &&
          !encoded.includes('"recordType"')
        ) {
          return [{ count: 6 }]
        }
        return []
      },
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "dry-run",
    })

    expect(result.preflightCounts).toMatchObject({
      ROWS_MISSING_OR_NULL_PURGE_AFTER: 6,
      LEGACY_TERMINAL_ROWS_MISSING_PURGE_AFTER: 6,
    })
    expect(result.preflightRefusal).toBeNull()
    expect(calls.documentWrites).toBe(0)
  })
})

describe("settlement beneficiary index tool", () => {
  it("dry-runs without createIndex and with an eight-item plan", async () => {
    const { db, calls } = createMultiCollectionDbStub()
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "dry-run",
    })

    expect(result.status).toBe("PLANNED")
    expect(result.plannedMissing).toEqual([...APPROVED_A2_APPLY_INDEX_NAMES])
    expect(calls.createIndex).toEqual([])
    expect(calls.documentWrites).toBe(0)
  })

  it("refuses production and wrong database before Mongo access", async () => {
    const { db, calls } = createMultiCollectionDbStub()
    const production = await runSettlementBeneficiaryIndexTool({
      db,
      env: { ...DEV_ENV, APP_ENV: "production" },
      mode: "dry-run",
    })
    expect(production.status).toBe("REFUSED")
    expect(calls.listedCollections).toEqual([])

    const wrongDb = await runSettlementBeneficiaryIndexTool({
      db: { ...db, databaseName: "other_db" } as Db,
      env: DEV_ENV,
      mode: "dry-run",
    })
    expect(wrongDb.refusalReason).toBe("CONNECTED_DATABASE_NOT_JNBK_V2_DEV")
  })

  it("refuses apply without acknowledgement", async () => {
    const { db } = createMultiCollectionDbStub()
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
    })
    expect(result.refusalReason).toBe("APPLY_ACKNOWLEDGEMENT_REQUIRED")
  })

  it("verifies seventeen exact definitions when fully present", async () => {
    const indexes = developmentInventoryIndexes()
    for (const name of APPROVED_A2_APPLY_INDEX_NAMES) {
      const collection = definition(name).collection
      indexes[collection] = [
        ...(indexes[collection] ?? []),
        ...manifestIndexes([name]),
      ]
    }
    const { db } = createMultiCollectionDbStub({ indexesByCollection: indexes })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "verify",
    })
    expect(result.status).toBe("VERIFIED")
    expect(result.verification).toMatchObject({
      exact: 17,
      missing: 0,
      mismatched: 0,
      unexpectedConflicts: 0,
    })
  })

  it("creates only missing approved definitions one createIndex at a time", async () => {
    const { db, calls } = createMultiCollectionDbStub()
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.status).toBe("APPLIED")
    expect(result.createIndexCalls).toBe(8)
    expect(calls.createIndex).toHaveLength(8)
    expect(calls.createIndex.map((item) => item.options.name)).toEqual([
      ...APPROVED_A2_APPLY_INDEX_NAMES,
    ])
    expect(
      calls.createIndex.every((item) => item.collection && item.keys)
    ).toBe(true)
    expect(calls.dropIndex).toBe(0)
    expect(calls.collMod).toBe(0)
    expect(calls.documentWrites).toBe(0)
  })

  it("reports partial apply state and no-ops exact indexes on rerun", async () => {
    const indexes = developmentInventoryIndexes()
    indexes.seller_settlement_beneficiaries = manifestIndexes([
      "uq_seller_settlement_beneficiaries_owner_active",
      "ix_seller_settlement_beneficiaries_owner_status",
      "ix_seller_settlement_beneficiaries_fingerprint",
    ])
    const { db, calls } = createMultiCollectionDbStub({
      indexesByCollection: indexes,
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.status).toBe("APPLIED")
    expect(result.appliedThisRun).toHaveLength(5)
    expect(result.remainingMissing).toEqual([])
    expect(calls.createIndex).toHaveLength(5)
    expect(
      calls.createIndex.some(
        (item) =>
          item.options.name ===
          "uq_seller_settlement_beneficiaries_owner_active"
      )
    ).toBe(false)
  })

  it("reports a sanitized create failure with precise known remaining state", async () => {
    const { db, calls } = createMultiCollectionDbStub({
      createIndexThrowsFor: ["ttl_unsafe_command_idempotency_purge"],
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.status).toBe("CREATE_FAILED")
    expect(result.appliedThisRun.length).toBeGreaterThan(0)
    expect(result.remainingMissing.length).toBeGreaterThan(0)
    expect(result.attemptedUncertain).toEqual([])
    expect(result.createIndexCalls).toBe(calls.createIndex.length)
    expect(settlementBeneficiaryIndexExitCode(result)).toBe(1)
  })

  it.each([
    [1, APPROVED_A2_APPLY_INDEX_NAMES[1]],
    [3, APPROVED_A2_APPLY_INDEX_NAMES[3]],
    [7, APPROVED_A2_APPLY_INDEX_NAMES[7]],
  ])(
    "preserves exact partial state after %i successful creates",
    async (applied, failingName) => {
      const { db, calls } = createMultiCollectionDbStub({
        createIndexThrowsFor: [failingName],
      })
      const result = await runSettlementBeneficiaryIndexTool({
        db,
        env: DEV_ENV,
        mode: "apply",
        applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
      })

      expect(result.status).toBe("CREATE_FAILED")
      expect(result.appliedThisRun).toHaveLength(applied)
      expect(result.remainingMissing).toHaveLength(8 - applied)
      expect(calls.createIndex).toHaveLength(applied + 1)
      expect(calls.dropIndex).toBe(0)
    }
  )

  it("reports mutation uncertainty only when create and readback both fail", async () => {
    const { db, calls } = createMultiCollectionDbStub({
      createIndexThrowsFor: ["ttl_unsafe_command_idempotency_purge"],
      readbackThrowsAfterCreateFor: ["ttl_unsafe_command_idempotency_purge"],
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.status).toBe("MUTATION_UNCERTAIN")
    expect(result.attemptedUncertain).toEqual([
      "ttl_unsafe_command_idempotency_purge",
    ])
    expect(result.createIndexCalls).toBe(calls.createIndex.length)
  })

  it("reports confirmed-by-readback when create throws but index is exact", async () => {
    const indexes = developmentInventoryIndexes()
    const after = structuredClone(indexes)
    after.unsafe_command_idempotency = [
      ...(after.unsafe_command_idempotency ?? []),
      ...manifestIndexes([
        "ix_unsafe_command_idempotency_reconcile",
        "ttl_unsafe_command_idempotency_purge",
      ]),
    ]
    const { db } = createMultiCollectionDbStub({
      indexesByCollection: indexes,
      createIndexThrowsFor: ["ttl_unsafe_command_idempotency_purge"],
      afterCreateIndexes: {
        unsafe_command_idempotency: after.unsafe_command_idempotency ?? [],
      },
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
    expect(result.status).toBe("APPLIED_CONFIRMED_BY_READBACK")
    expect(result.appliedThisRun).toContain(
      "ttl_unsafe_command_idempotency_purge"
    )
  })

  it("refuses preflight conflicts during apply", async () => {
    const { db } = createMultiCollectionDbStub({
      aggregateRows: ({ collection, pipeline }) =>
        collection === "seller_settlement_beneficiaries" &&
        pipeline.some((stage) => "$group" in (stage as Record<string, unknown>))
          ? [{ count: 1 }]
          : [],
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
    expect(result.status).toBe("REFUSED")
    expect(result.preflightRefusal).toBe("BENEFICIARY_UNIQUE_VIOLATION")
  })

  it.each([
    [
      "notification duplicate groups",
      "notifications",
      '"$group"',
      "NOTIFICATION_UNIQUE_VIOLATION",
    ],
    [
      "invalid idempotency purgeAfter",
      "unsafe_command_idempotency",
      '"purgeAfter":{"$exists":true,"$ne":null,"$not":{"$type":"date"}}',
      "IDEMPOTENCY_INVALID_PURGE_AFTER",
    ],
    [
      "due idempotency purgeAfter",
      "unsafe_command_idempotency",
      '"purgeAfter":{"$type":"date","$lte"',
      "IDEMPOTENCY_DUE_PURGE_AFTER",
    ],
    [
      "invalid A2 v2 state",
      "unsafe_command_idempotency",
      '"state":"UNCERTAIN_RECONCILIATION_REQUIRED"',
      "IDEMPOTENCY_A2_V2_STATE_VIOLATION",
    ],
    [
      "invalid notification purgeAfter",
      "notifications",
      '"purgeAfter":{"$exists":true,"$ne":null,"$not":{"$type":"date"}}',
      "NOTIFICATION_INVALID_PURGE_AFTER",
    ],
    [
      "due notification purgeAfter",
      "notifications",
      '"purgeAfter":{"$type":"date","$lte"',
      "NOTIFICATION_DUE_PURGE_AFTER",
    ],
  ])(
    "refuses %s through the live aggregate path",
    async (_, collection, marker, expected) => {
      const { db, calls } = createMultiCollectionDbStub({
        aggregateRows: ({ collection: actualCollection, pipeline }) =>
          actualCollection === collection &&
          JSON.stringify(pipeline).includes(marker)
            ? [{ count: 1 }]
            : [],
      })
      const result = await runSettlementBeneficiaryIndexTool({
        db,
        env: DEV_ENV,
        mode: "apply",
        applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
      })

      expect(result.status).toBe("REFUSED")
      expect(result.preflightRefusal).toBe(expected)
      expect(calls.createIndex).toEqual([])
    }
  )

  it("reruns the beneficiary unique preflight immediately before create", async () => {
    let beneficiaryDuplicateChecks = 0
    const { db, calls } = createMultiCollectionDbStub({
      aggregateRows: ({ collection, pipeline }) => {
        const isDuplicateCheck =
          collection === "seller_settlement_beneficiaries" &&
          pipeline.some(
            (stage) => "$group" in (stage as Record<string, unknown>)
          )
        if (!isDuplicateCheck) return []
        beneficiaryDuplicateChecks += 1
        return beneficiaryDuplicateChecks === 1 ? [] : [{ count: 1 }]
      },
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(beneficiaryDuplicateChecks).toBe(2)
    expect(result.preflightRefusal).toBe("BENEFICIARY_UNIQUE_VIOLATION")
    expect(calls.createIndex).toEqual([])
  })

  it("fails closed on malformed aggregate counts", async () => {
    const { db, calls } = createMultiCollectionDbStub({
      aggregateRows: ({ invocation }) =>
        invocation === 1 ? [{ count: "not-a-number" }] : [],
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.refusalReason).toBe("DEPENDENCY_UNAVAILABLE")
    expect(calls.createIndex).toEqual([])
  })

  it("fails closed on malformed live index metadata", async () => {
    const indexes = developmentInventoryIndexes()
    indexes.rate_limit_state = [
      ...(indexes.rate_limit_state ?? []),
      { name: "ix_malformed" } as LiveIndex,
    ]
    const { db, calls } = createMultiCollectionDbStub({
      indexesByCollection: indexes,
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.refusalReason).toBe("DEPENDENCY_UNAVAILABLE")
    expect(calls.createIndex).toEqual([])
  })

  it("stops before another create when a concurrent structural conflict appears", async () => {
    const afterFirst = developmentInventoryIndexes()
    afterFirst.seller_settlement_beneficiaries = [
      ...manifestIndexes(["uq_seller_settlement_beneficiaries_owner_active"]),
    ]
    afterFirst.rate_limit_state = [
      ...(afterFirst.rate_limit_state ?? []),
      { name: "ix_concurrent_unknown", key: { unexpected: 1 } },
    ]
    const { db, calls } = createMultiCollectionDbStub({
      afterCreateStateFor: {
        uq_seller_settlement_beneficiaries_owner_active: afterFirst,
      },
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })

    expect(result.refusalReason).toBe("INDEX_CONFLICT_OR_UNEXPECTED")
    expect(result.appliedThisRun).toEqual([
      "uq_seller_settlement_beneficiaries_owner_active",
    ])
    expect(calls.createIndex).toHaveLength(1)
  })

  it("detects residual missing and mismatched post-create definitions", async () => {
    const missingStub = createMultiCollectionDbStub({
      createIndexNoopFor: ["uq_seller_settlement_beneficiaries_owner_active"],
    })
    const missing = await runSettlementBeneficiaryIndexTool({
      db: missingStub.db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
    expect(missing.status).toBe("MISMATCH")
    expect(missing.remainingMissing).toContain(
      "uq_seller_settlement_beneficiaries_owner_active"
    )

    const mismatchStub = createMultiCollectionDbStub({
      createdIndexOverrides: {
        uq_seller_settlement_beneficiaries_owner_active: {
          name: "uq_seller_settlement_beneficiaries_owner_active",
          key: { wrongOwnerKey: 1 },
          unique: true,
        },
      },
    })
    const mismatch = await runSettlementBeneficiaryIndexTool({
      db: mismatchStub.db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
    expect(mismatch.refusalReason).toBe("INDEX_CONFLICT_OR_UNEXPECTED")
    expect(mismatch.mismatched).toHaveLength(1)
  })

  it("refuses non-simple collection collation", async () => {
    const { db } = createMultiCollectionDbStub({
      collationRefusedCollections: ["notifications"],
    })
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "dry-run",
    })
    expect(result.refusalReason).toBe("COLLECTION_COLLATION_NOT_SIMPLE")
  })

  it("uses exact TTL manifest definitions with expireAfterSeconds 0", async () => {
    const { db, calls } = createMultiCollectionDbStub()
    await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
    const ttlCalls = calls.createIndex.filter((item) =>
      [
        "ttl_unsafe_command_idempotency_purge",
        "ttl_notifications_purge",
      ].includes(item.options.name as string)
    )
    expect(ttlCalls).toHaveLength(2)
    expect(
      ttlCalls.every((item) => item.options.expireAfterSeconds === 0)
    ).toBe(true)
  })
})

describe("settlement beneficiary package script contract", () => {
  it("registers only the three exact development A2 commands", () => {
    const packageJson = JSON.parse(
      readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    ) as { scripts: Record<string, string> }
    expect(
      packageJson.scripts["db:settlement-beneficiary-indexes:dry-run:dev"]
    ).toBe(
      "node scripts/db/settlement-beneficiary-indexes.mjs dry-run development-a2"
    )
    expect(
      packageJson.scripts["db:settlement-beneficiary-indexes:verify:dev"]
    ).toBe(
      "node scripts/db/settlement-beneficiary-indexes.mjs verify development-a2"
    )
    expect(
      packageJson.scripts["db:settlement-beneficiary-indexes:apply:dev"]
    ).toBe(
      "node scripts/db/settlement-beneficiary-indexes.mjs apply development-a2"
    )
    expect(
      packageJson.scripts["db:settlement-beneficiary-indexes:apply:dev"]
    ).not.toContain("acknowledge-database")
    expect(
      Object.fromEntries(
        Object.entries(packageJson.scripts).filter(([name]) =>
          name.startsWith("db:settlement-beneficiary-indexes:")
        )
      )
    ).toEqual({
      "db:settlement-beneficiary-indexes:dry-run:dev":
        "node scripts/db/settlement-beneficiary-indexes.mjs dry-run development-a2",
      "db:settlement-beneficiary-indexes:verify:dev":
        "node scripts/db/settlement-beneficiary-indexes.mjs verify development-a2",
      "db:settlement-beneficiary-indexes:apply:dev":
        "node scripts/db/settlement-beneficiary-indexes.mjs apply development-a2",
    })
    for (const lifecycle of [
      "preinstall",
      "install",
      "postinstall",
      "pretest",
      "test",
      "posttest",
      "prestart",
      "start",
      "poststart",
      "prebuild",
      "build",
      "postbuild",
    ]) {
      expect(packageJson.scripts[lifecycle] ?? "").not.toContain(
        "settlement-beneficiary-indexes.mjs apply"
      )
    }
  })
})

describe("settlement beneficiary safe output", () => {
  it("does not emit secret sentinels in result fields", async () => {
    const { db } = createMultiCollectionDbStub()
    const result = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "dry-run",
    })
    const serialized = JSON.stringify(result)
    expect(serialized).not.toMatch(/mongodb(\+srv)?:\/\//i)
    expect(serialized).not.toContain("password")
    expect(serialized).not.toContain("ownerUserId")
    expect(result.uriOutput).toBe(false)
    expect(result.secretOutput).toBe(false)
    expect(result.piiOutput).toBe(false)
  })

  it("does not echo an unrecognized database target or dependency error text", async () => {
    const wrongTarget = await runSettlementBeneficiaryIndexTool({
      db: createMultiCollectionDbStub().db,
      env: {
        ...DEV_ENV,
        MONGODB_DB_NAME: "password=database-secret",
      },
      mode: "dry-run",
    })
    expect(JSON.stringify(wrongTarget)).not.toContain("database-secret")
    expect(wrongTarget.databaseTarget).toBe("UNRECOGNIZED")

    const { db } = createMultiCollectionDbStub({
      createIndexThrowsFor: ["uq_seller_settlement_beneficiaries_owner_active"],
    })
    const failed = await runSettlementBeneficiaryIndexTool({
      db,
      env: DEV_ENV,
      mode: "apply",
      applyAcknowledgement: SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE,
    })
    expect(JSON.stringify(failed)).not.toContain("createIndex failed")
  })
})
