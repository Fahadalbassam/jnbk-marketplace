import "server-only"

import {
  ACCOUNT_PRIMARY_PHONE_PURPOSE,
  normalizeSaudiAccountPhone,
} from "@/lib/account/phone-verification/phone"
import { AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS } from "@/lib/account/phone-verification/policy"
import type {
  AuthenticaProviderDevelopmentDiagnostic,
  AuthenticaResponseParseCategory,
  PhoneOtpProvider,
  PhoneOtpSendResult,
  PhoneOtpVerifyResult,
} from "@/lib/account/phone-verification/provider"
import {
  parseStrictJsonObjectFromText,
  validateJsonContentType,
  type StrictJsonLimits,
  type StrictJsonParseResult,
} from "@/lib/api/v1/strict-json-object"
import {
  AUTHENTICA_PRODUCTION_BASE_URL,
  type AuthenticaConfig,
} from "@/lib/config/authentica-schema"

export const AUTHENTICA_SEND_OTP_PATH = "/api/v2/send-otp" as const
export const AUTHENTICA_VERIFY_OTP_PATH = "/api/v2/verify-otp" as const
export const AUTHENTICA_RESPONSE_MAX_BYTES = 4 * 1024

const RESPONSE_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: AUTHENTICA_RESPONSE_MAX_BYTES,
  maxDepth: 5,
  maxNodes: 128,
  maxKeysPerObject: 32,
  maxArrayLength: 32,
  maxStringLength: 3 * 1024,
  maxNumericTokenLength: 64,
})

const UNAVAILABLE = Object.freeze({
  outcome: "provider_unavailable" as const,
})
const PROTOCOL_ERROR = Object.freeze({
  outcome: "provider_protocol_error" as const,
})
const CONFIGURATION_ERROR = Object.freeze({
  outcome: "provider_configuration_error" as const,
})
const AMBIGUOUS = Object.freeze({ outcome: "ambiguous_result" as const })
const VALIDATION_REJECTED = Object.freeze({
  outcome: "validation_rejected" as const,
})
const INVALID_CODE = Object.freeze({ outcome: "invalid_code" as const })
const RATE_LIMITED = Object.freeze({ outcome: "rate_limited" as const })
const ACCEPTED = Object.freeze({ outcome: "accepted" as const })
const VERIFIED = Object.freeze({ outcome: "verified" as const })

const DEFINITIVE_PRE_DISPATCH_NETWORK_CODES = new Set([
  "EAI_AGAIN",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
])

const DISALLOWED_RESPONSE_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "text/xml",
  "application/xml",
])

type AuthenticaEnabledConfig = Extract<AuthenticaConfig, { enabled: true }>

type AuthenticaProviderDependencies = Readonly<{
  fetchFn?: typeof fetch
  developmentDiagnosticsEnabled?: boolean
}>

type ProviderOperation = "send" | "verify"

type DiscriminatorResolution =
  | Readonly<{
      ok: true
      name: string
      value: boolean
    }>
  | Readonly<{
      ok: false
      category:
        | "missing_discriminator"
        | "wrong_discriminator_type"
        | "contradictory_discriminator"
    }>

class ResponseProtocolError extends Error {
  constructor() {
    super("Authentica response did not satisfy the locked protocol")
    this.name = "ResponseProtocolError"
  }
}

class ResponseTransportError extends Error {
  constructor() {
    super("Authentica response transport failed")
    this.name = "ResponseTransportError"
  }
}

function validCanonicalPhone(value: string): boolean {
  const normalized = normalizeSaudiAccountPhone(value)
  return normalized.ok && normalized.canonicalPhone === value
}

function validProviderInput(
  input: Readonly<{
    challengeId: string
    canonicalPhone: string
    purpose: string
  }>
): boolean {
  return (
    /^[A-Za-z0-9_-]{1,128}$/u.test(input.challengeId) &&
    input.purpose === ACCOUNT_PRIMARY_PHONE_PURPOSE &&
    validCanonicalPhone(input.canonicalPhone)
  )
}

