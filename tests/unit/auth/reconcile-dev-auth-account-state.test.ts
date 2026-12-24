import { randomUUID } from "node:crypto"

import { describe, expect, it } from "vitest"

import {
  formatReconcileDevAccountStateReport,
  RECONCILE_DEV_ACCOUNT_STATE_APPLY_CONFIRM_EXPECTED,
  runReconcileDevAccountState,
  validateReconcileDevAccountStateEnv,
} from "@/lib/auth/reconcile-dev-auth-account-state"
import { parseInternalUserId } from "@/lib/db/object-id"

function validEnv(overrides: Record<string, string> = {}) {
  return {
    APP_ENV: "development",
    MONGODB_DB_NAME: "jnbk_v2_dev",
    MONGODB_URI: "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority",
    JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM: RECONCILE_DEV_ACCOUNT_STATE_APPLY_CONFIRM_EXPECTED,
    ...overrides,
  }
}

type MemoryStore = {
  users: Map<string, Record<string, unknown>>
  identityLinks: Map<string, Record<string, unknown>>
  roleAssignments: Map<string, Record<string, unknown>>
  capabilityGrants: Map<string, Record<string, unknown>>
}

function createMemoryClient(store: MemoryStore) {
  return {
  db: () => ({
    collection: (name: string) => {
      const map =
        name === "users"
          ? store.users
          : name === "identity_links"
            ? store.identityLinks
            : name === "role_assignments"
              ? store.roleAssignments
              : name === "capability_grants"
                ? store.capabilityGrants
                : null

      if (!map) {
        throw new Error(`unknown collection ${name}`)
      }

      return {
        countDocuments: async (filter: Record<string, unknown> = {}) => {
          const values = [...map.values()]
          return values.filter((doc) =>
            Object.entries(filter).every(([key, value]) => doc[key] === value)
          ).length
        },
        findOne: async (filter: Record<string, unknown> = {}) => {
          return (
            [...map.values()].find((doc) =>
              Object.entries(filter).every(([key, value]) => doc[key] === value)
            ) ?? null
          )
        },
        updateOne: async (
          filter: Record<string, unknown>,
          update: {
            $set?: Record<string, unknown>
            $inc?: Record<string, number>
          }
        ) => {
          const doc = [...map.values()].find((candidate) =>
            Object.entries(filter).every(([key, value]) => candidate[key] === value)
          )
          if (!doc) {
            return { matchedCount: 0, modifiedCount: 0 }
          }
          if (update.$set) {
            Object.assign(doc, update.$set)
          }
          if (update.$inc) {
            for (const [key, delta] of Object.entries(update.$inc)) {
              doc[key] = Number(doc[key] ?? 0) + delta
            }
          }
          return { matchedCount: 1, modifiedCount: 1 }
        },
      }
    },
  }),
  }
}

