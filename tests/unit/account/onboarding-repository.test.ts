import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { createOnboardingPreferencesV1 } from "@/lib/account/onboarding/preferences"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UserDocument } from "@/lib/db/repositories/user-document"
import {
  USER_ONBOARDING_PROJECTION,
  USER_PROJECTION,
} from "@/lib/db/repositories/user-document"
import { UserRepository } from "@/lib/db/repositories/user.repository"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000404")
const NOW = new Date("2026-08-16T10:00:00.000Z")

function repositoryContext(): RepositoryContext {
  return Object.freeze({
    requestId: "repository-request",
    correlationId: "repository-correlation",
    actorUserId: OWNER,
    securityVersion: 4,
  })
}

function transactionContext(): TransactionalRepositoryContext {
  return Object.freeze({
    ...repositoryContext(),
    session: {
      inTransaction: () => true,
    } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  })
}

function completedDocument(): UserDocument {
  return Object.freeze({
    _id: OWNER,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "ar",
    onboardingPreferences: createOnboardingPreferencesV1([
      "buy_products",
      "provide_services",
    ])!,
    securityVersion: 4,
    createdAt: NOW,
    updatedAt: NOW,
    version: 10,
  })
}

describe("user onboarding repository boundary", () => {
  it("uses the full owner/version/security/state CAS and changes only completion fields", async () => {
    const findOneAndUpdate = vi.fn(
      async (
        _filter: Record<string, unknown>,
        _update: {
          $set: Record<string, unknown>
          $inc: Record<string, unknown>
        },
        _options: Record<string, unknown>
      ) => {
        void _filter
        void _update
        void _options
        return completedDocument()
      }
    )
    const db = {
      collection: () => ({ findOneAndUpdate }),
    } as unknown as Db
    const repository = new UserRepository({ db })
    const preferences = createOnboardingPreferencesV1([
      "provide_services",
      "buy_products",
    ])!

    const result = await repository.completeOnboardingCas(
      transactionContext(),
      {
        ownerUserId: OWNER,
        expectedVersion: 9,
        expectedSecurityVersion: 4,
        locale: "ar",
        preferences,
      }
    )

    expect(result).toMatchObject({
      ok: true,
      value: {
        _id: OWNER,
        onboardingState: "completed",
        onboardingPreferences: {
          version: 1,
          intents: ["buy_products", "provide_services"],
        },
      },
    })
    const [filter, update, options] = findOneAndUpdate.mock.calls[0]!
    expect(filter).toEqual({
      _id: OWNER,
      version: 9,
      accountState: "enabled",
      onboardingState: { $in: ["not_started", "in_progress"] },
      securityVersion: 4,
    })
    expect(update).toMatchObject({
      $set: {
        onboardingState: "completed",
        defaultLocale: "ar",
        onboardingPreferences: {
          version: 1,
          intents: ["buy_products", "provide_services"],
        },
      },
      $inc: { version: 1 },
    })
    expect(Object.keys(update.$set).sort()).toEqual([
      "defaultLocale",
      "onboardingPreferences",
      "onboardingState",
      "updatedAt",
    ])
    expect(update.$set).not.toHaveProperty("accountState")
    expect(update.$set).not.toHaveProperty("securityVersion")
    expect(update.$set).not.toHaveProperty("grants")
    expect(options).toMatchObject({
      projection: USER_ONBOARDING_PROJECTION,
      returnDocument: "after",
    })
  })

  it("supports the legacy missing-securityVersion representation only for expected version 1", async () => {
    const findOneAndUpdate = vi.fn(
      async (
        _filter: Record<string, unknown>,
        _update: Record<string, unknown>,
        _options: Record<string, unknown>
      ) => {
        void _filter
        void _update
        void _options
        return {
          ...completedDocument(),
          securityVersion: 1,
        }
      }
    )
    const repository = new UserRepository({
      db: {
        collection: () => ({ findOneAndUpdate }),
      } as unknown as Db,
    })

    await repository.completeOnboardingCas(transactionContext(), {
      ownerUserId: OWNER,
      expectedVersion: 9,
      expectedSecurityVersion: 1,
      locale: "ar",
      preferences: createOnboardingPreferencesV1(["hire_services"])!,
    })

    expect(findOneAndUpdate.mock.calls[0]?.[0]).toMatchObject({
      $or: [{ securityVersion: 1 }, { securityVersion: { $exists: false } }],
    })
  })

  it("returns a safe conflict when the completion CAS does not match", async () => {
    const repository = new UserRepository({
      db: {
        collection: () => ({ findOneAndUpdate: vi.fn(async () => null) }),
      } as unknown as Db,
    })

    const result = await repository.completeOnboardingCas(
      transactionContext(),
      {
        ownerUserId: OWNER,
        expectedVersion: 9,
        expectedSecurityVersion: 4,
        locale: "ar",
        preferences: createOnboardingPreferencesV1(["sell_products"])!,
      }
    )

    expect(result).toEqual({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "User onboarding transition conflict",
    })
  })

  it("cannot run the completion transition outside a required transaction", async () => {
    const repository = new UserRepository({
      db: {
        collection: () => ({ findOneAndUpdate: vi.fn() }),
      } as unknown as Db,
    })

    await expect(
      repository.completeOnboardingCas(repositoryContext(), {
        ownerUserId: OWNER,
        expectedVersion: 9,
        expectedSecurityVersion: 4,
        locale: "ar",
        preferences: createOnboardingPreferencesV1(["sell_products"])!,
      })
    ).rejects.toThrow(/transaction session/i)
  })

  it("keeps private intents out of the principal-facing user projection", async () => {
    const findOne = vi.fn(
      async (
        _filter: Record<string, unknown>,
        _options: Record<string, unknown>
      ) => {
        void _filter
        void _options
        return completedDocument()
      }
    )
    const repository = new UserRepository({
      db: {
        collection: () => ({ findOne }),
      } as unknown as Db,
    })

    const result = await repository.findByUserId(repositoryContext(), OWNER)

    expect(result.ok && result.value).not.toHaveProperty(
      "onboardingPreferences"
    )
    expect(USER_PROJECTION).not.toHaveProperty("onboardingPreferences")
    expect(findOne.mock.calls[0]?.[1]).toMatchObject({
      projection: USER_PROJECTION,
    })
  })
})
