import "server-only"

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

import type {
  CsrfSessionBinding,
  CsrfTokenIssueResult,
  CsrfValidationFailureReason,
  CsrfValidationResult,
} from "@/lib/security/csrf/types"
import { CSRF_HEADER_NAME } from "@/lib/security/csrf/types"

const TOKEN_VERSION = "v1"
const DEFAULT_TTL_SECONDS = 3600

function csrfKeyMaterial(secret: string): Buffer {
  return Buffer.from(secret, "utf8")
}

export function deriveCsrfSessionBinding(
  secret: string,
  sessionIdentifier: string
): CsrfSessionBinding {
  const digest = createHmac("sha256", csrfKeyMaterial(secret))
    .update("jnbk-csrf-session-v1\0", "utf8")
    .update(sessionIdentifier, "utf8")
    .digest("hex")
  return Object.freeze({ bindingDigest: digest })
}

function signPayload(
  secret: string,
  nonce: string,
  expiresAtSeconds: number,
  bindingDigest: string
): string {
  return createHmac("sha256", csrfKeyMaterial(secret))
    .update("jnbk-csrf-token-v1\0", "utf8")
    .update(nonce, "utf8")
    .update("\0", "utf8")
    .update(String(expiresAtSeconds), "utf8")
    .update("\0", "utf8")
    .update(bindingDigest, "utf8")
    .digest("base64url")
}

export function issueCsrfToken(
  secret: string,
  binding: CsrfSessionBinding,
  now: Date = new Date(),
  ttlSeconds = DEFAULT_TTL_SECONDS
): CsrfTokenIssueResult {
  const nonce = randomBytes(16).toString("base64url")
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000)
  const expiresAtSeconds = Math.floor(expiresAt.getTime() / 1000)
  const mac = signPayload(secret, nonce, expiresAtSeconds, binding.bindingDigest)
  const token = `${TOKEN_VERSION}.${nonce}.${expiresAtSeconds}.${mac}`
  return Object.freeze({ token, expiresAt })
}

function parseToken(token: string): {
  nonce: string
  expiresAtSeconds: number
  mac: string
} | null {
  const parts = token.split(".")
  if (parts.length !== 4 || parts[0] !== TOKEN_VERSION) {
    return null
  }
  const [, nonce, expiryRaw, mac] = parts
  if (!nonce || !expiryRaw || !mac) {
    return null
  }
  if (!/^\d+$/.test(expiryRaw)) {
    return null
  }
  const expiresAtSeconds = Number.parseInt(expiryRaw, 10)
  if (!Number.isFinite(expiresAtSeconds)) {
    return null
  }
  return { nonce, expiresAtSeconds, mac }
}

export function validateCsrfToken(
  secret: string,
  token: string | null,
  binding: CsrfSessionBinding,
  now: Date = new Date()
): CsrfValidationResult {
  if (!token || token.trim().length === 0) {
    return { ok: false, reason: "missing" }
  }

  const parsed = parseToken(token.trim())
  if (!parsed) {
    return { ok: false, reason: "malformed" }
  }

  const nowSeconds = Math.floor(now.getTime() / 1000)
  if (parsed.expiresAtSeconds < nowSeconds) {
    return { ok: false, reason: "expired" }
  }

  const expectedMac = signPayload(
    secret,
    parsed.nonce,
    parsed.expiresAtSeconds,
    binding.bindingDigest
  )

  const left = Buffer.from(parsed.mac, "utf8")
  const right = Buffer.from(expectedMac, "utf8")
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { ok: false, reason: "invalid_mac" }
  }

  return { ok: true }
}

export function readCsrfHeader(headers: Headers): string | null {
  return headers.get(CSRF_HEADER_NAME)
}

export function csrfFailureReasonToEvent(reason: CsrfValidationFailureReason): string {
  return reason
}

export { CSRF_HEADER_NAME }
