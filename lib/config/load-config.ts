import { z } from "zod"

import {
  type AppConfig,
  type DisabledOrConfigured,
  type StepUpConfigHandle,
  envSchema,
} from "@/lib/config/schema"
import { resolveAuth0Config } from "@/lib/config/auth0-schema"
import { resolveAuthenticaConfig } from "@/lib/config/authentica-schema"
import { resolveRequestSecurityConfig } from "@/lib/config/request-security-schema"
import { resolveWallboardConfig } from "@/lib/config/wallboard-schema"
import { resolveServicePricingConfig } from "@/lib/config/service-pricing-schema"
import { resolveServicePublicationPolicyConfig } from "@/lib/config/service-publication-policy-schema"
import { resolveServiceRetentionConfig } from "@/lib/config/service-retention-schema"
import { resolveTurnstileConfig } from "@/lib/config/turnstile-schema"
import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"
import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"
import { resolveOtoConfig } from "@/lib/shipping/oto/config"
import { STEP_UP_MIN_KEY_MATERIAL_BYTES } from "@/lib/security/step-up/types"

/** Canonical database name per APP_ENV. No silent cross-environment fallback. */
export const MONGODB_DB_NAME_BY_APP_ENV = {
  development: "jnbk_v2_dev",
  test: "jnbk_v2_test",
  production: "jnbk_v2_prod",
} as const

/** Forbidden legacy alias — use MONGODB_DB_NAME only. */
export const FORBIDDEN_MONGODB_DB_ALIAS = "MONGODB_DB" as const

function parseList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ]
}

function toDisabledOrConfigured<T extends Record<string, unknown>>(
  enabled: boolean | undefined,
  fields: T,
  requiredKeys: (keyof T)[]
): DisabledOrConfigured<T> {
  if (!enabled) {
    return { enabled: false }
  }

  for (const key of requiredKeys) {
    if (!fields[key]) {
      throw new ConfigValidationError(formatValidationError([String(key)]))
    }
  }

  return { enabled: true, ...fields } as DisabledOrConfigured<T>
}

const stepUpKeyMaterialByHandle = new WeakMap<StepUpConfigHandle, string>()

export function getStepUpKeyMaterial(config: AppConfig): string | undefined {
  return stepUpKeyMaterialByHandle.get(config.stepUp)
}

function normalizeOptionalStepUpKey(
  value: string | undefined
): string | undefined {
  if (value === undefined) {
    return undefined
  }
  if (value.trim().length === 0) {
    return undefined
  }
  if (Buffer.byteLength(value, "utf8") < STEP_UP_MIN_KEY_MATERIAL_BYTES) {
    throw new ConfigValidationError(
      formatValidationError(["JNBK_STEP_UP_HMAC_KEY_V1"])
    )
  }
  return value
}

function createStepUpConfigHandle(keyMaterial?: string): StepUpConfigHandle {
  const handle = Object.freeze({}) as StepUpConfigHandle
  if (keyMaterial) {
    stepUpKeyMaterialByHandle.set(handle, keyMaterial)
  }
  return handle
}

