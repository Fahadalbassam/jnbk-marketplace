import { randomUUID } from "node:crypto"

import { MongoServerError, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { AddressRepository } from "@/lib/db/repositories/address.repository"
import {
  AUDIT_SOURCE_EVENT_DIGEST_PATTERN,
  AUDIT_SOURCE_SYSTEM_MAX_LENGTH,
  profileBootstrapSourceDigest,
} from "@/lib/db/repositories/account-profile-audit.repository"
import { NotificationPreferencesRepository } from "@/lib/db/repositories/notification-preferences.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

describe("account profile audit source contract", () => {
  it("emits a bounded source system and canonical SHA-256 digest", () => {
    const owner = parseInternalUserId(randomUUID())
    const digest = profileBootstrapSourceDigest(owner)

    expect("jnbk_auth_callback".length).toBeLessThanOrEqual(
      AUDIT_SOURCE_SYSTEM_MAX_LENGTH
    )
    expect(AUDIT_SOURCE_EVENT_DIGEST_PATTERN.test(digest)).toBe(true)
  })
})

describe("address repository", () => {
  it("scopes reads and writes to owner", async () => {
    const { db } = createInMemoryAuthDb()
    const addresses = new AddressRepository({ db })
    const ctx = testRepositoryContext()
    const ownerA = parseInternalUserId(randomUUID())
    const ownerB = parseInternalUserId(randomUUID())

    const created = await addresses.createAddress(ctx, {
      addressId: randomUUID(),
      ownerUserId: ownerA,
      purpose: "buyer_destination",
      label: "Home",
      recipientName: "Buyer",
      phone: "+966500000000",
      line1: "Street 1",
      district: "District",
      city: "Riyadh",
      isDefault: true,
    })

    expect(created.ok).toBe(true)
    if (!created.ok) return

    const foreign = await addresses.findByOwnerAndId(
      ctx,
      { ownerUserId: ownerB },
      created.value._id
    )
    expect(foreign.ok && foreign.value).toBeNull()
  })

  it("enforces optimistic version on update", async () => {
    const { db } = createInMemoryAuthDb()
    const addresses = new AddressRepository({ db })
    const ctx = testRepositoryContext()
    const owner = parseInternalUserId(randomUUID())

    const created = await addresses.createAddress(ctx, {
      addressId: randomUUID(),
      ownerUserId: owner,
      purpose: "seller_origin",
      label: "Warehouse",
      recipientName: "Seller",
      phone: "+966511111111",
      line1: "Industrial",
      district: "District",
      city: "Jeddah",
    })

    expect(created.ok).toBe(true)
    if (!created.ok) return

    const conflict = await addresses.updateByOwner(
      ctx,
      { ownerUserId: owner },
      created.value._id,
      99,
      { label: "Updated" }
    )
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) {
      expect(conflict.code).toBe("VERSION_CONFLICT")
    }
  })
})

