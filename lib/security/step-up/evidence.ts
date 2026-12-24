import "server-only"

import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"

import {
  STEP_UP_AUTHENTICATION_CONTEXTS,
  STEP_UP_ACTION_FAMILIES,
  STEP_UP_AUTH_METHOD_MAX_COUNT,
  STEP_UP_AUTH_METHOD_MAX_LENGTH,
  STEP_UP_AUTH_METHOD_MIN_COUNT,
  STEP_UP_AUTH_METHOD_PATTERN,
  STEP_UP_CLOCK_SKEW_MS,
  STEP_UP_EVIDENCE_SCHEMA_VERSION,
  STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH,
  STEP_UP_JTI_BYTE_LENGTH,
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
  STEP_UP_USER_ID_MAX_LENGTH,
  STEP_UP_WEB_SESSION_ID_MAX_LENGTH,
  type IssueStepUpEvidenceInput,
  type StepUpEvidenceBindings,
  type StepUpEvidencePayload,
  type StepUpEvidenceVerificationResult,
} from "@/lib/security/step-up/types"

const TOKEN_VERSION = "v1"
const MAX_TOKEN_LENGTH = 4096
const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true })

const PAYLOAD_FIELD_ORDER = [
  "actionFamily",
  "authTime",
  "authenticationContext",
  "authenticationMethods",
  "expiresAt",
  "identityLinkId",
  "issuedAt",
  "jti",
  "schemaVersion",
  "securityVersion",
  "userId",
  "webSessionId",
] as const satisfies readonly (keyof StepUpEvidencePayload)[]

function signingKey(secret: string): Buffer {
  return createHmac("sha256", Buffer.from(secret, "utf8"))
    .update("jnbk-step-up-key-v1\0", "utf8")
    .digest()
}

function signPayloadBytes(secret: string, payloadBytes: Buffer): string {
  return createHmac("sha256", signingKey(secret))
    .update("jnbk-step-up-evidence-v1\0", "utf8")
    .update(payloadBytes)
    .digest("base64url")
}

function toIsoString(valueMs: number): string {
  return new Date(valueMs).toISOString()
}

function decodeStrictUtf8(bytes: Buffer): string | null {
  try {
    return STRICT_UTF8_DECODER.decode(bytes)
  } catch {
    return null
  }
}

export function canonicalizeStepUpEvidencePayload(
  payload: StepUpEvidencePayload
): string {
  const ordered: Record<string, unknown> = {}
  for (const key of PAYLOAD_FIELD_ORDER) {
    ordered[key] = payload[key]
  }
  return JSON.stringify(ordered)
}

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

function isCanonicalJti(jti: string): boolean {
  if (!isCanonicalBase64Url(jti)) {
    return false
  }
  const decoded = Buffer.from(jti, "base64url")
  return decoded.length === STEP_UP_JTI_BYTE_LENGTH
}

function isBoundedIdentifier(
  value: unknown,
  maxLength: number
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength
  )
}

function snapshotAuthenticationMethods(
  methods: unknown
): readonly unknown[] | null {
  if (!Array.isArray(methods)) {
    return null
  }

  let methodCount: number
  try {
    methodCount = methods.length
  } catch {
    return null
  }
  if (
    !Number.isSafeInteger(methodCount) ||
    methodCount < STEP_UP_AUTH_METHOD_MIN_COUNT ||
    methodCount > STEP_UP_AUTH_METHOD_MAX_COUNT
  ) {
    return null
  }

  const snapshot: unknown[] = []
  try {
    for (let index = 0; index < methodCount; index += 1) {
      snapshot.push(methods[index])
    }
  } catch {
    return null
  }
  return Object.freeze(snapshot)
}