export function mapEnvToConfig(env: z.output<typeof envSchema>): AppConfig {
  const socketOrigins = parseList(env.SOCKET_ALLOWED_ORIGINS)
  if (
    !socketOrigins.length ||
    socketOrigins.some((origin) => {
      try {
        const url = new URL(origin)
        return (
          url.origin !== origin ||
          !["http:", "https:"].includes(url.protocol) ||
          (env.APP_ENV === "production" && url.protocol !== "https:")
        )
      } catch {
        return true
      }
    })
  )
    throw new ConfigValidationError(
      formatValidationError(["SOCKET_ALLOWED_ORIGINS"])
    )
  if (env.JNBK_SESSION_ABSOLUTE_SECONDS <= env.JNBK_SESSION_IDLE_SECONDS) {
    throw new ConfigValidationError(
      formatValidationError(["JNBK_SESSION_ABSOLUTE_SECONDS"])
    )
  }

  if (env.APP_ENV === "production" && !env.RATE_LIMIT_ENFORCE) {
    throw new ConfigValidationError(
      formatValidationError(["RATE_LIMIT_ENFORCE"])
    )
  }

  const expectedDbName = MONGODB_DB_NAME_BY_APP_ENV[env.APP_ENV]
  if (env.MONGODB_DB_NAME !== expectedDbName) {
    throw new ConfigValidationError(formatValidationError(["MONGODB_DB_NAME"]))
  }

  try {
    validateMongoUriPolicy(env.MONGODB_URI, env.APP_ENV)
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      throw error
    }
    throw new ConfigValidationError(formatValidationError(["MONGODB_URI"]))
  }

  const turnstile = resolveTurnstileConfig(env)
  const serviceRetention = resolveServiceRetentionConfig(env, env.APP_ENV)
  const stepUpKeyMaterial = normalizeOptionalStepUpKey(
    env.JNBK_STEP_UP_HMAC_KEY_V1
  )

  return Object.freeze({
    runtime: {
      nodeEnv: env.NODE_ENV,
      appEnv: env.APP_ENV,
      deploymentEnv: env.DEPLOYMENT_ENV,
      appOrigin: env.APP_ORIGIN,
      publicAppUrl: env.NEXT_PUBLIC_APP_URL,
      appVersion: env.APP_VERSION,
      port: env.PORT,
    },
    mongodb: {
      uri: env.MONGODB_URI,
      dbName: env.MONGODB_DB_NAME,
      ipFamily: env.MONGODB_IP_FAMILY,
    },
    auth0: resolveAuth0Config(env, env.APP_ENV),
    session: {
      secret: env.JNBK_SESSION_SECRET,
      cookieName: env.JNBK_SESSION_COOKIE_NAME,
      idleSeconds: env.JNBK_SESSION_IDLE_SECONDS,
      absoluteSeconds: env.JNBK_SESSION_ABSOLUTE_SECONDS,
    },
    idempotency: {
      fingerprintKey: env.JNBK_IDEMPOTENCY_HMAC_KEY_V1,
    },
    stepUp: createStepUpConfigHandle(stepUpKeyMaterial),
    turnstile: {
      ...turnstile,
      allowedHostnames: [...turnstile.allowedHostnames],
    },
    resend: toDisabledOrConfigured(
      env.RESEND_ENABLED,
      {
        apiKey: env.RESEND_API_KEY ?? "",
        sendingDomain: env.RESEND_SENDING_DOMAIN ?? "",
        replyTo: env.RESEND_REPLY_TO ?? "",
      },
      ["apiKey", "sendingDomain", "replyTo"]
    ),
    authentica: resolveAuthenticaConfig(env),
    r2: Object.freeze({ enabled: false }),
    cloudmersive: Object.freeze({ enabled: false }),
    socket: {
      path: env.SOCKET_PATH,
      publicPath: env.NEXT_PUBLIC_SOCKET_PATH,
      allowedOrigins: socketOrigins,
      ticketIssuer: env.SOCKET_TICKET_ISSUER,
      ticketAudience: env.SOCKET_TICKET_AUDIENCE,
      ticketSecret: env.SOCKET_TICKET_SECRET,
      ticketTtlSeconds: env.SOCKET_TICKET_TTL_SECONDS,
      recoveryMaxMs: env.SOCKET_RECOVERY_MAX_MS,
    },
    zoom: env.ZOOM_ENABLED ? { enabled: true } : { enabled: false },
    neoleap: env.NEOLEAP_ENABLED ? { enabled: true } : { enabled: false },
    oto: resolveOtoConfig(env, env.APP_ENV),
    requestSecurity: resolveRequestSecurityConfig({
      APP_ENV: env.APP_ENV,
      APP_ORIGIN: env.APP_ORIGIN,
      RATE_LIMIT_ENFORCE: env.RATE_LIMIT_ENFORCE,
      ADMIN_HOST: env.ADMIN_HOST,
      JNBK_TRUSTED_PROXY_ENABLED: env.JNBK_TRUSTED_PROXY_ENABLED,
      JNBK_TRUSTED_PROXY_INGRESS_MARKER: env.JNBK_TRUSTED_PROXY_INGRESS_MARKER,
      JNBK_SESSION_SECRET: env.JNBK_SESSION_SECRET,
      JNBK_IDEMPOTENCY_HMAC_KEY_V1: env.JNBK_IDEMPOTENCY_HMAC_KEY_V1,
    }),
    wallboard: resolveWallboardConfig({
      APP_ENV: env.APP_ENV,
      JNBK_WALLBOARD_ENABLED: env.JNBK_WALLBOARD_ENABLED,
      JNBK_WALLBOARD_CAPABILITY_MARKER: env.JNBK_WALLBOARD_CAPABILITY_MARKER,
    }),
    servicePricing: resolveServicePricingConfig(env, env.APP_ENV),
    servicePublication: resolveServicePublicationPolicyConfig(
      env,
      env.APP_ENV,
      serviceRetention
    ),
    serviceRetention,
  })
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  if (
    Object.prototype.hasOwnProperty.call(source, FORBIDDEN_MONGODB_DB_ALIAS)
  ) {
    throw new ConfigValidationError(
      formatValidationError([FORBIDDEN_MONGODB_DB_ALIAS])
    )
  }

  const parsed = envSchema.safeParse(source)

  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => issue.path.join("."))
    throw new ConfigValidationError(formatValidationError(keys))
  }

  try {
    return mapEnvToConfig(parsed.data)
  } catch (error) {
    if (Array.isArray(error)) {
      throw new ConfigValidationError(formatValidationError(error))
    }
    throw error
  }
}