describe("profile repository", () => {
  it("maps private profile fields with version", async () => {
    const { db } = createInMemoryAuthDb()
    const profiles = new ProfileRepository({ db })
    const ctx = testRepositoryContext()
    const owner = parseInternalUserId(randomUUID())

    const created = await profiles.createProfile(ctx, {
      profileId: randomUUID(),
      userId: owner,
      displayName: "Member",
      locale: "en",
    })

    expect(created.ok).toBe(true)
    if (created.ok) {
      expect(created.value.version).toBe(1)
      expect(created.value.displayName).toBe("Member")
    }
  })

  it("maps a concurrent owner-profile create race to one conflict", async () => {
    const { db, store } = createInMemoryAuthDb()
    const profiles = new ProfileRepository({ db })
    const ctx = testRepositoryContext()
    const owner = parseInternalUserId(randomUUID())

    const results = await Promise.all([
      profiles.createProfile(ctx, {
        profileId: randomUUID(),
        userId: owner,
        displayName: "Member",
        locale: "en",
      }),
      profiles.createProfile(ctx, {
        profileId: randomUUID(),
        userId: owner,
        displayName: "Member",
        locale: "en",
      }),
    ])

    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([
      expect.objectContaining({ ok: false, code: "STATE_CONFLICT" }),
    ])
    expect(store.profiles).toHaveLength(1)
  })

  it("fails closed on duplicate or corrupt owner profile state", async () => {
    const { db, store } = createInMemoryAuthDb()
    const profiles = new ProfileRepository({ db })
    const ctx = testRepositoryContext()
    const owner = parseInternalUserId(randomUUID())
    const now = new Date()
    const firstProfileId = randomUUID()

    store.profiles.set(firstProfileId, {
      _id: firstProfileId,
      userId: owner,
      displayName: "Member",
      bio: "",
      avatarUploadId: null,
      locale: "en",
      state: "active",
      publicHandleKey: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    })
    const first = store.profiles.get(firstProfileId)!
    store.profiles.set(randomUUID(), {
      ...first,
      _id: randomUUID(),
    })

    const duplicate = await profiles.inspectByOwner(ctx, {
      ownerUserId: owner,
    })
    expect(duplicate).toEqual({ ok: true, value: { status: "duplicate" } })

    store.profiles.clear()
    store.profiles.set(firstProfileId, {
      ...first,
      displayName: "",
    })
    const corrupt = await profiles.inspectByOwner(ctx, { ownerUserId: owner })
    expect(corrupt).toEqual({ ok: true, value: { status: "corrupt" } })

    store.profiles.set(firstProfileId, {
      ...first,
      publicHandleKey: 42 as never,
    })
    const corruptHandle = await profiles.inspectByOwner(ctx, {
      ownerUserId: owner,
    })
    expect(corruptHandle).toEqual({
      ok: true,
      value: { status: "corrupt" },
    })
  })
})

describe("notification preferences repository", () => {
  it("atomically establishes version 1 from the version-0 read model", async () => {
    const { db, store } = createInMemoryAuthDb()
    const preferences = new NotificationPreferencesRepository({ db })
    const ctx = testRepositoryContext()
    const owner = parseInternalUserId(randomUUID())

    const created = await preferences.updateByOwner(
      ctx,
      { ownerUserId: owner },
      0,
      { marketingEnabled: true }
    )

    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.value).toMatchObject({
      ownerUserId: owner,
      marketingEnabled: true,
      securityAlertsEnabled: true,
      version: 1,
    })
    expect(store.notificationPreferences).toHaveLength(1)

    const updated = await preferences.updateByOwner(
      ctx,
      { ownerUserId: owner },
      1,
      { inAppEnabled: false }
    )
    expect(updated.ok).toBe(true)
    if (updated.ok) {
      expect(updated.value.version).toBe(2)
      expect(updated.value.inAppEnabled).toBe(false)
    }
  })

  it("maps only a proven duplicate-key first-write race to VERSION_CONFLICT", async () => {
    const duplicateKey = new MongoServerError({ message: "duplicate key" })
    duplicateKey.code = 11000
    const findOneAndUpdate = vi.fn(async () => {
      throw duplicateKey
    })
    const db = {
      collection: () => ({ findOneAndUpdate }),
    } as unknown as Db
    const preferences = new NotificationPreferencesRepository({ db })
    const owner = parseInternalUserId(randomUUID())

    const result = await preferences.updateByOwner(
      testRepositoryContext(),
      { ownerUserId: owner },
      0,
      { marketingEnabled: true }
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe("VERSION_CONFLICT")
    }
  })

  it("propagates a generic first-write database exception", async () => {
    const databaseError = new Error("private database endpoint")
    const findOneAndUpdate = vi.fn(async () => {
      throw databaseError
    })
    const db = {
      collection: () => ({ findOneAndUpdate }),
    } as unknown as Db
    const preferences = new NotificationPreferencesRepository({ db })
    const owner = parseInternalUserId(randomUUID())

    await expect(
      preferences.updateByOwner(
        testRepositoryContext(),
        { ownerUserId: owner },
        0,
        { marketingEnabled: true }
      )
    ).rejects.toBe(databaseError)
  })
})