function responseUrlsMatch(expected: string, actual: string): boolean {
  if (!actual) return true
  try {
    return new URL(expected).href === new URL(actual).href
  } catch {
    return false
  }
}

function providerResponseAllowsBodyParse(contentType: string | null): boolean {
  if (!contentType) return true
  const primary = contentType.split(";")[0]?.trim().toLowerCase()
  if (!primary) return true
  if (primary === "application/json") {
    return validateJsonContentType(contentType)
  }
  if (primary === "text/plain") return true
  return !DISALLOWED_RESPONSE_CONTENT_TYPES.has(primary)
}

function topLevelFieldTypes(
  value: Record<string, unknown>
): Readonly<Record<string, string>> {
  const types: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (item === null) types[key] = "null"
    else if (Array.isArray(item)) types[key] = "array"
    else types[key] = typeof item
  }
  return Object.freeze(types)
}

function createDevelopmentDiagnostic(input: Readonly<{
  providerHttpStatus: number
  providerContentType: string | null
  value?: Record<string, unknown>
  successDiscriminatorName: string | null
  successDiscriminatorValue: boolean | null
  responseParseCategory: AuthenticaResponseParseCategory
}>): AuthenticaProviderDevelopmentDiagnostic {
  return Object.freeze({
    providerHttpStatus: input.providerHttpStatus,
    providerContentType: input.providerContentType,
    topLevelFieldNames: Object.freeze(
      input.value ? Object.keys(input.value).sort() : []
    ),
    topLevelFieldTypes: input.value ? topLevelFieldTypes(input.value) : {},
    successDiscriminatorName: input.successDiscriminatorName,
    successDiscriminatorValue: input.successDiscriminatorValue,
    responseParseCategory: input.responseParseCategory,
  })
}

function withDevelopmentDiagnostic(
  result: PhoneOtpSendResult | PhoneOtpVerifyResult,
  diagnostic: AuthenticaProviderDevelopmentDiagnostic | undefined,
  enabled: boolean
): PhoneOtpSendResult | PhoneOtpVerifyResult {
  if (
    !enabled ||
    !diagnostic ||
    result.outcome !== "provider_protocol_error"
  ) {
    return result
  }
  return Object.freeze({
    outcome: "provider_protocol_error",
    developmentDiagnostic: diagnostic,
  })
}

function jsonParseCategory(
  parsed: Extract<StrictJsonParseResult, { ok: false }>
): AuthenticaResponseParseCategory {
  return parsed.reason === "invalid_json" ||
    parsed.reason === "trailing_data" ||
    parsed.reason === "invalid_utf8"
    ? "invalid_json"
    : "structure_limit"
}

function resolveSendDiscriminator(
  value: Record<string, unknown>
): DiscriminatorResolution {
  if (!Object.prototype.hasOwnProperty.call(value, "success")) {
    return { ok: false, category: "missing_discriminator" }
  }
  const success = value.success
  if (typeof success !== "boolean") {
    return { ok: false, category: "wrong_discriminator_type" }
  }
  return { ok: true, name: "success", value: success }
}

function resolveVerifyDiscriminator(
  value: Record<string, unknown>
): DiscriminatorResolution {
  const hasVerified = Object.prototype.hasOwnProperty.call(value, "verified")
  const hasStatus = Object.prototype.hasOwnProperty.call(value, "status")
  const verified = value.verified
  const status = value.status
  if (hasVerified && typeof verified !== "boolean") {
    return { ok: false, category: "wrong_discriminator_type" }
  }
  if (hasStatus && typeof status !== "boolean") {
    return { ok: false, category: "wrong_discriminator_type" }
  }
  if (hasVerified && hasStatus && verified !== status) {
    return { ok: false, category: "contradictory_discriminator" }
  }
  if (hasVerified) {
    return { ok: true, name: "verified", value: verified as boolean }
  }
  if (hasStatus) {
    return { ok: true, name: "status", value: status as boolean }
  }
  return { ok: false, category: "missing_discriminator" }
}

