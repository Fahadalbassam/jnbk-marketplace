import "server-only"

import { z } from "zod"

import { ConfigValidationError, formatValidationError } from "@/lib/config/errors"
import type { RequestSecurityHostConfig } from "@/lib/security/request-origin/trusted-host"
import type { TrustedProxyConfig } from "@/lib/security/request-origin/trusted-proxy"

const booleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true")

export const requestSecurityEnvFields = {
  ADMIN_HOST: z.string().url().optional(),
  JNBK_TRUSTED_PROXY_ENABLED: booleanString.optional(),
  JNBK_TRUSTED_PROXY_INGRESS_MARKER: z.string().min(1).optional(),
} as const

export type RequestSecurityConfig = Readonly<{
  rateLimitEnforce: boolean
  trustedProxy: TrustedProxyConfig
  rateLimitKeyMaterial: string
}> & RequestSecurityHostConfig

const LOCAL_DEV_ORIGINS = Object.freeze([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
])

export function resolveRequestSecurityConfig(
  env: {
    APP_ENV: "development" | "test" | "production"
    APP_ORIGIN: string
    RATE_LIMIT_ENFORCE: boolean
    ADMIN_HOST?: string
    JNBK_TRUSTED_PROXY_ENABLED?: boolean
    JNBK_TRUSTED_PROXY_INGRESS_MARKER?: string
    JNBK_SESSION_SECRET: string
    JNBK_IDEMPOTENCY_HMAC_KEY_V1?: string
  }
): RequestSecurityConfig {
  const localDevelopmentOrigins =
    env.APP_ENV === "production" ? [] : [...LOCAL_DEV_ORIGINS]

  const trustedProxyEnabled = env.JNBK_TRUSTED_PROXY_ENABLED ?? false
  const ingressMarker = env.JNBK_TRUSTED_PROXY_INGRESS_MARKER

  if (env.APP_ENV === "production" && trustedProxyEnabled && !ingressMarker) {
    throw new ConfigValidationError(
      formatValidationError(["JNBK_TRUSTED_PROXY_INGRESS_MARKER"])
    )
  }

  const rateLimitKeyMaterial =
    env.JNBK_IDEMPOTENCY_HMAC_KEY_V1 ?? env.JNBK_SESSION_SECRET

  return Object.freeze({
    rateLimitEnforce: env.RATE_LIMIT_ENFORCE,
    rateLimitKeyMaterial,
    publicOrigin: env.APP_ORIGIN,
    allowedTargetOrigins: [],
    adminOrigin: env.ADMIN_HOST,
    localDevelopmentOrigins,
    trustedProxy: Object.freeze({
      enabled: trustedProxyEnabled,
      requiredIngressMarker: ingressMarker,
      networkKeyMaterial: rateLimitKeyMaterial,
    }),
  })
}
