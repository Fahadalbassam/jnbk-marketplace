import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"

export const ACCOUNT_PHONE_VERIFICATION_STATUS_PATH =
  "/api/v1/account/phone-verification" as const
export const ACCOUNT_PHONE_VERIFICATION_SEND_PATH =
  "/api/v1/account/phone-verification/send" as const
export const ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH =
  "/api/v1/account/phone-verification/verify" as const

/**
 * Authentica SMS OTP is a 6-digit code (P1 runbook). The verify route still
 * accepts 1–64 printable ASCII; this length is presentation/input only.
 */
export const ACCOUNT_PHONE_SMS_OTP_LENGTH = 6 as const

export const ACCOUNT_PHONE_MASK_PATTERN = /^\+9665\*{4}[0-9]{4}$/u
const FULL_SAUDI_MOBILE_PATTERN = /^\+9665[0-9]{8}$/u
const CONVENIENCE_SAUDI_INPUT =
  /^(?:\+9665[0-9]{8}|9665[0-9]{8}|05[0-9]{8}|5[0-9]{8})$/u
const CHALLENGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u
const OTP_PATTERN = /^\d{6}$/u
const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u

export const PHONE_VERIFICATION_DIALOG_REASONS = [
  "account_security",
  "service_publication",
  "listing_publication",
  "checkout",
] as const

export type PhoneVerificationDialogReason =
  (typeof PHONE_VERIFICATION_DIALOG_REASONS)[number]

export type PhoneVerificationUserError =
  | "invalid_code"
  | "expired"
  | "rate_limited"
  | "provider_unavailable"
  | "validation"
  | "status_unavailable"

export type AccountPhoneVerificationStatus =
  | Readonly<{
      status: "UNVERIFIED"
      canSend: true
    }>
  | Readonly<{
      status: "PENDING"
      canSend: false
      pendingMaskedPhone?: string
      retryAfterSeconds: number
      challengeExpiresAt: string
    }>
  | Readonly<{
      status: "VERIFIED"
      canSend: false
      maskedPhone?: string
      verifiedAt?: string
      pendingMaskedPhone?: string
      retryAfterSeconds?: number
      challengeExpiresAt?: string
      requiresStepUp?: true
    }>

export type PhoneVerificationSendSuccess =
  | Readonly<{
      status: "PENDING"
      challengeId: string
      pendingMaskedPhone?: string
      canSend: false
      retryAfterSeconds: number
      challengeExpiresAt: string
    }>
  | Readonly<{
      status: "VERIFIED"
      maskedPhone?: string
      verifiedAt?: string
      canSend: false
    }>

export type PhoneVerificationVerifySuccess = Readonly<{
  status: "VERIFIED"
  maskedPhone?: string
  verifiedAt?: string
  canSend: false
}>

type ApiEnvelope<T> =
  | Readonly<{ data: T }>
  | Readonly<{ error: Readonly<{ code?: unknown; message?: unknown }> }>

export type PhoneVerificationCommandFailure = Readonly<{
  ok: false
  error: PhoneVerificationUserError
  retryAfterSeconds?: number
}>

export type PhoneStatusResult =
  | Readonly<{ ok: true; status: AccountPhoneVerificationStatus }>
  | PhoneVerificationCommandFailure

export type PhoneSendResult =
  | Readonly<{ ok: true; value: PhoneVerificationSendSuccess }>
  | PhoneVerificationCommandFailure

export type PhoneVerifyResult =
  | Readonly<{ ok: true; value: PhoneVerificationVerifySuccess }>
  | PhoneVerificationCommandFailure

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function isSafeMaskedSaudiPhone(value: unknown): value is string {
  return typeof value === "string" && ACCOUNT_PHONE_MASK_PATTERN.test(value)
}

export function looksLikeFullPersistedSaudiPhone(value: unknown): boolean {
  return typeof value === "string" && FULL_SAUDI_MOBILE_PATTERN.test(value)
}

function optionalMask(value: unknown): string | undefined {
  if (looksLikeFullPersistedSaudiPhone(value)) return undefined
  return isSafeMaskedSaudiPhone(value) ? value : undefined
}

function optionalIso(value: unknown): string | undefined {
  if (typeof value !== "string" || !ISO_TIMESTAMP_PATTERN.test(value)) {
    return undefined
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? value : undefined
}

function optionalRetryAfter(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 3_600
    ? value
    : undefined
}

function requiredRetryAfter(value: unknown): number | undefined {
  return optionalRetryAfter(value)
}

function stripConvenienceFormatting(input: string): string {
  return input.trim().replace(/[\s-]/g, "")
}

export function isConvenientSaudiMobileInput(input: string): boolean {
  return CONVENIENCE_SAUDI_INPUT.test(stripConvenienceFormatting(input))
}

export function isConvenientPhoneOtp(input: string): boolean {
  return OTP_PATTERN.test(input)
}

export function generatePhoneSendIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "")
}

