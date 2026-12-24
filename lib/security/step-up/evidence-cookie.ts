import "server-only"

import { STEP_UP_MAX_HIGH_RISK_AGE_MS } from "@/lib/security/step-up/types"

export const STEP_UP_EVIDENCE_COOKIE_NAME =
  "__Secure-jnbk.step-up.settlement-beneficiary-write.v1" as const

export const STEP_UP_EVIDENCE_COOKIE_PATH =
  "/api/v1/account/settlement-beneficiary" as const

const TOKEN_VERSION = "v1"
const MAX_TOKEN_LENGTH = 4096
const MAX_COOKIE_MAX_AGE_SECONDS = 300

export type StepUpEvidenceCookieReader = Readonly<{
  getAll(name: string): ReadonlyArray<{ name: string; value: string }>
}>

export type StepUpEvidenceCookieWriter = Readonly<{
  set(
    name: string,
    value: string,
    options: Readonly<{
      path: string
      httpOnly: boolean
      secure: boolean
      sameSite: "strict"
      expires: Date
      maxAge: number
    }>
  ): void
}>

export type StepUpEvidenceCookieReadResult =
  | Readonly<{ ok: true; token: string }>
  | Readonly<{
      ok: false
      reason: "missing" | "duplicate" | "malformed" | "unavailable"
    }>

export type StepUpEvidenceCookieSetResult =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false
      reason: "malformed" | "invalid_expiry" | "unavailable"
    }>

export type StepUpEvidenceCookieClearResult =
  Readonly<{ ok: true }> | Readonly<{ ok: false; reason: "unavailable" }>

function isCanonicalBase64Url(encoded: string): boolean {
  if (encoded.length === 0) {
    return false
  }
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return false
  }
  try {
    const decoded = Buffer.from(encoded, "base64url")
    if (decoded.length === 0) {
      return false
    }
    return decoded.toString("base64url") === encoded
  } catch {
    return false
  }
}

function isValidEvidenceTokenShape(token: unknown): token is string {
  if (typeof token !== "string") {
    return false
  }
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return false
  }
  const parts = token.split(".")
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) {
    return false
  }
  const [, payloadJsonEncoded, mac] = parts
  if (!payloadJsonEncoded || !mac) {
    return false
  }
  return isCanonicalBase64Url(payloadJsonEncoded) && isCanonicalBase64Url(mac)
}

const nativeDateGetTime = Object.getOwnPropertyDescriptor(
  Date.prototype,
  "getTime"
)!.value as (this: Date) => number

function snapshotFiniteDateMs(value: unknown): number | null {
  if (!(value instanceof Date)) {
    return null
  }
  let valueMs: number
  try {
    valueMs = nativeDateGetTime.call(value)
  } catch {
    return null
  }
  if (!Number.isFinite(valueMs)) {
    return null
  }
  return valueMs
}

function validateSignedExpiry(
  signedExpiresAt: unknown,
  evaluatedAt: unknown
): Readonly<{
  ok: true
  signedExpiresAtMs: number
  evaluatedAtMs: number
}> | null {
  const signedExpiresAtMs = snapshotFiniteDateMs(signedExpiresAt)
  const evaluatedAtMs = snapshotFiniteDateMs(evaluatedAt)
  if (signedExpiresAtMs === null || evaluatedAtMs === null) {
    return null
  }
  if (signedExpiresAtMs <= evaluatedAtMs) {
    return null
  }
  if (signedExpiresAtMs - evaluatedAtMs > STEP_UP_MAX_HIGH_RISK_AGE_MS) {
    return null
  }
  const maxAgeSeconds = Math.floor((signedExpiresAtMs - evaluatedAtMs) / 1000)
  if (maxAgeSeconds < 1 || maxAgeSeconds > MAX_COOKIE_MAX_AGE_SECONDS) {
    return null
  }
  return Object.freeze({ ok: true, signedExpiresAtMs, evaluatedAtMs })
}

export function readStepUpEvidenceCookie(
  reader: StepUpEvidenceCookieReader
): StepUpEvidenceCookieReadResult {
  let matches: ReadonlyArray<{ name: string; value: string }>
  try {
    matches = reader.getAll(STEP_UP_EVIDENCE_COOKIE_NAME)
  } catch {
    return { ok: false, reason: "unavailable" }
  }
  if (matches.length === 0) {
    return { ok: false, reason: "missing" }
  }
  if (matches.length !== 1) {
    return { ok: false, reason: "duplicate" }
  }
  const token = matches[0]?.value
  if (!isValidEvidenceTokenShape(token)) {
    return { ok: false, reason: "malformed" }
  }
  return Object.freeze({ ok: true, token })
}

export function setStepUpEvidenceCookie(
  writer: StepUpEvidenceCookieWriter,
  token: string,
  signedExpiresAt: Date,
  evaluatedAt: Date
): StepUpEvidenceCookieSetResult {
  if (!isValidEvidenceTokenShape(token)) {
    return { ok: false, reason: "malformed" }
  }

  const expiry = validateSignedExpiry(signedExpiresAt, evaluatedAt)
  if (!expiry) {
    return { ok: false, reason: "invalid_expiry" }
  }

  const maxAgeSeconds = Math.floor(
    (expiry.signedExpiresAtMs - expiry.evaluatedAtMs) / 1000
  )

  try {
    writer.set(STEP_UP_EVIDENCE_COOKIE_NAME, token, {
      path: STEP_UP_EVIDENCE_COOKIE_PATH,
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      expires: new Date(expiry.signedExpiresAtMs),
      maxAge: maxAgeSeconds,
    })
    return { ok: true }
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

export function clearStepUpEvidenceCookie(
  writer: StepUpEvidenceCookieWriter
): StepUpEvidenceCookieClearResult {
  try {
    writer.set(STEP_UP_EVIDENCE_COOKIE_NAME, "", {
      path: STEP_UP_EVIDENCE_COOKIE_PATH,
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      expires: new Date(0),
      maxAge: 0,
    })
    return { ok: true }
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

export function describeStepUpEvidenceCookieAttributes(
  signedExpiresAt: Date,
  evaluatedAt: Date
): Readonly<{
  path: typeof STEP_UP_EVIDENCE_COOKIE_PATH
  httpOnly: true
  secure: true
  sameSite: "strict"
  expires: Date
  maxAge: number
}> | null {
  const expiry = validateSignedExpiry(signedExpiresAt, evaluatedAt)
  if (!expiry) {
    return null
  }
  return Object.freeze({
    path: STEP_UP_EVIDENCE_COOKIE_PATH,
    httpOnly: true,
    secure: true,
    sameSite: "strict" as const,
    expires: new Date(expiry.signedExpiresAtMs),
    maxAge: Math.floor(
      (expiry.signedExpiresAtMs - expiry.evaluatedAtMs) / 1000
    ),
  })
}