function normalizeAuthenticationMethodSnapshot(
  methods: readonly unknown[]
): readonly string[] | null {
  const normalized: string[] = []
  const seen = new Set<string>()
  for (const raw of methods) {
    if (typeof raw !== "string") {
      return null
    }
    const trimmed = raw.trim()
    if (trimmed.length === 0) {
      return null
    }
    if (trimmed.length > STEP_UP_AUTH_METHOD_MAX_LENGTH) {
      return null
    }
    if (!STEP_UP_AUTH_METHOD_PATTERN.test(trimmed)) {
      return null
    }
    if (seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    normalized.push(trimmed)
  }
  if (normalized.length < STEP_UP_AUTH_METHOD_MIN_COUNT) {
    return null
  }
  if (normalized.length > STEP_UP_AUTH_METHOD_MAX_COUNT) {
    return null
  }
  normalized.sort()
  return Object.freeze(normalized)
}

export function normalizeAuthenticationMethods(
  methods: readonly string[]
): readonly string[] | null {
  const snapshot = snapshotAuthenticationMethods(methods)
  return snapshot ? normalizeAuthenticationMethodSnapshot(snapshot) : null
}

function isCanonicalAuthMethods(
  methods: readonly string[],
  normalized: readonly string[]
): boolean {
  if (methods.length !== normalized.length) {
    return false
  }
  for (let i = 0; i < methods.length; i++) {
    if (methods[i] !== normalized[i]) {
      return false
    }
  }
  return true
}

function isActionFamily(value: unknown): value is StepUpEvidencePayload["actionFamily"] {
  return (
    typeof value === "string" &&
    (STEP_UP_ACTION_FAMILIES as readonly string[]).includes(value)
  )
}

function isAuthenticationContext(
  value: unknown
): value is StepUpEvidencePayload["authenticationContext"] {
  return (
    typeof value === "string" &&
    (STEP_UP_AUTHENTICATION_CONTEXTS as readonly string[]).includes(value)
  )
}

function isValidSecurityVersion(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
  )
}

function snapshotFiniteDateMs(value: unknown, errorMessage: string): number {
  let valueMs: number
  try {
    valueMs = Date.prototype.getTime.call(value)
  } catch {
    throw new Error(errorMessage)
  }
  if (!Number.isFinite(valueMs)) {
    throw new Error(errorMessage)
  }
  return valueMs
}

function parseIsoInstant(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) {
    return null
  }
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) {
    return null
  }
  return new Date(parsed).toISOString()
}

function parsePayloadObject(
  value: unknown
):
  | Readonly<{ ok: true; payload: StepUpEvidencePayload }>
  | StepUpEvidenceVerificationResult {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, reason: "malformed" }
  }

  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!(PAYLOAD_FIELD_ORDER as readonly string[]).includes(key)) {
      return { ok: false, reason: "unknown_field" }
    }
  }

  if (record.schemaVersion !== STEP_UP_EVIDENCE_SCHEMA_VERSION) {
    return { ok: false, reason: "unsupported_schema" }
  }

  if (
    typeof record.jti !== "string" ||
    !isCanonicalJti(record.jti) ||
    typeof record.userId !== "string" ||
    !isBoundedIdentifier(record.userId, STEP_UP_USER_ID_MAX_LENGTH) ||
    typeof record.identityLinkId !== "string" ||
    !isBoundedIdentifier(
      record.identityLinkId,
      STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH
    ) ||
    typeof record.webSessionId !== "string" ||
    !isBoundedIdentifier(
      record.webSessionId,
      STEP_UP_WEB_SESSION_ID_MAX_LENGTH
    ) ||
    typeof record.actionFamily !== "string" ||
    record.actionFamily.length === 0 ||
    typeof record.authenticationContext !== "string" ||
    record.authenticationContext.length === 0 ||
    !Array.isArray(record.authenticationMethods) ||
    record.authenticationMethods.some((method) => typeof method !== "string") ||
    typeof record.securityVersion !== "number" ||
    !isValidSecurityVersion(record.securityVersion)
  ) {
    return { ok: false, reason: "malformed" }
  }

  const normalizedMethods = normalizeAuthenticationMethods(
    record.authenticationMethods
  )
  if (!normalizedMethods) {
    return { ok: false, reason: "malformed" }
  }
  if (
    !isCanonicalAuthMethods(record.authenticationMethods, normalizedMethods)
  ) {
    return { ok: false, reason: "malformed" }
  }

  if (!isActionFamily(record.actionFamily)) {
    return { ok: false, reason: "unsupported_action_family" }
  }

  if (!isAuthenticationContext(record.authenticationContext)) {
    return { ok: false, reason: "unsupported_authentication_context" }
  }

  const authTime = parseIsoInstant(record.authTime)
  const issuedAt = parseIsoInstant(record.issuedAt)
  const expiresAt = parseIsoInstant(record.expiresAt)
  if (!authTime || !issuedAt || !expiresAt) {
    return { ok: false, reason: "malformed" }
  }

  return Object.freeze({
    ok: true,
    payload: Object.freeze({
      schemaVersion: STEP_UP_EVIDENCE_SCHEMA_VERSION,
      jti: record.jti,
      userId: record.userId,
      identityLinkId: record.identityLinkId,
      webSessionId: record.webSessionId,
      actionFamily: record.actionFamily,
      authenticationContext: record.authenticationContext,
      authenticationMethods: normalizedMethods,
      authTime,
      securityVersion: record.securityVersion,
      issuedAt,
      expiresAt,
    }),
  })
}

