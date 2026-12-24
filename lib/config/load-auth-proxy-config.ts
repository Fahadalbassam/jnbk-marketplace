import { z } from "zod"

import { auth0EnvFields, resolveAuth0Config, type Auth0Config } from "@/lib/config/auth0-schema"
import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"

const authProxyEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  APP_ENV: z.enum(["development", "test", "production"]),
  APP_BASE_URL: z.string().url().optional(),
  ...auth0EnvFields,
})

export type AuthProxyConfig = Readonly<{
  runtime: Readonly<{
    appEnv: z.output<typeof authProxyEnvSchema>["APP_ENV"]
    nodeEnv: z.output<typeof authProxyEnvSchema>["NODE_ENV"]
  }>
  auth0: Auth0Config
}>

/**
 * Auth-route-only configuration for `/auth/login`, `/auth/logout`, and `/auth/profile`.
 * Callback provisioning still loads the full application config inside the SDK hook.
 */
export function loadAuthProxyConfig(
  source: NodeJS.ProcessEnv = process.env
): AuthProxyConfig {
  const parsed = authProxyEnvSchema.safeParse(source)

  if (!parsed.success) {
    const keys = parsed.error.issues.map((issue) => issue.path.join("."))
    throw new ConfigValidationError(formatValidationError(keys))
  }

  try {
    const auth0 = resolveAuth0Config(parsed.data, parsed.data.APP_ENV)
    return Object.freeze({
      runtime: Object.freeze({
        appEnv: parsed.data.APP_ENV,
        nodeEnv: parsed.data.NODE_ENV,
      }),
      auth0,
    })
  } catch (error) {
    if (Array.isArray(error)) {
      throw new ConfigValidationError(formatValidationError(error))
    }
    throw error
  }
}
