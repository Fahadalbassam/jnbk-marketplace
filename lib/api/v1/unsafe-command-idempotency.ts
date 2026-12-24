import "server-only"

import { createHash, createHmac } from "node:crypto"

import type { AppConfig } from "@/lib/config/schema"

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/

export type IdempotencyKeyResult =
  { ok: true; key: string } | { ok: false; reason: "missing" | "invalid" }

export function readIdempotencyKey(headers: Headers): IdempotencyKeyResult {
  const value = headers.get("Idempotency-Key")
  if (value === null) {
    return { ok: false, reason: "missing" }
  }
  if (!IDEMPOTENCY_KEY_PATTERN.test(value)) {
    return { ok: false, reason: "invalid" }
  }
  return { ok: true, key: value }
}

function fingerprintKeyMaterial(config: AppConfig): string {
  const configured =
    config.idempotency?.fingerprintKey ??
    process.env.JNBK_IDEMPOTENCY_HMAC_KEY_V1
  if (configured) {
    return configured
  }
  if (process.env.APP_ENV === "test" || process.env.NODE_ENV === "test") {
    return "jnbk-test-idempotency-hmac-key-v1"
  }
  throw new Error("Missing required idempotency fingerprint key")
}

export function fingerprintIdempotencyKey(
  key: string,
  config: AppConfig
): string {
  return createHmac("sha256", fingerprintKeyMaterial(config))
    .update("jnbk-idempotency-key-v1:", "utf8")
    .update(key, "utf8")
    .digest("hex")
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)])
    )
  }
  return value
}

export function digestCanonicalRequest(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(value)), "utf8")
    .digest("hex")
}