export function mapPhoneVerificationErrorCode(
  code: unknown
): PhoneVerificationUserError {
  switch (code) {
    case API_ERROR_CODES.PHONE_REQUIRED:
    case API_ERROR_CODES.PHONE_INVALID:
    case API_ERROR_CODES.VALIDATION_FAILED:
      return "validation"
    case API_ERROR_CODES.PHONE_VERIFICATION_INVALID_CODE:
      return "invalid_code"
    case API_ERROR_CODES.PHONE_VERIFICATION_EXPIRED:
    case API_ERROR_CODES.PHONE_VERIFICATION_CHALLENGE_NOT_FOUND:
    case API_ERROR_CODES.PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED:
      return "expired"
    case API_ERROR_CODES.PHONE_VERIFICATION_RATE_LIMITED:
    case API_ERROR_CODES.RATE_LIMITED:
      return "rate_limited"
    default:
      return "provider_unavailable"
  }
}

export function parseRetryAfterSeconds(
  response: Response
): number | undefined {
  const raw = response.headers.get("Retry-After")
  if (!raw || !/^[0-9]+$/u.test(raw)) return undefined
  return optionalRetryAfter(Number(raw))
}

async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function envelopeErrorCode(payload: unknown): unknown {
  if (!isRecord(payload) || !isRecord(payload.error)) return undefined
  return payload.error.code
}

export function parseAccountPhoneVerificationStatus(
  value: unknown
): AccountPhoneVerificationStatus | null {
  if (!isRecord(value) || typeof value.status !== "string") return null

  if (value.status === "UNVERIFIED") {
    if (value.canSend !== true) return null
    return Object.freeze({ status: "UNVERIFIED", canSend: true as const })
  }

  if (value.status === "PENDING") {
    if (value.canSend !== false) return null
    const retryAfterSeconds = requiredRetryAfter(value.retryAfterSeconds)
    const challengeExpiresAt = optionalIso(value.challengeExpiresAt)
    if (retryAfterSeconds === undefined || !challengeExpiresAt) return null
    const pendingMaskedPhone = optionalMask(value.pendingMaskedPhone)
    return Object.freeze({
      status: "PENDING" as const,
      canSend: false as const,
      retryAfterSeconds,
      challengeExpiresAt,
      ...(pendingMaskedPhone ? { pendingMaskedPhone } : {}),
    })
  }

  if (value.status === "VERIFIED") {
    if (value.canSend !== false) return null
    const maskedPhone = optionalMask(value.maskedPhone)
    const verifiedAt = optionalIso(value.verifiedAt)
    const pendingMaskedPhone = optionalMask(value.pendingMaskedPhone)
    const retryAfterSeconds = optionalRetryAfter(value.retryAfterSeconds)
    const challengeExpiresAt = optionalIso(value.challengeExpiresAt)
    return Object.freeze({
      status: "VERIFIED" as const,
      canSend: false as const,
      ...(maskedPhone ? { maskedPhone } : {}),
      ...(verifiedAt ? { verifiedAt } : {}),
      ...(pendingMaskedPhone ? { pendingMaskedPhone } : {}),
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      ...(challengeExpiresAt ? { challengeExpiresAt } : {}),
      ...(value.requiresStepUp === true ? { requiresStepUp: true as const } : {}),
    })
  }

  return null
}

export function parsePhoneVerificationSendSuccess(
  value: unknown
): PhoneVerificationSendSuccess | null {
  if (!isRecord(value) || typeof value.status !== "string") return null

  if (value.status === "VERIFIED") {
    if (value.canSend !== false) return null
    const maskedPhone = optionalMask(value.maskedPhone)
    const verifiedAt = optionalIso(value.verifiedAt)
    return Object.freeze({
      status: "VERIFIED" as const,
      canSend: false as const,
      ...(maskedPhone ? { maskedPhone } : {}),
      ...(verifiedAt ? { verifiedAt } : {}),
    })
  }

  if (value.status === "PENDING") {
    if (
      value.canSend !== false ||
      typeof value.challengeId !== "string" ||
      !CHALLENGE_ID_PATTERN.test(value.challengeId)
    ) {
      return null
    }
    const retryAfterSeconds = requiredRetryAfter(value.retryAfterSeconds)
    const challengeExpiresAt = optionalIso(value.challengeExpiresAt)
    if (retryAfterSeconds === undefined || !challengeExpiresAt) return null
    const pendingMaskedPhone = optionalMask(value.pendingMaskedPhone)
    return Object.freeze({
      status: "PENDING" as const,
      challengeId: value.challengeId,
      canSend: false as const,
      retryAfterSeconds,
      challengeExpiresAt,
      ...(pendingMaskedPhone ? { pendingMaskedPhone } : {}),
    })
  }

  return null
}

