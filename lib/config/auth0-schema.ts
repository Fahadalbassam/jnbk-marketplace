import { z } from "zod"

import { validateAuth0IssuerBaseUrl } from "@/lib/config/auth0-issuer"

const booleanString = z.enum(["true", "false"]).transform((value) => value === "true")

export const AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT =
  "https://jnbk.sa/claims/connection" as const
export const AUTH0_MOBILE_API_AUDIENCE = "https://api.jnbk.sa/" as const

export const auth0EnvFields = {
  AUTH0_ENABLED: booleanString.optional(),
  AUTH0_ISSUER_BASE_URL: z.string().min(1).optional(),
  AUTH0_DOMAIN: z.string().min(1).optional(),
  AUTH0_WEB_CLIENT_ID: z.string().min(1).optional(),
  AUTH0_WEB_CLIENT_SECRET: z.string().min(1).optional(),
  AUTH0_CLIENT_ID: z.string().min(1).optional(),
  AUTH0_CLIENT_SECRET: z.string().min(1).optional(),
  AUTH0_WEB_APP_BASE_URL: z.string().url().optional(),
  AUTH0_BASE_URL: z.string().url().optional(),
  AUTH0_API_AUDIENCE: z.string().min(1).optional(),
  AUTH0_AUDIENCE: z.string().min(1).optional(),
  AUTH0_SECRET: z.string().min(32).optional(),
  AUTH0_MOBILE_CLIENT_ID: z.string().min(1).optional(),
  AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS: z.coerce.number().int().min(0).max(300).optional(),
  AUTH0_MOBILE_MAX_TOKEN_SECONDS: z.coerce.number().int().positive().max(86_400).optional(),
  AUTH0_LOGIN_ENABLED: booleanString.optional(),
  AUTH0_MOBILE_API_ENABLED: booleanString.optional(),
  JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS: z.coerce.number().int().positive().max(31_536_000).optional(),
  JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS: z.coerce.number().int().positive().max(63_072_000).optional(),
  JNBK_MOBILE_MAX_ACTIVE_SESSIONS: z.coerce.number().int().positive().max(100).optional(),
  AUTH0_CONNECTION_CLAIM_NAMESPACE: z.string().url().optional(),
  AUTH0_ALLOWED_CONNECTIONS: z.string().optional(),
} as const

export type Auth0EnvInput = {
  AUTH0_ENABLED?: boolean
  AUTH0_ISSUER_BASE_URL?: string
  AUTH0_DOMAIN?: string
  AUTH0_WEB_CLIENT_ID?: string
  AUTH0_WEB_CLIENT_SECRET?: string
  AUTH0_CLIENT_ID?: string
  AUTH0_CLIENT_SECRET?: string
  AUTH0_WEB_APP_BASE_URL?: string
  AUTH0_BASE_URL?: string
  AUTH0_API_AUDIENCE?: string
  AUTH0_AUDIENCE?: string
  AUTH0_SECRET?: string
  AUTH0_MOBILE_CLIENT_ID?: string
  AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS?: number
  AUTH0_MOBILE_MAX_TOKEN_SECONDS?: number
  AUTH0_LOGIN_ENABLED?: boolean
  AUTH0_MOBILE_API_ENABLED?: boolean
  JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS?: number
  JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS?: number
  JNBK_MOBILE_MAX_ACTIVE_SESSIONS?: number
  AUTH0_CONNECTION_CLAIM_NAMESPACE?: string
  AUTH0_ALLOWED_CONNECTIONS?: string
  APP_BASE_URL?: string
}

export type EnabledAuth0Config = Readonly<{
  enabled: true
  domain: string
  issuerBaseUrl: string
  clientId: string
  clientSecret: string
  appBaseUrl: string
  audience: string
  secret: string
  mobileClientId?: string
  tokenClockToleranceSeconds: number
  mobileMaxTokenSeconds?: number
  mobileDeviceSessionIdleSeconds?: number
  mobileDeviceSessionAbsoluteSeconds?: number
  mobileMaxActiveSessions?: number
  loginEnabled: boolean
  mobileApiEnabled: boolean
  connectionClaimNamespace: string
  allowedConnections: readonly string[]
}>

export type DisabledAuth0Config = Readonly<{
  enabled: false
}>

export type Auth0Config = EnabledAuth0Config | DisabledAuth0Config

function parseConnectionList(value: string | undefined): readonly string[] {
  if (!value) {
    return []
  }
  return Object.freeze(
    [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))]
  )
}

function normalizeIssuer(issuerBaseUrl: string): string {
  return issuerBaseUrl.endsWith("/") ? issuerBaseUrl.slice(0, -1) : issuerBaseUrl
}

function deriveDomain(issuerBaseUrl: string, explicitDomain?: string): string {
  if (explicitDomain) {
    return explicitDomain
  }
  const url = new URL(issuerBaseUrl)
  return url.hostname
}

