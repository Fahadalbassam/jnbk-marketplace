import "server-only"

import {
  DEFAULT_BROWSER_MUTATION_POLICIES,
  coarseRetryAfterSeconds,
  policyIdentity,
  windowEndFor,
  windowStartFor,
  type RateLimitPolicyDefinition,
} from "@/lib/security/rate-limit/policies"
import { subjectDigestForPolicy } from "@/lib/security/rate-limit/subject"
import type {
  RateLimitAdapter,
  RateLimitCheckInput,
  RateLimitDecision,
} from "@/lib/security/rate-limit/types"
import {
  normalizeActionId,
  normalizeRateLimitCost,
} from "@/lib/security/rate-limit/types"

type BucketKey = string

type BucketState = Readonly<{
  count: number
  windowStartMs: number
  windowEndMs: number
  policyVersion: string
}>

export class MemoryRateLimitAdapter implements RateLimitAdapter {
  private readonly buckets = new Map<BucketKey, BucketState>()

  constructor(
    private readonly policies: readonly RateLimitPolicyDefinition[] = DEFAULT_BROWSER_MUTATION_POLICIES,
    private readonly keyMaterial?: string
  ) {}

  async checkAndConsume(input: RateLimitCheckInput): Promise<RateLimitDecision> {
    const action = normalizeActionId(input.action)
    const cost = normalizeRateLimitCost(input.cost)
    if (!action || cost === null) {
      return Object.freeze({
        outcome: "unavailable",
        policyVersion: input.policyVersion,
      })
    }

    const normalizedInput = Object.freeze({ ...input, action, cost })

    for (const policy of this.policies) {
      const subjectDigest = subjectDigestForPolicy(
        policy,
        normalizedInput,
        this.keyMaterial
      )
      if (!subjectDigest) {
        continue
      }

      const windowStart = windowStartFor(input.now, policy.windowMs)
      const windowEnd = windowEndFor(windowStart, policy.windowMs)
      const bucketKey = `${policyIdentity(policy)}|${policy.dimension}|${subjectDigest}|${windowStart.getTime()}`
      const existing = this.buckets.get(bucketKey)
      const nextCount = (existing?.count ?? 0) + cost

      if (nextCount > policy.limit) {
        return Object.freeze({
          outcome: "limited",
          retryAfterSeconds: coarseRetryAfterSeconds(input.now, windowEnd),
          policyVersion: policy.version,
        })
      }

      this.buckets.set(
        bucketKey,
        Object.freeze({
          count: nextCount,
          windowStartMs: windowStart.getTime(),
          windowEndMs: windowEnd.getTime(),
          policyVersion: policy.version,
        })
      )
    }

    return Object.freeze({
      outcome: "allowed",
      policyVersion: input.policyVersion,
    })
  }
}
