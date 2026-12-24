import { z } from "zod"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"
import { originToNormalized } from "@/lib/security/request-origin/normalize-host"
import type { RequestSecurityHostConfig } from "@/lib/security/request-origin/trusted-host"
import type { TrustedProxyConfig } from "@/lib/security/request-origin/trusted-proxy"

const appEnvSchema = z.enum(["development", "test", "production"])

const booleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true")

const adminProxyEnvSchema = z.object({
  APP_ENV: appEnvSchema,
  APP_ORIGIN: z.string().min(1),
  ADMIN_HOST: z.string().min(1).optional(),
  JNBK_TRUSTED_PROXY_ENABLED: booleanString.optional(),
  JNBK_TRUSTED_PROXY_INGRESS_MARKER: z.string().min(1).optional(),
})

const LOCAL_DEV_ORIGINS = Object.freeze([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
])

const INGRESS_MARKER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

const DEFAULT_PORTS = Object.freeze({
  http: 80,
  https: 443,
})

export type AdminProxyConfig = Readonly<{
  runtime: Readonly<{
    appEnv: z.output<typeof adminProxyEnvSchema>["APP_ENV"]
  }>
  hosts: RequestSecurityHostConfig
  trustedProxy: TrustedProxyConfig
}>

function validateHttpOrigin(
  value: string,
  appEnv: z.output<typeof appEnvSchema>,
  fieldKey: string
): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ConfigValidationError(formatValidationError([fieldKey]))
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new ConfigValidationError(formatValidationError([fieldKey]))
  }

  if (appEnv === "production" && url.protocol !== "https:") {
    throw new ConfigValidationError(formatValidationError([fieldKey]))
  }

  const normalized = originToNormalized(url.origin)
  if (!normalized) {
    throw new ConfigValidationError(formatValidationError([fieldKey]))
  }

  if (
    appEnv === "production" &&
    (normalized.hostname === "localhost" ||
      normalized.hostname.endsWith(".localhost") ||
      normalized.hostname === "0.0.0.0" ||
      normalized.hostname.startsWith("127."))
  ) {
    throw new ConfigValidationError(formatValidationError([fieldKey]))
  }

  return url.origin
}

function validateIngressMarker(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined
  }

  const marker = value.trim()
  if (!INGRESS_MARKER_TOKEN.test(marker)) {
    throw new ConfigValidationError(
      formatValidationError(["JNBK_TRUSTED_PROXY_INGRESS_MARKER"])
    )
  }

  return marker
}

function getHostRoutingAuthorities(origin: string): readonly string[] {
  const normalized = originToNormalized(origin)
  if (!normalized) {
    return []
  }

  const explicitAuthority = `${normalized.hostname}:${normalized.port}`
  return normalized.port === DEFAULT_PORTS[normalized.scheme]
    ? [normalized.hostname, explicitAuthority]
    : [explicitAuthority]
}

function sharesHostRoutingAuthority(
  leftOrigin: string,
  rightOrigin: string
): boolean {
  const leftAuthorities = new Set(getHostRoutingAuthorities(leftOrigin))
  return getHostRoutingAuthorities(rightOrigin).some((authority) =>
    leftAuthorities.has(authority)
  )
}

/**
 * Admin-host-only configuration for request-boundary host containment.
 * Does not load MongoDB, Auth0, payment, or full application configuration.
 */
export function loadAdminProxyConfig(
  source: Record<string, string | undefined> = process.env
): AdminProxyConfig {
  const parsed = adminProxyEnvSchema.safeParse(source)

  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => issue.path.join("."))
    throw new ConfigValidationError(formatValidationError(keys))
  }

  const appEnv = parsed.data.APP_ENV
  const publicOrigin = validateHttpOrigin(
    parsed.data.APP_ORIGIN,
    appEnv,
    "APP_ORIGIN"
  )
  const adminOrigin = parsed.data.ADMIN_HOST
    ? validateHttpOrigin(parsed.data.ADMIN_HOST, appEnv, "ADMIN_HOST")
    : undefined
  const localDevelopmentOrigins =
    appEnv === "production" ? [] : [...LOCAL_DEV_ORIGINS]

  if (
    adminOrigin &&
    [publicOrigin, ...localDevelopmentOrigins].some((origin) =>
      sharesHostRoutingAuthority(adminOrigin, origin)
    )
  ) {
    throw new ConfigValidationError(formatValidationError(["ADMIN_HOST"]))
  }

  const trustedProxyEnabled = parsed.data.JNBK_TRUSTED_PROXY_ENABLED ?? false
  const ingressMarker = validateIngressMarker(
    parsed.data.JNBK_TRUSTED_PROXY_INGRESS_MARKER
  )

  if (appEnv === "production" && trustedProxyEnabled && !ingressMarker) {
    throw new ConfigValidationError(
      formatValidationError(["JNBK_TRUSTED_PROXY_INGRESS_MARKER"])
    )
  }

  return Object.freeze({
    runtime: Object.freeze({
      appEnv,
    }),
    hosts: Object.freeze({
      publicOrigin,
      allowedTargetOrigins: [],
      adminOrigin,
      localDevelopmentOrigins,
    }),
    trustedProxy: Object.freeze({
      enabled: trustedProxyEnabled,
      requiredIngressMarker: ingressMarker,
    }),
  })
}
