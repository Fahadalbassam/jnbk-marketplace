import "server-only"

import type { Db } from "mongodb"

import type {
  PhoneVerificationLimiter,
  PhoneVerificationLimiterInput,
} from "@/lib/account/phone-verification/application"
import {
  PHONE_VERIFICATION_START_POLICIES,
  PHONE_VERIFICATION_VERIFY_LOOKUP_POLICIES,
  PHONE_VERIFICATION_VERIFY_TARGET_POLICIES,
} from "@/lib/security/rate-limit/policies"
import { MongoRateLimitAdapter } from "@/lib/security/rate-limit/mongo-adapter"
import {
  compositeRateKey,
  networkRateKey,
  principalRateKey,
  targetRateKey,
  type RateLimitAdapter,
} from "@/lib/security/rate-limit"

const PHONE_SEND_ACTION = "account.phone-verification.send"
const PHONE_VERIFY_ACTION = "account.phone-verification.verify"
const PHONE_VERIFY_LOOKUP_ACTION = "account.phone-verification.verify-lookup"
const POLICY_VERSION = "account-phone-verification-v1"
// The central request-origin authority intentionally emits a truncated
// 128-bit (32 hex character) network digest. Phone, challenge, and credential
// fingerprints remain full 256-bit (64 hex character) digests.
const NETWORK_DIGEST_PATTERN = /^[a-f0-9]{32}$/u
const AUTHORITY_DIGEST_PATTERN = /^[a-f0-9]{64}$/u

type PhoneLimiterAdapters = Readonly<{
  start: RateLimitAdapter
  verifyLookup: RateLimitAdapter
  verifyTarget: RateLimitAdapter
  keyMaterial?: string
}>

function unavailable(): Awaited<ReturnType<PhoneVerificationLimiter["check"]>> {
  return Object.freeze({ outcome: "unavailable" })
}

function validInput(input: PhoneVerificationLimiterInput): boolean {
  return (
    Number.isFinite(input.now.getTime()) &&
    NETWORK_DIGEST_PATTERN.test(input.networkDigest) &&
    AUTHORITY_DIGEST_PATTERN.test(input.credentialBindingDigest) &&
    (input.action === "verify_lookup"
      ? AUTHORITY_DIGEST_PATTERN.test(input.challengeDigest)
      : AUTHORITY_DIGEST_PATTERN.test(input.phoneDigest))
  )
}

/** Build the application limiter over persistent, production-capable ports. */
export function createPhoneVerificationLimiterFromAdapters(
  adapters: PhoneLimiterAdapters
): PhoneVerificationLimiter {
  return Object.freeze({
    async check(input) {
      if (!validInput(input)) return unavailable()

      const common = {
        principalKey: principalRateKey(input.ownerUserId, adapters.keyMaterial),
        networkKey: networkRateKey(input.networkDigest, adapters.keyMaterial),
        credentialKey: compositeRateKey(
          "credential",
          [input.credentialBindingDigest],
          adapters.keyMaterial
        ),
        cost: 1,
        policyVersion: POLICY_VERSION,
        now: input.now,
      } as const

      const adapter =
        input.action === "start"
          ? adapters.start
          : input.action === "verify_lookup"
            ? adapters.verifyLookup
            : adapters.verifyTarget
      const action =
        input.action === "start"
          ? PHONE_SEND_ACTION
          : input.action === "verify_lookup"
            ? PHONE_VERIFY_LOOKUP_ACTION
            : PHONE_VERIFY_ACTION
      const targetKey =
        input.action === "verify_lookup"
          ? targetRateKey(input.challengeDigest, adapters.keyMaterial)
          : targetRateKey(input.phoneDigest, adapters.keyMaterial)

      try {
        const result = await adapter.checkAndConsume({
          action,
          ...common,
          targetKey,
        })
        if (result.outcome === "allowed") {
          return Object.freeze({ outcome: "allowed" as const })
        }
        if (
          result.outcome === "limited" &&
          Number.isInteger(result.retryAfterSeconds) &&
          result.retryAfterSeconds >= 1 &&
          result.retryAfterSeconds <= 3_600
        ) {
          return Object.freeze({
            outcome: "limited" as const,
            retryAfterSeconds: result.retryAfterSeconds,
          })
        }
        return unavailable()
      } catch {
        return unavailable()
      }
    },
  })
}

/**
 * Production runtime uses Mongo directly. There is deliberately no memory
 * fallback for phone send/verify abuse controls.
 */
export function createMongoPhoneVerificationLimiter(
  input: Readonly<{
    db: Db
    keyMaterial?: string
  }>
): PhoneVerificationLimiter {
  return createPhoneVerificationLimiterFromAdapters({
    start: new MongoRateLimitAdapter(
      input.db,
      PHONE_VERIFICATION_START_POLICIES,
      input.keyMaterial
    ),
    verifyLookup: new MongoRateLimitAdapter(
      input.db,
      PHONE_VERIFICATION_VERIFY_LOOKUP_POLICIES,
      input.keyMaterial
    ),
    verifyTarget: new MongoRateLimitAdapter(
      input.db,
      PHONE_VERIFICATION_VERIFY_TARGET_POLICIES,
      input.keyMaterial
    ),
    keyMaterial: input.keyMaterial,
  })
}
