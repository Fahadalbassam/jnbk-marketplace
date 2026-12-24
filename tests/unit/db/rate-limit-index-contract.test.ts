import { describe, expect, it } from "vitest"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"

describe("rate limit index contract", () => {
  const counterBucket = INDEX_MANIFEST.find(
    (item) => item.name === "uq_rate_counter_bucket"
  )
  const replayKey = INDEX_MANIFEST.find(
    (item) => item.name === "uq_rate_replay_key"
  )
  const replayExpiry = INDEX_MANIFEST.find(
    (item) => item.name === "ix_rate_replay_expiry"
  )
  const ttlPurge = INDEX_MANIFEST.find((item) => item.name === "ttl_rate_purge")

  it("pins unique counter bucket identity with entryType first", () => {
    expect(counterBucket).toEqual(
      expect.objectContaining({
        collection: "rate_limit_state",
        unique: true,
        keys: {
          entryType: 1,
          policyCode: 1,
          scopeDigest: 1,
          subjectDigest: 1,
          windowStart: 1,
        },
        partialFilterExpression: { entryType: "counter" },
      })
    )
  })

  it("pins unique replay key identity with entryType replay partial filter", () => {
    expect(replayKey).toEqual(
      expect.objectContaining({
        collection: "rate_limit_state",
        unique: true,
        keys: { namespace: 1, keyDigest: 1 },
        partialFilterExpression: { entryType: "replay" },
      })
    )
  })

  it("pins replay expiry support with entryType replay partial filter", () => {
    expect(replayExpiry).toEqual(
      expect.objectContaining({
        collection: "rate_limit_state",
        keys: { namespace: 1, state: 1, expiresAt: 1 },
        partialFilterExpression: { entryType: "replay" },
      })
    )
    expect(replayExpiry?.unique).toBeUndefined()
  })

  it("pins TTL cleanup on purgeAfter without authorizing by TTL", () => {
    expect(ttlPurge).toEqual(
      expect.objectContaining({
        collection: "rate_limit_state",
        keys: { purgeAfter: 1 },
        expireAfterSeconds: 0,
      })
    )
    expect(ttlPurge?.unique).toBeUndefined()
  })
})
