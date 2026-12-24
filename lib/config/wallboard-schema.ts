import "server-only"

import { z } from "zod"

import { ConfigValidationError, formatValidationError } from "@/lib/config/errors"

const booleanString = z
  .enum(["true", "false"])
  .transform((value) => value === "true")

export const wallboardEnvFields = {
  JNBK_WALLBOARD_ENABLED: booleanString.optional(),
  JNBK_WALLBOARD_CAPABILITY_MARKER: z.string().min(32).optional(),
} as const

export type WallboardConfig = Readonly<{
  enabled: boolean
  capabilityMarker?: string
}>

export function resolveWallboardConfig(env: {
  APP_ENV: "development" | "test" | "production"
  JNBK_WALLBOARD_ENABLED?: boolean
  JNBK_WALLBOARD_CAPABILITY_MARKER?: string
}): WallboardConfig {
  const enabled = env.JNBK_WALLBOARD_ENABLED ?? env.APP_ENV !== "production"
  const capabilityMarker = env.JNBK_WALLBOARD_CAPABILITY_MARKER?.trim()

  if (env.APP_ENV === "production" && enabled && !capabilityMarker) {
    throw new ConfigValidationError(
      formatValidationError(["JNBK_WALLBOARD_CAPABILITY_MARKER"])
    )
  }

  return Object.freeze({
    enabled,
    capabilityMarker: capabilityMarker || undefined,
  })
}
