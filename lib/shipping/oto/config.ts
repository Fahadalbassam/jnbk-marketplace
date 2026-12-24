import "server-only"

import { z } from "zod"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"

export const OTO_SANDBOX_BASE_URL = "https://staging-api.tryoto.com" as const
export const OTO_PRODUCTION_BASE_URL = "https://api.tryoto.com" as const
export const OTO_DEFAULT_REQUEST_TIMEOUT_MS = 20_000 as const
export const OTO_MIN_REQUEST_TIMEOUT_MS = 1_000 as const
export const OTO_MAX_REQUEST_TIMEOUT_MS = 30_000 as const

function booleanStringWithDefault(value: "true" | "false") {
  return z
    .enum(["true", "false"])
    .default(value)
    .transform((entry) => entry === "true")
}

const timeoutString = z
  .string()
  .regex(/^[0-9]+$/)
  .default(String(OTO_DEFAULT_REQUEST_TIMEOUT_MS))
  .transform((value) => Number(value))
  .refine(Number.isSafeInteger)
  .transform((value) =>
    Math.min(
      Math.max(value, OTO_MIN_REQUEST_TIMEOUT_MS),
      OTO_MAX_REQUEST_TIMEOUT_MS
    )
  )

export const otoEnvFields = {
  OTO_ENABLED: booleanStringWithDefault("false"),
  OTO_MODE: z.enum(["sandbox", "production"]).default("sandbox"),
  OTO_BASE_URL: z.string().url().optional(),
  OTO_ALLOW_BASE_URL_OVERRIDE: booleanStringWithDefault("false"),
  OTO_PROD_OVERRIDE: booleanStringWithDefault("false"),
  OTO_REFRESH_TOKEN: z.string().optional(),
  OTO_REQUEST_TIMEOUT_MS: timeoutString,
  OTO_CHECKOUT_QUOTES_ENABLED: booleanStringWithDefault("false"),
  OTO_SELLER_SHIP_ENABLED: booleanStringWithDefault("false"),
  OTO_GROUPED_CHECKOUT_ENABLED: booleanStringWithDefault("false"),
  OTO_PROVIDER_ORDER_ON_CAPTURED_ENABLED: booleanStringWithDefault("false"),
  OTO_DYNAMIC_SENDER_ONLY: booleanStringWithDefault("true"),
  OTO_DOOR_TO_DOOR_ONLY: booleanStringWithDefault("true"),
  OTO_ALLOWED_DELIVERY_TYPES: z.string().default("toCustomerDoorstep"),
  OTO_HEAVY_BULKY_ENABLED: booleanStringWithDefault("false"),
  OTO_COLD_DELIVERY_ENABLED: booleanStringWithDefault("false"),
  OTO_RETURN_SHIPMENTS_ENABLED: booleanStringWithDefault("false"),
}

export type OtoMode = "sandbox" | "production"

type OtoCommonConfig = Readonly<{
  mode: OtoMode
  baseUrl: typeof OTO_SANDBOX_BASE_URL | typeof OTO_PRODUCTION_BASE_URL
  requestTimeoutMs: number
  allowBaseUrlOverride: boolean
  productionOverride: boolean
  features: Readonly<{
    checkoutQuotes: boolean
    sellerShip: boolean
    groupedCheckout: boolean
    providerOrderOnCaptured: boolean
    heavyBulky: false
    coldDelivery: false
    returnShipments: false
  }>
  product: Readonly<{
    dynamicSenderOnly: true
    doorToDoorOnly: true
    allowedDeliveryTypes: readonly ["toCustomerDoorstep"]
  }>
}>

export type OtoConfig =
  | (OtoCommonConfig & Readonly<{ enabled: false }>)
  | (OtoCommonConfig &
      Readonly<{
        enabled: true
        refreshToken: string
      }>)

type ParsedOtoEnvironment = Readonly<{
  OTO_ENABLED: boolean
  OTO_MODE: OtoMode
  OTO_BASE_URL?: string
  OTO_ALLOW_BASE_URL_OVERRIDE: boolean
  OTO_PROD_OVERRIDE: boolean
  OTO_REFRESH_TOKEN?: string
  OTO_REQUEST_TIMEOUT_MS: number
  OTO_CHECKOUT_QUOTES_ENABLED: boolean
  OTO_SELLER_SHIP_ENABLED: boolean
  OTO_GROUPED_CHECKOUT_ENABLED: boolean
  OTO_PROVIDER_ORDER_ON_CAPTURED_ENABLED: boolean
  OTO_DYNAMIC_SENDER_ONLY: boolean
  OTO_DOOR_TO_DOOR_ONLY: boolean
  OTO_ALLOWED_DELIVERY_TYPES: string
  OTO_HEAVY_BULKY_ENABLED: boolean
  OTO_COLD_DELIVERY_ENABLED: boolean
  OTO_RETURN_SHIPMENTS_ENABLED: boolean
}>

