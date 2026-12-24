import { z } from "zod"

import { type Auth0Config, auth0EnvFields } from "@/lib/config/auth0-schema"
import type { AuthenticaConfig } from "@/lib/config/authentica-schema"
import {
  requestSecurityEnvFields,
  type RequestSecurityConfig,
} from "@/lib/config/request-security-schema"
import {
  wallboardEnvFields,
  type WallboardConfig,
} from "@/lib/config/wallboard-schema"
import {
  servicePricingEnvFields,
  type ServicePricingConfig,
} from "@/lib/config/service-pricing-schema"
import {
  servicePublicationPolicyEnvFields,
  type ServicePublicationPolicyConfig,
} from "@/lib/config/service-publication-policy-schema"
import {
  serviceRetentionEnvFields,
  type ServiceRetentionConfig,
} from "@/lib/config/service-retention-schema"
import { otoEnvFields, type OtoConfig } from "@/lib/shipping/oto/config"

const appEnvSchema = z.enum(["development", "test", "production"])

const booleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true")

export const publicAppUrlSchema = z.string().superRefine((value, context) => {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    context.addIssue({ code: "custom", message: "Expected an HTTP(S) origin." })
    return
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    context.addIssue({ code: "custom", message: "Expected an HTTP(S) origin." })
  }
})

const baseSchema = z.object({
  NODE_ENV: appEnvSchema,
  APP_ENV: appEnvSchema,
  DEPLOYMENT_ENV: z.string().min(1),
  APP_ORIGIN: z.string().url(),
  APP_BASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_APP_URL: publicAppUrlSchema,
  APP_VERSION: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB_NAME: z.enum(["jnbk_v2_dev", "jnbk_v2_test", "jnbk_v2_prod"]),
  MONGODB_IP_FAMILY: z.enum(["auto", "4", "6"]).default("auto"),
  ...auth0EnvFields,
  JNBK_SESSION_SECRET: z.string().min(32),
  JNBK_SESSION_COOKIE_NAME: z.string().min(1),
  JNBK_SESSION_IDLE_SECONDS: z.coerce.number().int().positive(),
  JNBK_SESSION_ABSOLUTE_SECONDS: z.coerce.number().int().positive(),
  JNBK_IDEMPOTENCY_HMAC_KEY_V1: z.string().optional(),
  JNBK_STEP_UP_HMAC_KEY_V1: z.string().optional(),
  TURNSTILE_MODE: z.enum(["disabled_local", "sandbox", "enforced"]),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  TURNSTILE_ALLOWED_HOSTNAMES: z.string().min(1),
  RATE_LIMIT_ENFORCE: booleanString,
  SOCKET_PATH: z.literal("/socket.io"),
  SOCKET_ALLOWED_ORIGINS: z.string().min(1),
  SOCKET_TICKET_ISSUER: z.string().min(1).max(128),
  SOCKET_TICKET_AUDIENCE: z.literal("jnbk.socket.v1"),
  SOCKET_TICKET_SECRET: z.string().min(32),
  SOCKET_TICKET_TTL_SECONDS: z.coerce.number().pipe(z.literal(60)),
  SOCKET_RECOVERY_MAX_MS: z.coerce.number().int().positive(),
  ...requestSecurityEnvFields,
  ...wallboardEnvFields,
  ...servicePricingEnvFields,
  ...servicePublicationPolicyEnvFields,
  ...serviceRetentionEnvFields,
  ...otoEnvFields,
})

export const envSchema = baseSchema.extend({
  NEXT_PUBLIC_SOCKET_PATH: z.literal("/socket.io").optional(),
  RESEND_ENABLED: booleanString.optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_SENDING_DOMAIN: z.string().optional(),
  RESEND_REPLY_TO: z.string().email().optional(),
  AUTHENTICA_ENABLED: booleanString.optional(),
  AUTHENTICA_API_BASE_URL: z.string().url().optional(),
  AUTHENTICA_API_KEY: z.string().optional(),
  AUTHENTICA_TEMPLATE_SMS_OTP: z.string().optional(),
  ZOOM_ENABLED: booleanString.optional(),
  NEOLEAP_ENABLED: booleanString.optional(),
  JNBK_DEV_AUTH_PROOF_ENABLED: booleanString.optional(),
  JNBK_DEV_AUTH0_PROFILE_ENABLED: booleanString.optional(),
})

export type EnvInput = z.input<typeof envSchema>
export type EnvConfig = z.output<typeof envSchema>

export type DisabledOrConfigured<T> =
  { enabled: false } | ({ enabled: true } & T)

export type StepUpConfigHandle = Readonly<Record<string, never>>

export type AppConfig = Readonly<{
  runtime: {
    nodeEnv: EnvConfig["NODE_ENV"]
    appEnv: EnvConfig["APP_ENV"]
    deploymentEnv: string
    appOrigin: string
    publicAppUrl: string
    appVersion: string
    port: number
  }
  mongodb: {
    uri: string
    dbName: string
    ipFamily: "auto" | "4" | "6"
  }
  auth0: Auth0Config
  session: {
    secret: string
    cookieName: string
    idleSeconds: number
    absoluteSeconds: number
  }
  idempotency: {
    fingerprintKey?: string
  }
  stepUp: StepUpConfigHandle
  turnstile: {
    mode: EnvConfig["TURNSTILE_MODE"]
    siteKey: string
    secretKey: string
    allowedHostnames: string[]
    verificationEnabled: boolean
  }
  resend: DisabledOrConfigured<{
    apiKey: string
    sendingDomain: string
    replyTo: string
  }>
  authentica: AuthenticaConfig
  r2: DisabledOrConfigured<{
    accountId: string
    accessKeyId: string
    secretAccessKey: string
    bucketPrivate: string
    bucketPublic?: string
    endpoint: string
    publicBaseUrl?: string
  }>
  cloudmersive: DisabledOrConfigured<{
    virusApiKey: string
    imageApiKey?: string
  }>
  socket: {
    path: string
    publicPath?: string
    allowedOrigins: string[]
    ticketIssuer: string
    ticketAudience: string
    ticketSecret: string
    ticketTtlSeconds: number
    recoveryMaxMs: number
  }
  zoom: { enabled: boolean }
  neoleap: { enabled: boolean }
  oto: OtoConfig
  requestSecurity: RequestSecurityConfig
  wallboard: WallboardConfig
  servicePricing: ServicePricingConfig
  servicePublication: ServicePublicationPolicyConfig
  serviceRetention: ServiceRetentionConfig
}>
