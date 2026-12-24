import "server-only"

import {
  isValidStepUpChallengeHandle,
  STEP_UP_CHALLENGE_ACTION_FAMILY,
} from "@/lib/security/step-up/challenge"

export const STEP_UP_TECHNICAL_SENTINEL_PREFIX =
  "/__jnbk/step-up/v1/" as const

export const STEP_UP_TECHNICAL_SENTINEL_VERSION = "v1" as const

export const STEP_UP_TECHNICAL_ACTION_SEGMENT =
  "settlement-beneficiary-write" as const

export const STEP_UP_TECHNICAL_TARGET_LOCALES = Object.freeze([
  "en",
  "ar",
] as const)

export type StepUpTechnicalTargetLocale =
  (typeof STEP_UP_TECHNICAL_TARGET_LOCALES)[number]

export type StepUpTechnicalContinuation = Readonly<{
  handle: string
  challengeCreatedAtMs: number
  targetLocale: StepUpTechnicalTargetLocale
}>

export type StepUpTechnicalContinuationParseResult =
  | Readonly<{ ok: true; value: StepUpTechnicalContinuation }>
  | Readonly<{ ok: false; reason: string }>

function isTechnicalTargetLocale(
  value: string
): value is StepUpTechnicalTargetLocale {
  return (STEP_UP_TECHNICAL_TARGET_LOCALES as readonly string[]).includes(value)
}

function isSafeCreatedAtMs(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null
  }
  return parsed
}

export function encodeStepUpTechnicalReturnTo(input: {
  handle: string
  challengeCreatedAtMs: number
  targetLocale: StepUpTechnicalTargetLocale
}): string {
  if (!isValidStepUpChallengeHandle(input.handle)) {
    throw new Error("Step-up technical continuation handle invalid")
  }
  if (
    !Number.isSafeInteger(input.challengeCreatedAtMs) ||
    input.challengeCreatedAtMs < 0
  ) {
    throw new Error("Step-up technical continuation timestamp invalid")
  }
  if (!isTechnicalTargetLocale(input.targetLocale)) {
    throw new Error("Step-up technical continuation target locale invalid")
  }

  return `${STEP_UP_TECHNICAL_SENTINEL_PREFIX}${STEP_UP_TECHNICAL_ACTION_SEGMENT}/${input.handle}/${input.challengeCreatedAtMs}/${input.targetLocale}`
}

export function isStepUpTechnicalSentinel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(STEP_UP_TECHNICAL_SENTINEL_PREFIX)
  )
}

export function parseStepUpTechnicalReturnTo(
  value: unknown
): StepUpTechnicalContinuationParseResult {
  if (typeof value !== "string" || value.length === 0) {
    return { ok: false, reason: "missing" }
  }
  if (!value.startsWith(STEP_UP_TECHNICAL_SENTINEL_PREFIX)) {
    return { ok: false, reason: "prefix" }
  }
  if (
    value.includes("?") ||
    value.includes("#") ||
    value.includes("\\")
  ) {
    return { ok: false, reason: "extra_data" }
  }

  const parts = value.split("/")
  if (parts.length !== 8 || parts[0] !== "") {
    return { ok: false, reason: "segment_count" }
  }

  const [, root, stepUp, version, action, handle, createdAtRaw, targetLocale] =
    parts

  if (root !== "__jnbk" || stepUp !== "step-up") {
    return { ok: false, reason: "prefix" }
  }
  if (version !== STEP_UP_TECHNICAL_SENTINEL_VERSION) {
    return { ok: false, reason: "version" }
  }
  if (action !== STEP_UP_TECHNICAL_ACTION_SEGMENT) {
    return { ok: false, reason: "action" }
  }
  if (!isValidStepUpChallengeHandle(handle)) {
    return { ok: false, reason: "handle" }
  }

  const challengeCreatedAtMs = isSafeCreatedAtMs(createdAtRaw ?? "")
  if (challengeCreatedAtMs === null) {
    return { ok: false, reason: "created_at" }
  }
  if (!targetLocale || !isTechnicalTargetLocale(targetLocale)) {
    return { ok: false, reason: "target_locale" }
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      handle,
      challengeCreatedAtMs,
      targetLocale,
    }),
  })
}

export function stepUpTechnicalLocaleToFinalTarget(
  locale: StepUpTechnicalTargetLocale
): `/en/dashboard/settings/settlement` | `/ar/dashboard/settings/settlement` {
  return locale === "ar"
    ? "/ar/dashboard/settings/settlement"
    : "/en/dashboard/settings/settlement"
}

export const STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS = Object.freeze({
  prompt: "login",
  max_age: 0,
} as const)

export function extractAuthorizationUrlFromSdkResponse(
  response: Response,
  configuredIssuerBaseUrl: string
): string | null {
  if (response.status < 300 || response.status >= 400) {
    return null
  }
  const location =
    response.headers.get("location") ?? response.headers.get("Location")
  if (!location || location.length === 0) {
    return null
  }
  try {
    const parsed = new URL(location)
    const configuredIssuer = new URL(configuredIssuerBaseUrl)
    if (
      parsed.protocol !== "https:" ||
      configuredIssuer.protocol !== "https:" ||
      parsed.origin !== configuredIssuer.origin ||
      parsed.username.length !== 0 ||
      parsed.password.length !== 0 ||
      parsed.pathname !== "/authorize" ||
      parsed.hash.length !== 0
    ) {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

export function preserveSdkSetCookieHeaders(
  source: Headers,
  target: Headers
): void {
  const maybeGetSetCookie = (
    source as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie
  if (typeof maybeGetSetCookie === "function") {
    const cookies = maybeGetSetCookie.call(source)
    if (!Array.isArray(cookies)) {
      throw new TypeError("SDK Set-Cookie headers unavailable")
    }
    for (const cookie of cookies) {
      if (typeof cookie !== "string" || cookie.length === 0) {
        throw new TypeError("SDK Set-Cookie header invalid")
      }
      target.append("Set-Cookie", cookie)
    }
    return
  }

  throw new TypeError("Exact SDK Set-Cookie access unavailable")
}

export function buildStepUpAuthorizationUrlResponse(
  sdkResponse: Response,
  authorizationUrl: string
): Response {
  const headers = new Headers()
  headers.set("Content-Type", "application/json")
  headers.set("Cache-Control", "no-store")
  preserveSdkSetCookieHeaders(sdkResponse.headers, headers)

  return new Response(JSON.stringify({ authorizationUrl }), {
    status: 200,
    headers,
  })
}

export function assertStepUpActionFamilyFixed(): typeof STEP_UP_CHALLENGE_ACTION_FAMILY {
  return STEP_UP_CHALLENGE_ACTION_FAMILY
}