function parseToken(
  token: string
): { payloadJsonEncoded: string; mac: string } | null {
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return null
  }
  const parts = token.split(".")
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) {
    return null
  }
  const [, payloadJsonEncoded, mac] = parts
  if (!payloadJsonEncoded || !mac) {
    return null
  }
  if (!isCanonicalBase64Url(payloadJsonEncoded) || !isCanonicalBase64Url(mac)) {
    return null
  }
  return { payloadJsonEncoded, mac }
}

function verifySignatureBytes(
  secret: string,
  payloadBytes: Buffer,
  mac: string
): boolean {
  const expected = signPayloadBytes(secret, payloadBytes)
  const left = Buffer.from(mac, "utf8")
  const right = Buffer.from(expected, "utf8")
  return left.length === right.length && timingSafeEqual(left, right)
}

function verifyTemporalConstraints(
  payload: StepUpEvidencePayload,
  now: Date
): StepUpEvidenceVerificationResult {
  let nowMs: number
  try {
    nowMs = Date.prototype.getTime.call(now)
  } catch {
    return { ok: false, reason: "malformed" }
  }
  if (!Number.isFinite(nowMs)) {
    return { ok: false, reason: "malformed" }
  }
  const authTimeMs = Date.parse(payload.authTime)
  const issuedAtMs = Date.parse(payload.issuedAt)
  const expiresAtMs = Date.parse(payload.expiresAt)
  const expectedExpiresAtMs = issuedAtMs + STEP_UP_MAX_HIGH_RISK_AGE_MS

  if (authTimeMs > nowMs + STEP_UP_CLOCK_SKEW_MS) {
    return { ok: false, reason: "future_auth_time" }
  }
  if (issuedAtMs > nowMs + STEP_UP_CLOCK_SKEW_MS) {
    return { ok: false, reason: "future_issued_at" }
  }
  if (expiresAtMs !== expectedExpiresAtMs) {
    return { ok: false, reason: "invalid_lifetime" }
  }
  if (expiresAtMs <= nowMs) {
    return { ok: false, reason: "expired" }
  }
  if (nowMs - authTimeMs > STEP_UP_MAX_HIGH_RISK_AGE_MS) {
    return { ok: false, reason: "stale_auth_time" }
  }
  if (nowMs - issuedAtMs > STEP_UP_MAX_HIGH_RISK_AGE_MS) {
    return { ok: false, reason: "evidence_too_old" }
  }

  return { ok: true, payload }
}