export function parsePhoneVerificationVerifySuccess(
  value: unknown
): PhoneVerificationVerifySuccess | null {
  if (
    !isRecord(value) ||
    value.status !== "VERIFIED" ||
    value.canSend !== false
  ) {
    return null
  }
  const maskedPhone = optionalMask(value.maskedPhone)
  const verifiedAt = optionalIso(value.verifiedAt)
  return Object.freeze({
    status: "VERIFIED" as const,
    canSend: false as const,
    ...(maskedPhone ? { maskedPhone } : {}),
    ...(verifiedAt ? { verifiedAt } : {}),
  })
}

function failureFromPayload(
  payload: unknown,
  response: Response,
  fallback: PhoneVerificationUserError
): PhoneVerificationCommandFailure {
  const error = mapPhoneVerificationErrorCode(
    envelopeErrorCode(payload) ?? fallback
  )
  const retryAfterSeconds = parseRetryAfterSeconds(response)
  return Object.freeze({
    ok: false as const,
    error,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  })
}

export async function fetchAccountPhoneVerificationStatus(): Promise<PhoneStatusResult> {
  try {
    const response = await fetch(ACCOUNT_PHONE_VERIFICATION_STATUS_PATH, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
    const payload = await parseJson(response)
    if (!response.ok || !isRecord(payload) || !("data" in payload)) {
      return failureFromPayload(payload, response, "status_unavailable")
    }
    const status = parseAccountPhoneVerificationStatus(
      (payload as ApiEnvelope<unknown> & { data: unknown }).data
    )
    if (!status) {
      return Object.freeze({ ok: false, error: "status_unavailable" as const })
    }
    return Object.freeze({ ok: true, status })
  } catch {
    return Object.freeze({ ok: false, error: "status_unavailable" as const })
  }
}

export async function sendAccountPhoneVerification(
  phone: string
): Promise<PhoneSendResult> {
  if (!isConvenientSaudiMobileInput(phone)) {
    return Object.freeze({ ok: false, error: "validation" as const })
  }
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const response = await fetch(ACCOUNT_PHONE_VERIFICATION_SEND_PATH, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": generatePhoneSendIdempotencyKey(),
        ...csrfHeader,
      },
      body: JSON.stringify({ phone: stripConvenienceFormatting(phone) }),
    })
    const payload = await parseJson(response)
    if (!response.ok || !isRecord(payload) || !("data" in payload)) {
      return failureFromPayload(payload, response, "provider_unavailable")
    }
    const value = parsePhoneVerificationSendSuccess(
      (payload as ApiEnvelope<unknown> & { data: unknown }).data
    )
    if (!value) {
      return Object.freeze({
        ok: false,
        error: "provider_unavailable" as const,
      })
    }
    return Object.freeze({ ok: true, value })
  } catch {
    return Object.freeze({ ok: false, error: "provider_unavailable" as const })
  }
}

export async function verifyAccountPhoneVerification(
  challengeId: string,
  code: string
): Promise<PhoneVerifyResult> {
  if (!CHALLENGE_ID_PATTERN.test(challengeId) || !isConvenientPhoneOtp(code)) {
    return Object.freeze({ ok: false, error: "invalid_code" as const })
  }
  try {
    const csrfHeader = await getBrowserMutationCsrfHeader()
    const response = await fetch(ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...csrfHeader,
      },
      body: JSON.stringify({ challengeId, code }),
    })
    const payload = await parseJson(response)
    if (!response.ok || !isRecord(payload) || !("data" in payload)) {
      return failureFromPayload(payload, response, "provider_unavailable")
    }
    const value = parsePhoneVerificationVerifySuccess(
      (payload as ApiEnvelope<unknown> & { data: unknown }).data
    )
    if (!value) {
      return Object.freeze({
        ok: false,
        error: "provider_unavailable" as const,
      })
    }
    return Object.freeze({ ok: true, value })
  } catch {
    return Object.freeze({ ok: false, error: "provider_unavailable" as const })
  }
}