function responseContentLength(response: Response): number | null {
  const raw = response.headers.get("content-length")
  if (raw === null) return null
  if (!/^[0-9]+$/u.test(raw)) throw new ResponseProtocolError()
  const value = Number(raw)
  if (!Number.isSafeInteger(value)) throw new ResponseProtocolError()
  return value
}

async function readBoundedResponseText(
  response: Response,
  signal: AbortSignal
): Promise<string> {
  const declaredLength = responseContentLength(response)
  if (
    declaredLength !== null &&
    declaredLength > AUTHENTICA_RESPONSE_MAX_BYTES
  ) {
    void response.body?.cancel().catch(() => undefined)
    throw new ResponseProtocolError()
  }
  if (!response.body) return ""

  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let receivedBytes = 0
  let text = ""
  let aborted = signal.aborted
  const onAbort = () => {
    aborted = true
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener("abort", onAbort, { once: true })
  try {
    if (aborted) throw new ResponseTransportError()
    while (true) {
      let result: ReadableStreamReadResult<Uint8Array>
      try {
        result = await reader.read()
      } catch {
        throw new ResponseTransportError()
      }
      if (aborted || signal.aborted) throw new ResponseTransportError()
      if (result.done) break
      receivedBytes += result.value.byteLength
      if (receivedBytes > AUTHENTICA_RESPONSE_MAX_BYTES) {
        void reader.cancel().catch(() => undefined)
        throw new ResponseProtocolError()
      }
      try {
        text += decoder.decode(result.value, { stream: true })
      } catch {
        throw new ResponseProtocolError()
      }
    }
    try {
      text += decoder.decode()
    } catch {
      throw new ResponseProtocolError()
    }
    return text
  } finally {
    signal.removeEventListener("abort", onAbort)
    try {
      reader.releaseLock()
    } catch {
      // The result is already fail-closed; never surface stream internals.
    }
  }
}

function errorCode(error: unknown): string | null {
  try {
    if (!error || typeof error !== "object") return null
    const direct = Reflect.get(error, "code")
    if (typeof direct === "string") return direct
    const cause = Reflect.get(error, "cause")
    if (!cause || typeof cause !== "object") return null
    const nested = Reflect.get(cause, "code")
    return typeof nested === "string" ? nested : null
  } catch {
    return null
  }
}

function isDefinitivePreDispatchNetworkFailure(error: unknown): boolean {
  const code = errorCode(error)
  return code !== null && DEFINITIVE_PRE_DISPATCH_NETWORK_CODES.has(code)
}

function classifyStatus(
  status: number
): PhoneOtpSendResult | PhoneOtpVerifyResult {
  if (status === 400 || status === 422) return VALIDATION_REJECTED
  if (status === 401 || status === 403) return CONFIGURATION_ERROR
  if (status === 408) return AMBIGUOUS
  if (status === 429) return RATE_LIMITED
  // Receiving any HTTP response proves that the request crossed the provider
  // dispatch boundary. A 5xx therefore cannot prove that Authentica omitted
  // the side effect and must remain non-resendable until reconciled.
  if (status >= 500 && status <= 599) return AMBIGUOUS
  return PROTOCOL_ERROR
}

function parsePositiveResponse(
  operation: ProviderOperation,
  raw: string,
  contentType: string | null
): Readonly<{
  result: PhoneOtpSendResult | PhoneOtpVerifyResult
  diagnostic?: AuthenticaProviderDevelopmentDiagnostic
}> {
  if (raw.length === 0) {
    return {
      result: PROTOCOL_ERROR,
      diagnostic: createDevelopmentDiagnostic({
        providerHttpStatus: 200,
        providerContentType: contentType,
        successDiscriminatorName: null,
        successDiscriminatorValue: null,
        responseParseCategory: "empty_body",
      }),
    }
  }
  if (!providerResponseAllowsBodyParse(contentType)) {
    return {
      result: PROTOCOL_ERROR,
      diagnostic: createDevelopmentDiagnostic({
        providerHttpStatus: 200,
        providerContentType: contentType,
        successDiscriminatorName: null,
        successDiscriminatorValue: null,
        responseParseCategory: "unsupported_content_type",
      }),
    }
  }

  const parsed = parseStrictJsonObjectFromText(raw, RESPONSE_JSON_LIMITS)
  if (!parsed.ok) {
    return {
      result: PROTOCOL_ERROR,
      diagnostic: createDevelopmentDiagnostic({
        providerHttpStatus: 200,
        providerContentType: contentType,
        successDiscriminatorName: null,
        successDiscriminatorValue: null,
        responseParseCategory: jsonParseCategory(parsed),
      }),
    }
  }

  const discriminator =
    operation === "send"
      ? resolveSendDiscriminator(parsed.value)
      : resolveVerifyDiscriminator(parsed.value)
  if (!discriminator.ok) {
    return {
      result: PROTOCOL_ERROR,
      diagnostic: createDevelopmentDiagnostic({
        providerHttpStatus: 200,
        providerContentType: contentType,
        value: parsed.value,
        successDiscriminatorName: null,
        successDiscriminatorValue: null,
        responseParseCategory: discriminator.category,
      }),
    }
  }

  if (discriminator.value === true) {
    return {
      result: operation === "send" ? ACCEPTED : VERIFIED,
    }
  }
  return {
    result: operation === "verify" ? INVALID_CODE : VALIDATION_REJECTED,
  }
}

function verifyNegativeOutcomeFromBody(
  value: Record<string, unknown>
): PhoneOtpVerifyResult | null {
  const discriminator = resolveVerifyDiscriminator(value)
  if (discriminator.ok && discriminator.value === false) {
    return INVALID_CODE
  }
  return null
}

function noIoProvider(
  providerName: string,
  availability: "disabled" | "misconfigured",
  result: typeof UNAVAILABLE | typeof CONFIGURATION_ERROR
): PhoneOtpProvider {
  return Object.freeze({
    providerName,
    availability,
    async sendOtp() {
      return result
    },
    async verifyOtp() {
      return result
    },
  })
}

function validEnabledConfig(config: AuthenticaEnabledConfig): boolean {
  return (
    config.apiBaseUrl === AUTHENTICA_PRODUCTION_BASE_URL &&
    config.apiKey.length >= 1 &&
    config.apiKey.length <= 4_096 &&
    config.apiKey === config.apiKey.trim() &&
    /^[\x21-\x7E]+$/u.test(config.apiKey) &&
    (config.templateSmsOtp === undefined ||
      (Number.isSafeInteger(config.templateSmsOtp) &&
        config.templateSmsOtp >= 1))
  )
}

/**
 * Narrow Authentica HTTP boundary. It performs one request, trusts only the
 * documented structural success boolean, emits no logs, and never retries.
 */
export function createAuthenticaPhoneOtpProvider(
  config: AuthenticaConfig,
  dependencies: AuthenticaProviderDependencies = {}
): PhoneOtpProvider {
  if (!config.enabled) {
    return noIoProvider("authentica-disabled", "disabled", UNAVAILABLE)
  }
  const enabledConfig: AuthenticaEnabledConfig = config
  if (!validEnabledConfig(enabledConfig)) {
    return noIoProvider(
      "authentica-config-invalid",
      "misconfigured",
      CONFIGURATION_ERROR
    )
  }
  const fetchFn = dependencies.fetchFn ?? globalThis.fetch
  const developmentDiagnosticsEnabled =
    dependencies.developmentDiagnosticsEnabled === true

  const dispatch = async (
    operation: ProviderOperation,
    canonicalPhone: string,
    otp?: string
  ): Promise<PhoneOtpSendResult | PhoneOtpVerifyResult> => {
    const path =
      operation === "send"
        ? AUTHENTICA_SEND_OTP_PATH
        : AUTHENTICA_VERIFY_OTP_PATH
    const url = `${enabledConfig.apiBaseUrl}${path}`
    const body =
      operation === "send"
        ? {
            method: "sms" as const,
            phone: canonicalPhone,
            ...(enabledConfig.templateSmsOtp
              ? { template_id: enabledConfig.templateSmsOtp }
              : {}),
          }
        : { phone: canonicalPhone, otp: otp! }
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS
    )

    try {
      let response: Response
      try {
        response = await fetchFn(url, {
          method: "POST",
          headers: Object.freeze({
            Accept: "application/json",
            "Content-Type": "application/json",
            "X-Authorization": enabledConfig.apiKey,
          }),
          body: JSON.stringify(body),
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        })
      } catch (error) {
        return !controller.signal.aborted &&
          isDefinitivePreDispatchNetworkFailure(error)
          ? UNAVAILABLE
          : AMBIGUOUS
      }

      const contentType = response.headers.get("content-type")
      if (!responseUrlsMatch(url, response.url)) {
        void response.body?.cancel().catch(() => undefined)
        return withDevelopmentDiagnostic(
          PROTOCOL_ERROR,
          createDevelopmentDiagnostic({
            providerHttpStatus: response.status,
            providerContentType: contentType,
            successDiscriminatorName: null,
            successDiscriminatorValue: null,
            responseParseCategory: "response_url_mismatch",
          }),
          developmentDiagnosticsEnabled
        )
      }
      if (response.status !== 200) {
        if (
          operation === "verify" &&
          (response.status === 422 || response.status === 400)
        ) {
          let raw: string
          try {
            raw = await readBoundedResponseText(response, controller.signal)
          } catch (error) {
            return error instanceof ResponseTransportError ||
              controller.signal.aborted
              ? AMBIGUOUS
              : PROTOCOL_ERROR
          }
          const parsed = parseStrictJsonObjectFromText(raw, RESPONSE_JSON_LIMITS)
          if (parsed.ok) {
            const negative = verifyNegativeOutcomeFromBody(parsed.value)
            if (negative) {
              return negative
            }
          }
          return VALIDATION_REJECTED
        }
        void response.body?.cancel().catch(() => undefined)
        return classifyStatus(response.status)
      }

      let raw: string
      try {
        raw = await readBoundedResponseText(response, controller.signal)
      } catch (error) {
        return error instanceof ResponseTransportError ||
          controller.signal.aborted
          ? AMBIGUOUS
          : PROTOCOL_ERROR
      }
      const parsed = parsePositiveResponse(operation, raw, contentType)
      return withDevelopmentDiagnostic(
        parsed.result,
        parsed.diagnostic,
        developmentDiagnosticsEnabled
      )
    } finally {
      clearTimeout(timer)
    }
  }

  return Object.freeze({
    providerName: "authentica-http-v2",
    availability: "available",
    async sendOtp(input) {
      if (!validProviderInput(input) || input.channel !== "sms") {
        return PROTOCOL_ERROR
      }
      return dispatch(
        "send",
        input.canonicalPhone
      ) as Promise<PhoneOtpSendResult>
    },
    async verifyOtp(input) {
      if (
        !validProviderInput(input) ||
        typeof input.otp !== "string" ||
        input.otp.length < 1 ||
        input.otp.length > 64 ||
        !/^[\x21-\x7E]+$/u.test(input.otp)
      ) {
        return PROTOCOL_ERROR
      }
      return dispatch(
        "verify",
        input.canonicalPhone,
        input.otp
      ) as Promise<PhoneOtpVerifyResult>
    },
  })
}