function verifyBindings(
  payload: StepUpEvidencePayload,
  bindings: StepUpEvidenceBindings
): StepUpEvidenceVerificationResult {
  if (payload.userId !== bindings.userId) {
    return { ok: false, reason: "wrong_user" }
  }
  if (payload.identityLinkId !== bindings.identityLinkId) {
    return { ok: false, reason: "wrong_identity_link" }
  }
  if (payload.webSessionId !== bindings.webSessionId) {
    return { ok: false, reason: "wrong_web_session" }
  }
  if (!isValidSecurityVersion(bindings.securityVersion)) {
    return { ok: false, reason: "wrong_security_version" }
  }
  if (payload.securityVersion !== bindings.securityVersion) {
    return { ok: false, reason: "wrong_security_version" }
  }
  if (payload.actionFamily !== bindings.actionFamily) {
    return { ok: false, reason: "wrong_action_family" }
  }
  return { ok: true, payload }
}

type IssueStepUpEvidenceSnapshot = Readonly<{
  userId: unknown
  identityLinkId: unknown
  webSessionId: unknown
  actionFamily: unknown
  securityVersion: unknown
  authenticationContext: unknown
  authenticationMethods: readonly unknown[]
  authTimeMs: number
  nowMs: number
}>

type ValidatedIssueStepUpEvidenceSnapshot = Readonly<{
  userId: string
  identityLinkId: string
  webSessionId: string
  actionFamily: StepUpEvidencePayload["actionFamily"]
  securityVersion: number
  authenticationContext: StepUpEvidencePayload["authenticationContext"]
  authenticationMethods: readonly string[]
  authTimeMs: number
  nowMs: number
}>

function snapshotIssueInput(
  input: IssueStepUpEvidenceInput
): IssueStepUpEvidenceSnapshot {
  const rawBindings = input.bindings
  const rawAuthenticationContext = input.authenticationContext
  const rawAuthenticationMethods = input.authenticationMethods
  const rawAuthTime = input.authTime
  const rawNow = input.now

  const authenticationMethods = snapshotAuthenticationMethods(
    rawAuthenticationMethods
  )
  if (!authenticationMethods) {
    throw new Error("Step-up authentication methods invalid")
  }

  return Object.freeze({
    userId: rawBindings.userId as unknown,
    identityLinkId: rawBindings.identityLinkId as unknown,
    webSessionId: rawBindings.webSessionId as unknown,
    actionFamily: rawBindings.actionFamily as unknown,
    securityVersion: rawBindings.securityVersion as unknown,
    authenticationContext: rawAuthenticationContext as unknown,
    authenticationMethods,
    authTimeMs: snapshotFiniteDateMs(
      rawAuthTime,
      "Step-up evidence auth time invalid"
    ),
    nowMs: snapshotFiniteDateMs(rawNow, "Step-up evidence now invalid"),
  })
}

function validateIssueTemporal(snapshot: IssueStepUpEvidenceSnapshot): void {
  if (snapshot.authTimeMs > snapshot.nowMs + STEP_UP_CLOCK_SKEW_MS) {
    throw new Error("Step-up evidence auth time future")
  }
  if (snapshot.nowMs - snapshot.authTimeMs > STEP_UP_MAX_HIGH_RISK_AGE_MS) {
    throw new Error("Step-up evidence auth time stale")
  }
}

function validateIssueSnapshot(
  snapshot: IssueStepUpEvidenceSnapshot
): ValidatedIssueStepUpEvidenceSnapshot {
  validateIssueTemporal(snapshot)
  const userId = snapshot.userId
  const identityLinkId = snapshot.identityLinkId
  const webSessionId = snapshot.webSessionId
  if (
    !isBoundedIdentifier(userId, STEP_UP_USER_ID_MAX_LENGTH) ||
    !isBoundedIdentifier(
      identityLinkId,
      STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH
    ) ||
    !isBoundedIdentifier(webSessionId, STEP_UP_WEB_SESSION_ID_MAX_LENGTH)
  ) {
    throw new Error("Step-up evidence bindings invalid")
  }
  if (!isActionFamily(snapshot.actionFamily)) {
    throw new Error("Step-up action family invalid")
  }
  if (!isValidSecurityVersion(snapshot.securityVersion)) {
    throw new Error("Step-up security version invalid")
  }
  if (!isAuthenticationContext(snapshot.authenticationContext)) {
    throw new Error("Step-up authentication context invalid")
  }
  const normalizedMethods = normalizeAuthenticationMethodSnapshot(
    snapshot.authenticationMethods
  )
  if (!normalizedMethods) {
    throw new Error("Step-up authentication methods invalid")
  }
  return Object.freeze({
    userId,
    identityLinkId,
    webSessionId,
    actionFamily: snapshot.actionFamily,
    securityVersion: snapshot.securityVersion,
    authenticationContext: snapshot.authenticationContext,
    authenticationMethods: normalizedMethods,
    authTimeMs: snapshot.authTimeMs,
    nowMs: snapshot.nowMs,
  })
}

