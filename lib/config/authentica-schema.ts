import "server-only"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"

export const AUTHENTICA_PRODUCTION_BASE_URL =
  "https://api.authentica.sa" as const

export type AuthenticaConfig =
  | Readonly<{ enabled: false }>
  | Readonly<{
      enabled: true
      apiBaseUrl: typeof AUTHENTICA_PRODUCTION_BASE_URL
      apiKey: string
      templateSmsOtp?: number
    }>

type ParsedAuthenticaEnvironment = Readonly<{
  AUTHENTICA_ENABLED?: boolean
  AUTHENTICA_API_BASE_URL?: string
  AUTHENTICA_API_KEY?: string
  AUTHENTICA_TEMPLATE_SMS_OTP?: string
}>

function invalid(...keys: string[]): never {
  throw new ConfigValidationError(formatValidationError(keys))
}

function normalizeExactHttpsOrigin(value: string): string | null {
  try {
    const url = new URL(value)
    if (
      url.protocol !== "https:" ||
      url.username !== "" ||
      url.password !== "" ||
      url.pathname !== "/" ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

/**
 * Authentica currently has one proved public production origin and no proved
 * sandbox origin. Enabling the integration therefore requires that exact,
 * explicitly configured origin; this resolver never silently changes modes.
 */
export function resolveAuthenticaConfig(
  env: ParsedAuthenticaEnvironment
): AuthenticaConfig {
  if (!env.AUTHENTICA_ENABLED) return Object.freeze({ enabled: false })

  const apiBaseUrl = env.AUTHENTICA_API_BASE_URL
    ? normalizeExactHttpsOrigin(env.AUTHENTICA_API_BASE_URL)
    : null
  if (apiBaseUrl !== AUTHENTICA_PRODUCTION_BASE_URL) {
    invalid("AUTHENTICA_API_BASE_URL")
  }

  const apiKey = env.AUTHENTICA_API_KEY?.trim()
  if (
    !apiKey ||
    apiKey.length > 4_096 ||
    !/^[\x21-\x7E]+$/u.test(apiKey)
  ) {
    invalid("AUTHENTICA_API_KEY")
  }

  const templateSmsOtp = env.AUTHENTICA_TEMPLATE_SMS_OTP?.trim()
  if (templateSmsOtp && !/^[1-9][0-9]{0,15}$/u.test(templateSmsOtp)) {
    invalid("AUTHENTICA_TEMPLATE_SMS_OTP")
  }
  const parsedTemplateSmsOtp = templateSmsOtp
    ? Number(templateSmsOtp)
    : undefined
  if (
    parsedTemplateSmsOtp !== undefined &&
    (!Number.isSafeInteger(parsedTemplateSmsOtp) || parsedTemplateSmsOtp < 1)
  ) {
    invalid("AUTHENTICA_TEMPLATE_SMS_OTP")
  }

  return Object.freeze({
    enabled: true,
    apiBaseUrl,
    apiKey,
    ...(parsedTemplateSmsOtp !== undefined
      ? { templateSmsOtp: parsedTemplateSmsOtp }
      : {}),
  })
}