function invalid(...keys: string[]): never {
  throw new ConfigValidationError(formatValidationError(keys))
}

function normalizeExactBaseUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

function parseAllowedDeliveryTypes(value: string): readonly string[] {
  return Object.freeze([
    ...new Set(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
    ),
  ])
}

export function resolveOtoConfig(
  env: ParsedOtoEnvironment,
  appEnv: "development" | "test" | "production"
): OtoConfig {
  if (!env.OTO_DYNAMIC_SENDER_ONLY) invalid("OTO_DYNAMIC_SENDER_ONLY")
  if (!env.OTO_DOOR_TO_DOOR_ONLY) invalid("OTO_DOOR_TO_DOOR_ONLY")
  if (
    env.OTO_HEAVY_BULKY_ENABLED ||
    env.OTO_COLD_DELIVERY_ENABLED ||
    env.OTO_RETURN_SHIPMENTS_ENABLED
  ) {
    invalid(
      ...(env.OTO_HEAVY_BULKY_ENABLED ? ["OTO_HEAVY_BULKY_ENABLED"] : []),
      ...(env.OTO_COLD_DELIVERY_ENABLED ? ["OTO_COLD_DELIVERY_ENABLED"] : []),
      ...(env.OTO_RETURN_SHIPMENTS_ENABLED
        ? ["OTO_RETURN_SHIPMENTS_ENABLED"]
        : [])
    )
  }

  const allowedDeliveryTypes = parseAllowedDeliveryTypes(
    env.OTO_ALLOWED_DELIVERY_TYPES
  )
  if (
    allowedDeliveryTypes.length !== 1 ||
    allowedDeliveryTypes[0] !== "toCustomerDoorstep"
  ) {
    invalid("OTO_ALLOWED_DELIVERY_TYPES")
  }

  const canonicalBaseUrl =
    env.OTO_MODE === "production"
      ? OTO_PRODUCTION_BASE_URL
      : OTO_SANDBOX_BASE_URL
  const configuredBaseUrl = env.OTO_BASE_URL
    ? normalizeExactBaseUrl(env.OTO_BASE_URL)
    : canonicalBaseUrl
  if (!configuredBaseUrl) invalid("OTO_BASE_URL")
  if (
    configuredBaseUrl !== canonicalBaseUrl &&
    !env.OTO_ALLOW_BASE_URL_OVERRIDE
  ) {
    invalid("OTO_BASE_URL", "OTO_ALLOW_BASE_URL_OVERRIDE")
  }
  if (configuredBaseUrl !== canonicalBaseUrl) invalid("OTO_BASE_URL")

  if (
    env.OTO_MODE === "production" &&
    appEnv !== "production" &&
    !env.OTO_PROD_OVERRIDE
  ) {
    invalid("OTO_MODE", "OTO_PROD_OVERRIDE")
  }

  const common = Object.freeze({
    mode: env.OTO_MODE,
    baseUrl: canonicalBaseUrl,
    requestTimeoutMs: env.OTO_REQUEST_TIMEOUT_MS,
    allowBaseUrlOverride: env.OTO_ALLOW_BASE_URL_OVERRIDE,
    productionOverride: env.OTO_PROD_OVERRIDE,
    features: Object.freeze({
      checkoutQuotes: env.OTO_CHECKOUT_QUOTES_ENABLED,
      sellerShip: env.OTO_SELLER_SHIP_ENABLED,
      groupedCheckout: env.OTO_GROUPED_CHECKOUT_ENABLED,
      providerOrderOnCaptured: env.OTO_PROVIDER_ORDER_ON_CAPTURED_ENABLED,
      heavyBulky: false as const,
      coldDelivery: false as const,
      returnShipments: false as const,
    }),
    product: Object.freeze({
      dynamicSenderOnly: true as const,
      doorToDoorOnly: true as const,
      allowedDeliveryTypes: Object.freeze(["toCustomerDoorstep"]) as readonly [
        "toCustomerDoorstep",
      ],
    }),
  })

  if (!env.OTO_ENABLED) return Object.freeze({ ...common, enabled: false })
  const refreshToken = env.OTO_REFRESH_TOKEN?.trim()
  if (!refreshToken) invalid("OTO_REFRESH_TOKEN")
  return Object.freeze({ ...common, enabled: true, refreshToken })
}