export function generateStepUpJti(): string {
  return randomBytes(STEP_UP_JTI_BYTE_LENGTH).toString("base64url")
}

export function issueStepUpEvidenceToken(
  secret: string,
  input: IssueStepUpEvidenceInput
): Readonly<{ token: string; payload: StepUpEvidencePayload; jti: string }> {
  const snapshot = validateIssueSnapshot(snapshotIssueInput(input))

  const jti = generateStepUpJti()
  const payload = Object.freeze({
    schemaVersion: STEP_UP_EVIDENCE_SCHEMA_VERSION,
    jti,
    userId: snapshot.userId,
    identityLinkId: snapshot.identityLinkId,
    webSessionId: snapshot.webSessionId,
    actionFamily: snapshot.actionFamily,
    authenticationContext: snapshot.authenticationContext,
    authenticationMethods: snapshot.authenticationMethods,
    authTime: toIsoString(snapshot.authTimeMs),
    securityVersion: snapshot.securityVersion,
    issuedAt: toIsoString(snapshot.nowMs),
    expiresAt: toIsoString(
      snapshot.nowMs + STEP_UP_MAX_HIGH_RISK_AGE_MS
    ),
  })
  const payloadJson = canonicalizeStepUpEvidencePayload(payload)
  const payloadBytes = Buffer.from(payloadJson, "utf8")
  const mac = signPayloadBytes(secret, payloadBytes)
  const payloadJsonEncoded = payloadBytes.toString("base64url")
  const token = `${TOKEN_VERSION}.${payloadJsonEncoded}.${mac}`
  if (token.length > MAX_TOKEN_LENGTH) {
    throw new Error("Step-up evidence token exceeds maximum length")
  }
  return Object.freeze({ token, payload, jti })
}

export function verifyStepUpEvidenceToken(
  secret: string,
  token: string,
  bindings: StepUpEvidenceBindings,
  now: Date = new Date()
): StepUpEvidenceVerificationResult {
  const parsed = parseToken(token)
  if (!parsed) {
    return { ok: false, reason: "malformed" }
  }

  const payloadBytes = Buffer.from(parsed.payloadJsonEncoded, "base64url")

  if (!verifySignatureBytes(secret, payloadBytes, parsed.mac)) {
    return { ok: false, reason: "invalid_signature" }
  }

  const payloadJson = decodeStrictUtf8(payloadBytes)
  if (!payloadJson) {
    return { ok: false, reason: "malformed" }
  }

  let decoded: unknown
  try {
    decoded = JSON.parse(payloadJson)
  } catch {
    return { ok: false, reason: "malformed" }
  }

  const payloadResult = parsePayloadObject(decoded)
  if (!payloadResult.ok) {
    return payloadResult
  }

  const canonicalBytes = Buffer.from(
    canonicalizeStepUpEvidencePayload(payloadResult.payload),
    "utf8"
  )
  if (!payloadBytes.equals(canonicalBytes)) {
    return { ok: false, reason: "malformed" }
  }

  const bindingResult = verifyBindings(payloadResult.payload, bindings)
  if (!bindingResult.ok) {
    return bindingResult
  }

  return verifyTemporalConstraints(payloadResult.payload, now)
}