function seedPendingPair(store: MemoryStore) {
  const userId = parseInternalUserId(randomUUID())
  const linkId = randomUUID()
  const now = new Date()

  store.users.set(String(userId), {
    _id: userId,
    accountState: "pending",
    onboardingState: "not_started",
    defaultLocale: "en",
    version: 1,
    createdAt: now,
    updatedAt: now,
  })

  store.identityLinks.set(linkId, {
    _id: linkId,
    userId,
    issuer: "https://tenant.auth0.com",
    subject: "auth0|test-user",
    connection: "jnbk-test-db",
    status: "active",
    firstLinkedAt: now,
    lastAuthenticatedAt: now,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
}

describe("reconcile dev account state guards", () => {
  it("defaults to dry-run validation without apply confirmation", () => {
    expect(validateReconcileDevAccountStateEnv(validEnv(), false)).toBeNull()
    expect(
      validateReconcileDevAccountStateEnv(
        validEnv({ JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM: "wrong" }),
        false
      )
    ).toBeNull()
  })

  it("rejects test and production databases", () => {
    expect(
      validateReconcileDevAccountStateEnv(validEnv({ MONGODB_DB_NAME: "jnbk_v2_test" }), false)
    ).toContain("forbidden")
    expect(
      validateReconcileDevAccountStateEnv(validEnv({ MONGODB_DB_NAME: "jnbk_v2_prod" }), false)
    ).toContain("forbidden")
  })

  it("requires exact apply confirmation", () => {
    expect(validateReconcileDevAccountStateEnv(validEnv(), true)).toBeNull()
    expect(
      validateReconcileDevAccountStateEnv(
        validEnv({ JNBK_DEV_ACCOUNT_STATE_APPLY_CONFIRM: "cluster0/jnbk_v2_test" }),
        true
      )
    ).toContain("mismatch")
  })
})

describe("reconcile dev account state execution", () => {
  it("dry-runs a pending complete pair without mutation", async () => {
    const store: MemoryStore = {
      users: new Map(),
      identityLinks: new Map(),
      roleAssignments: new Map(),
      capabilityGrants: new Map(),
    }
    seedPendingPair(store)

    const result = await runReconcileDevAccountState(validEnv(), "dry-run", {
      connect: async () => createMemoryClient(store) as never,
      disconnect: async () => undefined,
    })

    expect(result.readyToApply).toBe("yes")
    expect(result.mutationPerformed).toBe("no")
    expect(result.plannedTransition).toBe("pending-to-enabled")
    expect(result.currentAccountState).toBe("pending")
    expect(formatReconcileDevAccountStateReport(result)).not.toMatch(/@|mongodb/i)
  })

  it("applies exactly one CAS transition", async () => {
    const store: MemoryStore = {
      users: new Map(),
      identityLinks: new Map(),
      roleAssignments: new Map(),
      capabilityGrants: new Map(),
    }
    seedPendingPair(store)

    const result = await runReconcileDevAccountState(validEnv(), "apply", {
      connect: async () => createMemoryClient(store) as never,
      disconnect: async () => undefined,
    })

    expect(result.mutationPerformed).toBe("yes")
    expect(result.casMatchedCount).toBe(1)
    expect(result.casModifiedCount).toBe(1)
    expect(result.currentAccountState).toBe("enabled")
    expect(result.onboardingState).toBe("not_started")
    expect(result.rolesCapabilities).toBe("zero")
  })

  it("refuses a second apply after enabled", async () => {
    const store: MemoryStore = {
      users: new Map(),
      identityLinks: new Map(),
      roleAssignments: new Map(),
      capabilityGrants: new Map(),
    }
    seedPendingPair(store)

    await runReconcileDevAccountState(validEnv(), "apply", {
      connect: async () => createMemoryClient(store) as never,
      disconnect: async () => undefined,
    })

    const second = await runReconcileDevAccountState(validEnv(), "apply", {
      connect: async () => createMemoryClient(store) as never,
      disconnect: async () => undefined,
    })

    expect(second.stopped).toBe(true)
    expect(second.mutationPerformed).toBe("no")
    expect(second.currentAccountState).toBe("enabled")
  })

  it("refuses orphaned pairs", async () => {
    const store: MemoryStore = {
      users: new Map(),
      identityLinks: new Map(),
      roleAssignments: new Map(),
      capabilityGrants: new Map(),
    }
    seedPendingPair(store)
    const orphanLinkId = randomUUID()
    store.identityLinks.set(orphanLinkId, {
      ...store.identityLinks.values().next().value,
      _id: orphanLinkId,
      userId: parseInternalUserId(randomUUID()),
    })

    const result = await runReconcileDevAccountState(validEnv(), "dry-run", {
      connect: async () => createMemoryClient(store) as never,
      disconnect: async () => undefined,
    })

    expect(result.stopped).toBe(true)
    expect(result.readyToApply).toBe("no")
  })

  it("refuses roles or capabilities", async () => {
    const store: MemoryStore = {
      users: new Map(),
      identityLinks: new Map(),
      roleAssignments: new Map(),
      capabilityGrants: new Map(),
    }
    seedPendingPair(store)
    const userId = store.users.values().next().value!._id
    store.roleAssignments.set("role-1", { userId, roleCode: "admin" })

    const result = await runReconcileDevAccountState(validEnv(), "dry-run", {
      connect: async () => createMemoryClient(store) as never,
      disconnect: async () => undefined,
    })

    expect(result.stopped).toBe(true)
    expect(result.stopReason).toContain("roles")
  })
})
