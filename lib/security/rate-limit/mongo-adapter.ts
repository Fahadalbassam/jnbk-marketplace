import "server-only"

import { MongoServerError, type Collection, type Db } from "mongodb"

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

type RateLimitCounterDocument = {
  entryType: "counter"
  policyCode: string
  subjectDigest: string
  scopeDigest: string
  windowStart: Date
  windowEnd: Date
  count: number
  state: "open" | "exhausted"
  purgeAfter: Date
  version: number
}

const MAX_CONSUME_ATTEMPTS = 8

function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000
}

export class MongoRateLimitAdapter implements RateLimitAdapter {
  constructor(
    private readonly db: Db,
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

    let collection: Collection<RateLimitCounterDocument>
    try {
      collection =
        this.db.collection<RateLimitCounterDocument>("rate_limit_state")
    } catch {
      return Object.freeze({
        outcome: "unavailable",
        policyVersion: input.policyVersion,
      })
    }

    for (const policy of this.policies) {
      const subjectDigest = subjectDigestForPolicy(
        policy,
        normalizedInput,
        this.keyMaterial
      )
      if (!subjectDigest) {
        continue
      }

      let decision: RateLimitDecision | null = null
      try {
        decision = await this.consumePolicyBucket(
          collection,
          policy,
          normalizedInput,
          subjectDigest
        )
      } catch {
        return Object.freeze({
          outcome: "unavailable",
          policyVersion: input.policyVersion,
        })
      }

      if (decision) {
        return decision
      }
    }

    return Object.freeze({
      outcome: "allowed",
      policyVersion: input.policyVersion,
    })
  }

  private async consumePolicyBucket(
    collection: Collection<RateLimitCounterDocument>,
    policy: RateLimitPolicyDefinition,
    input: RateLimitCheckInput,
    subjectDigest: string
  ): Promise<RateLimitDecision | null> {
    const windowStart = windowStartFor(input.now, policy.windowMs)
    const windowEnd = windowEndFor(windowStart, policy.windowMs)
    const scopeDigest = policy.dimension
    const policyCode = policyIdentity(policy)

    const filter = {
      entryType: "counter" as const,
      policyCode,
      subjectDigest,
      scopeDigest,
      windowStart,
    }

    const insertDocument: RateLimitCounterDocument = {
      entryType: "counter",
      policyCode,
      subjectDigest,
      scopeDigest,
      windowStart,
      windowEnd,
      purgeAfter: new Date(windowEnd.getTime() + policy.windowMs),
      count: input.cost,
      state: "open",
      version: 1,
    }

    for (let attempt = 0; attempt < MAX_CONSUME_ATTEMPTS; attempt += 1) {
      const updated = await collection.findOneAndUpdate(
        {
          ...filter,
          count: { $lte: policy.limit - input.cost },
        },
        {
          $inc: { count: input.cost },
          $set: { state: "open" },
        },
        { returnDocument: "after" }
      )

      if (updated) {
        if (updated.count >= policy.limit) {
          await collection
            .updateOne(filter, { $set: { state: "exhausted" } })
            .catch(() => undefined)
        }
        return null
      }

      try {
        await collection.insertOne(insertDocument)
        if (input.cost >= policy.limit) {
          await collection
            .updateOne(filter, { $set: { state: "exhausted" } })
            .catch(() => undefined)
        }
        return null
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          const existing = await collection.findOne(filter)
          if (!existing) {
            continue
          }
          if (existing.count <= policy.limit - input.cost) {
            continue
          }
          return Object.freeze({
            outcome: "limited",
            retryAfterSeconds: coarseRetryAfterSeconds(input.now, windowEnd),
            policyVersion: policy.version,
          })
        }
        throw error
      }
    }

    return Object.freeze({
      outcome: "limited",
      retryAfterSeconds: coarseRetryAfterSeconds(input.now, windowEnd),
      policyVersion: policy.version,
    })
  }
}

export class UnavailableRateLimitAdapter implements RateLimitAdapter {
  async checkAndConsume(input: RateLimitCheckInput): Promise<RateLimitDecision> {
    void input
    return Object.freeze({
      outcome: "unavailable",
      policyVersion: "unavailable",
    })
  }
}
