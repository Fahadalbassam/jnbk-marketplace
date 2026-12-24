// @vitest-environment node

import { describe, expect, it, vi } from "vitest"

import { createPhoneVerificationLimiterFromAdapters } from "@/lib/account/phone-verification/rate-limit"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { RateLimitAdapter } from "@/lib/security/rate-limit"
import { deriveClientNetwork } from "@/lib/security/request-origin/trusted-proxy"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000401")
const NOW = new Date("2026-08-21T18:00:00.000Z")
const NETWORK_DIGEST = "a".repeat(32)
const DIGEST_B = "b".repeat(64)
const DIGEST_C = "c".repeat(64)

function adapter(
  implementation: RateLimitAdapter["checkAndConsume"] = async (input) => ({
    outcome: "allowed",
    policyVersion: input.policyVersion,
  })
) {
  return {
    checkAndConsume: vi.fn(implementation),
  } satisfies RateLimitAdapter
}

function limiter(
  input: Partial<{
    start: RateLimitAdapter
    verifyLookup: RateLimitAdapter
    verifyTarget: RateLimitAdapter
  }> = {}
) {
  const start = input.start ?? adapter()
  const verifyLookup = input.verifyLookup ?? adapter()
  const verifyTarget = input.verifyTarget ?? adapter()
  return {
    start,
    verifyLookup,
    verifyTarget,
    value: createPhoneVerificationLimiterFromAdapters({
      start,
      verifyLookup,
      verifyTarget,
      keyMaterial: "phone-rate-limit-test-key-material",
    }),
  }
}

describe("P1 persistent phone limiter composition", () => {
  it("routes SEND to the exact multi-dimensional adapter without raw identity", async () => {
    const test = limiter()
    await expect(
      test.value.check({
        action: "start",
        ownerUserId: OWNER,
        networkDigest: NETWORK_DIGEST,
        phoneDigest: DIGEST_B,
        credentialBindingDigest: DIGEST_C,
        now: NOW,
      })
    ).resolves.toEqual({ outcome: "allowed" })

    expect(test.start.checkAndConsume).toHaveBeenCalledTimes(1)
    expect(test.verifyLookup.checkAndConsume).not.toHaveBeenCalled()
    expect(test.verifyTarget.checkAndConsume).not.toHaveBeenCalled()
    const serialized = JSON.stringify(
      vi.mocked(test.start.checkAndConsume).mock.calls[0]?.[0]
    )
    expect(serialized).toContain("account.phone-verification.send")
    expect(serialized).not.toContain(OWNER)
    expect(serialized).not.toContain(DIGEST_B)
    expect(serialized).not.toContain(DIGEST_C)
  })

  it("separates challenge lookup abuse from exact-phone verification", async () => {
    const test = limiter()
    await test.value.check({
      action: "verify_lookup",
      ownerUserId: OWNER,
      networkDigest: NETWORK_DIGEST,
      challengeDigest: DIGEST_B,
      credentialBindingDigest: DIGEST_C,
      now: NOW,
    })
    await test.value.check({
      action: "verify",
      ownerUserId: OWNER,
      networkDigest: NETWORK_DIGEST,
      phoneDigest: DIGEST_B,
      credentialBindingDigest: DIGEST_C,
      now: NOW,
    })

    expect(test.verifyLookup.checkAndConsume).toHaveBeenCalledTimes(1)
    expect(test.verifyTarget.checkAndConsume).toHaveBeenCalledTimes(1)
    expect(test.start.checkAndConsume).not.toHaveBeenCalled()
  })

  it("passes through only a bounded safe retry delay", async () => {
    const limited = limiter({
      start: adapter(async (input) => ({
        outcome: "limited",
        retryAfterSeconds: 3_600,
        policyVersion: input.policyVersion,
      })),
    })
    await expect(
      limited.value.check({
        action: "start",
        ownerUserId: OWNER,
        networkDigest: NETWORK_DIGEST,
        phoneDigest: DIGEST_B,
        credentialBindingDigest: DIGEST_C,
        now: NOW,
      })
    ).resolves.toEqual({ outcome: "limited", retryAfterSeconds: 3_600 })

    const invalid = limiter({
      start: adapter(async (input) => ({
        outcome: "limited",
        retryAfterSeconds: 86_400,
        policyVersion: input.policyVersion,
      })),
    })
    await expect(
      invalid.value.check({
        action: "start",
        ownerUserId: OWNER,
        networkDigest: NETWORK_DIGEST,
        phoneDigest: DIGEST_B,
        credentialBindingDigest: DIGEST_C,
        now: NOW,
      })
    ).resolves.toEqual({ outcome: "unavailable" })
  })

  it("fails closed before the adapter for malformed opaque identities", async () => {
    const test = limiter()
    await expect(
      test.value.check({
        action: "start",
        ownerUserId: OWNER,
        networkDigest: "192.0.2.1",
        phoneDigest: "+966551234567",
        credentialBindingDigest: "session-reference",
        now: NOW,
      })
    ).resolves.toEqual({ outcome: "unavailable" })
    expect(test.start.checkAndConsume).not.toHaveBeenCalled()
  })

  it("accepts the exact digest emitted by the central request-origin authority", async () => {
    const test = limiter()
    const network = deriveClientNetwork(new Headers(), {
      enabled: false,
      networkKeyMaterial: "phone-rate-limit-test-key-material",
    })

    expect(network.networkDigest).toMatch(/^[a-f0-9]{32}$/u)
    await expect(
      test.value.check({
        action: "start",
        ownerUserId: OWNER,
        networkDigest: network.networkDigest,
        phoneDigest: DIGEST_B,
        credentialBindingDigest: DIGEST_C,
        now: NOW,
      })
    ).resolves.toEqual({ outcome: "allowed" })
    expect(test.start.checkAndConsume).toHaveBeenCalledTimes(1)
  })

  it("fails closed when the persistent adapter throws", async () => {
    const test = limiter({
      verifyTarget: adapter(async () => {
        throw new Error("database unavailable")
      }),
    })
    await expect(
      test.value.check({
        action: "verify",
        ownerUserId: OWNER,
        networkDigest: NETWORK_DIGEST,
        phoneDigest: DIGEST_B,
        credentialBindingDigest: DIGEST_C,
        now: NOW,
      })
    ).resolves.toEqual({ outcome: "unavailable" })
  })
})
