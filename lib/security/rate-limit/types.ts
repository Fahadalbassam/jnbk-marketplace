import "server-only"

import { createHmac } from "node:crypto"

export type RateLimitOutcome = "allowed" | "limited" | "unavailable"

export type RateLimitDecision = Readonly<
  | { outcome: "allowed"; policyVersion: string }
  | {
      outcome: "limited"
      retryAfterSeconds: number
      policyVersion: string
    }
  | { outcome: "unavailable"; policyVersion: string }
>

export type RateLimitCheckInput = Readonly<{
  action: string
  principalKey?: string
  networkKey: string
  targetKey?: string
  credentialKey?: string
  cost: number
  policyVersion: string
  now: Date
}>

export interface RateLimitAdapter {
  checkAndConsume(input: RateLimitCheckInput): Promise<RateLimitDecision>
}

export const MAX_ACTION_ID_LENGTH = 128
export const MAX_RATE_LIMIT_COST = 100

const ACTION_ID_PATTERN =
  /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/iu

export function normalizeActionId(action: string): string | null {
  const trimmed = action.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_ACTION_ID_LENGTH) {
    return null
  }
  if (!ACTION_ID_PATTERN.test(trimmed)) {
    return null
  }
  return trimmed.toLowerCase()
}

export function normalizeRateLimitCost(cost: number): number | null {
  if (!Number.isFinite(cost) || !Number.isInteger(cost)) {
    return null
  }
  if (cost < 1 || cost > MAX_RATE_LIMIT_COST) {
    return null
  }
  return cost
}

function hmacRateKey(
  namespace: string,
  raw: string,
  keyMaterial: string
): string {
  return createHmac("sha256", Buffer.from(keyMaterial, "utf8"))
    .update("jnbk-rate-v1:", "utf8")
    .update(namespace, "utf8")
    .update("\0", "utf8")
    .update(raw, "utf8")
    .digest("hex")
}

export function digestRateLimitKey(
  namespace: string,
  raw: string,
  keyMaterial?: string
): string {
  if (keyMaterial) {
    return hmacRateKey(namespace, raw, keyMaterial)
  }
  return createHmac("sha256", Buffer.from("jnbk-rate-v1-dev-only", "utf8"))
    .update(namespace, "utf8")
    .update("\0", "utf8")
    .update(raw, "utf8")
    .digest("hex")
}

export function principalRateKey(
  userId: string,
  keyMaterial?: string
): string {
  return digestRateLimitKey("principal", userId, keyMaterial)
}

export function networkRateKey(
  networkDigest: string,
  keyMaterial?: string
): string {
  return digestRateLimitKey("network", networkDigest, keyMaterial)
}

export function actionRateKey(action: string, keyMaterial?: string): string {
  return digestRateLimitKey("action", action, keyMaterial)
}

export function targetRateKey(
  targetKey: string,
  keyMaterial?: string
): string {
  return digestRateLimitKey("target", targetKey, keyMaterial)
}

export function compositeRateKey(
  namespace: string,
  parts: readonly string[],
  keyMaterial?: string
): string {
  return digestRateLimitKey(namespace, parts.join("\0"), keyMaterial)
}
