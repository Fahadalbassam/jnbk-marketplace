import "server-only"

import type { AppConfig } from "@/lib/config/schema"
import { connectMongo } from "@/lib/db/client"
import { MongoRateLimitAdapter } from "@/lib/security/rate-limit/mongo-adapter"
import {
  CHAT_MUTATION_POLICIES,
  CHAT_READ_RECEIPT_POLICIES,
  DEFAULT_BROWSER_MUTATION_POLICIES,
} from "@/lib/security/rate-limit/policies"
import {
  compositeRateKey,
  networkRateKey,
  principalRateKey,
  targetRateKey,
  type RateLimitDecision,
} from "@/lib/security/rate-limit/types"

/** Socket equivalent of the generic browser guard's abuse budgets. The caller
 * supplies only authenticated connection metadata; no request can select modes.
 * Both adapters charge the global emergency bucket once per durable command. */
export async function consumeSocketMutationLimit(
  config: AppConfig,
  input: Readonly<{
    userId: string
    networkDigest: string
    operation: string
    kind: "send" | "read"
  }>
): Promise<RateLimitDecision> {
  try {
    const client = await connectMongo()
    const subjectKey = config.requestSecurity.rateLimitKeyMaterial
    const adapterKey =
      config.idempotency.fingerprintKey ?? config.session.secret
    return await new MongoRateLimitAdapter(
      client.db(config.mongodb.dbName),
      DEFAULT_BROWSER_MUTATION_POLICIES,
      adapterKey
    ).checkAndConsume({
      action: input.operation,
      principalKey: principalRateKey(input.userId, subjectKey),
      networkKey: networkRateKey(input.networkDigest, subjectKey),
      targetKey: targetRateKey(
        input.kind === "send" ? "messages" : "message-read-receipt",
        subjectKey
      ),
      cost: 1,
      now: new Date(),
      policyVersion: "v1",
    })
  } catch {
    return { outcome: "unavailable", policyVersion: "v1" }
  }
}

/** Both trusted transport adapters use exactly this persistent command budget. */
export async function consumeConversationCommandLimit(
  config: AppConfig,
  input: Readonly<{
    userId: string
    networkDigest: string
    conversationId: string
    operation: string
    kind: "send" | "read" | "typing"
  }>
): Promise<RateLimitDecision> {
  try {
    const client = await connectMongo()
    const key = config.requestSecurity.rateLimitKeyMaterial
    const policies =
      input.kind === "typing"
        ? [
            {
              policyId: "RL-CONVERSATION-TYPING",
              version: "v1",
              windowMs: 60_000,
              limit: 30,
              dimension: "target_action" as const,
            },
          ]
        : (input.kind === "send"
            ? CHAT_MUTATION_POLICIES
            : CHAT_READ_RECEIPT_POLICIES
          ).filter((policy) => policy.dimension !== "global_emergency")
    return await new MongoRateLimitAdapter(
      client.db(config.mongodb.dbName),
      policies,
      key
    ).checkAndConsume({
      action: input.operation,
      principalKey: principalRateKey(input.userId, key),
      targetKey: compositeRateKey(
        "conversation_actor",
        [input.userId, input.conversationId],
        key
      ),
      networkKey: networkRateKey(input.networkDigest, key),
      cost: 1,
      now: new Date(),
      policyVersion: "v1",
    })
  } catch {
    return { outcome: "unavailable", policyVersion: "v1" }
  }
}
