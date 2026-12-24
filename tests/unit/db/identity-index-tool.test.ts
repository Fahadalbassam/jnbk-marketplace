import { describe, expect, it } from "vitest"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  IDENTITY_INDEX_COLLECTIONS,
  selectIdentityIndexes,
} from "@/lib/db/identity-index-selection"
import {
  IDENTITY_INDEX_APPLY_CONFIRM_EXPECTED,
  indexDefinitionToCreateOptions,
  runIdentityIndexTool,
  validateIdentityIndexToolEnv,
} from "@/lib/db/identity-index-tool"
import type { ExistingIndexMetadata } from "@/lib/db/index-planner"

function validEnv(overrides: Record<string, string> = {}) {
  return {
    APP_ENV: "development",
    MONGODB_DB_NAME: "jnbk_v2_dev",
    MONGODB_URI: "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority",
    JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM: IDENTITY_INDEX_APPLY_CONFIRM_EXPECTED,
    ...overrides,
  }
}

function manifestEntry(name: string) {
  const entry = selectIdentityIndexes(INDEX_MANIFEST).find((item) => item.name === name)
  if (!entry) {
    throw new Error(`missing manifest entry ${name}`)
  }
  return entry
}

describe("identity index selection", () => {
  it("selects exactly eight approved users and identity_links indexes", () => {
    const selected = selectIdentityIndexes(INDEX_MANIFEST)
    expect(selected).toHaveLength(8)
    expect(selected.every((item) => (IDENTITY_INDEX_COLLECTIONS as readonly string[]).includes(item.collection))).toBe(
      true
    )
    expect(selected.length).toBeLessThan(INDEX_MANIFEST.length)
    expect(selected.some((item) => item.collection === "profiles")).toBe(false)
    expect(
      selected.some((item) => item.name === "uq_identity_links_principal_lifetime")
    ).toBe(true)
  })
})

describe("identity index tool guards", () => {
  it("defaults to dry-run validation without apply confirmation", () => {
    expect(validateIdentityIndexToolEnv(validEnv(), false)).toBeNull()
    expect(
      validateIdentityIndexToolEnv(
        validEnv({ JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM: "wrong" }),
        false
      )
    ).toBeNull()
  })

  it("rejects test and production databases", () => {
    expect(
      validateIdentityIndexToolEnv(validEnv({ MONGODB_DB_NAME: "jnbk_v2_test" }), false)
    ).toContain("forbidden")
    expect(
      validateIdentityIndexToolEnv(validEnv({ MONGODB_DB_NAME: "jnbk_v2_prod" }), false)
    ).toContain("forbidden")
  })

  it("rejects wrong database name", () => {
    expect(
      validateIdentityIndexToolEnv(validEnv({ MONGODB_DB_NAME: "other_db" }), false)
    ).toContain("jnbk_v2_dev")
  })

  it("requires exact apply confirmation", () => {
    expect(validateIdentityIndexToolEnv(validEnv(), true)).toBeNull()
    expect(
      validateIdentityIndexToolEnv(
        validEnv({ JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM: "cluster0/jnbk_v2_test" }),
        true
      )
    ).toContain("mismatch")
  })
})

describe("identity index tool planning", () => {
  it("dry-runs without creating indexes", async () => {
    const manifest = selectIdentityIndexes(INDEX_MANIFEST)
    const client = {
      db: () => ({
        listCollections: () => ({
          hasNext: async () => true,
        }),
        collection: () => ({
          indexes: async () => [] as ExistingIndexMetadata[],
          createIndex: async () => {
            throw new Error("createIndex should not run in dry-run")
          },
        }),
      }),
    }

    const result = await runIdentityIndexTool({
      client: client as never,
      dbName: "jnbk_v2_dev",
      manifest,
      mode: "dry-run",
    })

    expect(result.mode).toBe("dry-run")
    expect(result.applied).toEqual([])
    expect(result.plan.summary.missing).toBe(manifest.length)
  })

  it("treats missing collections as having no indexes", async () => {
    const manifest = selectIdentityIndexes(INDEX_MANIFEST)
    const client = {
      db: () => ({
        listCollections: () => ({
          hasNext: async () => false,
        }),
        collection: () => ({
          indexes: async () => {
            throw new Error("indexes should not be called for missing collections")
          },
        }),
      }),
    }

    const result = await runIdentityIndexTool({
      client: client as never,
      dbName: "jnbk_v2_dev",
      manifest,
      mode: "dry-run",
    })

    expect(result.plan.summary.missing).toBe(manifest.length)
  })

  it("omits undefined index options when creating indexes", () => {
    const definition = manifestEntry("ix_users_email_digest")
    expect(indexDefinitionToCreateOptions(definition)).toEqual({
      name: "ix_users_email_digest",
      partialFilterExpression: definition.partialFilterExpression,
    })
  })

  it("stops on differing indexes", async () => {
    const manifest = selectIdentityIndexes(INDEX_MANIFEST)
    const first = manifest[0]!
    const client = {
      db: () => ({
        listCollections: () => ({
          hasNext: async () => true,
        }),
        collection: (name: string) => ({
          indexes: async () =>
            name === first.collection
              ? [
                  {
                    name: first.name,
                    key: { wrong: 1 },
                  },
                ]
              : [],
          createIndex: async () => {
            throw new Error("createIndex should not run")
          },
        }),
      }),
    }

    const result = await runIdentityIndexTool({
      client: client as never,
      dbName: "jnbk_v2_dev",
      manifest,
      mode: "apply",
    })

    expect(result.stopped).toBe(true)
    expect(result.applied).toEqual([])
  })

  it("never exposes dropIndex behavior", async () => {
    const manifest = selectIdentityIndexes(INDEX_MANIFEST)
    const client = {
      db: () => ({
        listCollections: () => ({
          hasNext: async () => true,
        }),
        collection: () => ({
          indexes: async () => [{ name: "unexpected_index", key: { foo: 1 } }],
          dropIndex: async () => {
            throw new Error("dropIndex must not be called")
          },
          createIndex: async () => "ok",
        }),
      }),
    }

    const result = await runIdentityIndexTool({
      client: client as never,
      dbName: "jnbk_v2_dev",
      manifest,
      mode: "apply",
    })

    expect(result.stopped).toBe(true)
    expect(result.stopReason).toContain("unexpected_index")
  })
})