export function resolveAuth0Config(
  env: Auth0EnvInput,
  appEnv: "development" | "test" | "production"
): Auth0Config {
  const enabled = env.AUTH0_ENABLED ?? false

  if (!enabled) {
    return { enabled: false }
  }

  const missing: string[] = []
  const issuerBaseUrl = env.AUTH0_ISSUER_BASE_URL
  const clientId = env.AUTH0_CLIENT_ID ?? env.AUTH0_WEB_CLIENT_ID
  const clientSecret = env.AUTH0_CLIENT_SECRET ?? env.AUTH0_WEB_CLIENT_SECRET
  const appBaseUrl = env.APP_BASE_URL ?? env.AUTH0_BASE_URL ?? env.AUTH0_WEB_APP_BASE_URL
  const audience = env.AUTH0_AUDIENCE ?? env.AUTH0_API_AUDIENCE
  const secret = env.AUTH0_SECRET
  const mobileClientId = env.AUTH0_MOBILE_CLIENT_ID
  const mobileApiEnabled = env.AUTH0_MOBILE_API_ENABLED ?? false
  const allowedConnections = parseConnectionList(env.AUTH0_ALLOWED_CONNECTIONS)

  if (!issuerBaseUrl) missing.push("AUTH0_ISSUER_BASE_URL")
  if (!clientId) missing.push("AUTH0_CLIENT_ID")
  if (!clientSecret) missing.push("AUTH0_CLIENT_SECRET")
  if (!appBaseUrl) missing.push("APP_BASE_URL")
  if (!audience) missing.push("AUTH0_AUDIENCE")
  if (!secret) missing.push("AUTH0_SECRET")
  if (mobileApiEnabled) {
    if (!mobileClientId) missing.push("AUTH0_MOBILE_CLIENT_ID")
    if (env.AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS === undefined) {
      missing.push("AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS")
    }
    if (env.AUTH0_MOBILE_MAX_TOKEN_SECONDS === undefined) {
      missing.push("AUTH0_MOBILE_MAX_TOKEN_SECONDS")
    }
    if (env.JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS === undefined) {
      missing.push("JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS")
    }
    if (env.JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS === undefined) {
      missing.push("JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS")
    }
    if (env.JNBK_MOBILE_MAX_ACTIVE_SESSIONS === undefined) {
      missing.push("JNBK_MOBILE_MAX_ACTIVE_SESSIONS")
    }
    if (audience !== AUTH0_MOBILE_API_AUDIENCE) {
      missing.push("AUTH0_AUDIENCE")
    }
    if (
      allowedConnections.length === 0 ||
      allowedConnections.some((connection) => connection.length > 128)
    ) {
      missing.push("AUTH0_ALLOWED_CONNECTIONS")
    }
    if (
      env.AUTH0_CONNECTION_CLAIM_NAMESPACE !== undefined &&
      env.AUTH0_CONNECTION_CLAIM_NAMESPACE !==
        AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
    ) {
      missing.push("AUTH0_CONNECTION_CLAIM_NAMESPACE")
    }
  }

  if (
    mobileApiEnabled &&
    env.JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS !== undefined &&
    env.JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS !== undefined &&
    env.JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS <=
      env.JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS
  ) {
    missing.push("JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS")
  }

  if (missing.length > 0) {
    throw missing
  }

  const issuerValidation = validateAuth0IssuerBaseUrl(issuerBaseUrl!)
  if (!issuerValidation.ok) {
    throw ["AUTH0_ISSUER_BASE_URL"]
  }

  const normalizedIssuer = normalizeIssuer(issuerValidation.normalizedIssuer)
  const domain = deriveDomain(normalizedIssuer, env.AUTH0_DOMAIN)

  if (appEnv === "production") {
    if (!appBaseUrl!.startsWith("https://")) {
      throw ["AUTH0_BASE_URL"]
    }
    if (!normalizedIssuer.startsWith("https://")) {
      throw ["AUTH0_ISSUER_BASE_URL"]
    }
  }

  return Object.freeze({
    enabled: true,
    domain,
    issuerBaseUrl: normalizedIssuer,
    clientId: clientId!,
    clientSecret: clientSecret!,
    appBaseUrl: appBaseUrl!,
    audience: audience!,
    secret: secret!,
    mobileClientId,
    tokenClockToleranceSeconds: env.AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS ?? 60,
    mobileMaxTokenSeconds: env.AUTH0_MOBILE_MAX_TOKEN_SECONDS,
    mobileDeviceSessionIdleSeconds:
      env.JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS,
    mobileDeviceSessionAbsoluteSeconds:
      env.JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS,
    mobileMaxActiveSessions: env.JNBK_MOBILE_MAX_ACTIVE_SESSIONS,
    loginEnabled: env.AUTH0_LOGIN_ENABLED ?? false,
    mobileApiEnabled,
    connectionClaimNamespace:
      env.AUTH0_CONNECTION_CLAIM_NAMESPACE ?? AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
    allowedConnections,
  })
}
