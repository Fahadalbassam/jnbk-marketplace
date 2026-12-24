import "server-only"

import { Auth0Client } from "@auth0/nextjs-auth0/server"

import type { Auth0SdkClientOptions } from "@/lib/auth/auth0-config"
import type { Auth0Config } from "@/lib/config/auth0-schema"
import { toAuth0ClientOptions } from "@/lib/auth/auth0-config"
import { createAuthError } from "@/lib/auth/auth-errors"
import type { Auth0ClientStatus } from "@/lib/auth/auth-types"

export type Auth0ClientFactory = (options: Auth0SdkClientOptions) => Auth0Client

const defaultFactory: Auth0ClientFactory = (options) => new Auth0Client(options)

let cachedClient: Auth0Client | null = null
let cachedConfigKey: string | null = null
let injectableFactory: Auth0ClientFactory = defaultFactory

export function setAuth0ClientFactoryForTests(factory: Auth0ClientFactory | null): void {
  injectableFactory = factory ?? defaultFactory
  resetAuth0ClientCache()
}

export function resetAuth0ClientCache(): void {
  cachedClient = null
  cachedConfigKey = null
}

function configCacheKey(config: Auth0Config): string {
  if (!config.enabled) {
    return "disabled"
  }
  return [
    config.domain,
    config.clientId,
    config.appBaseUrl,
    config.audience,
  ].join("|")
}

export function getAuth0ClientStatus(config: Auth0Config): Auth0ClientStatus {
  if (!config.enabled) {
    return "disabled"
  }
  return "ready"
}

export function createAuth0Client(config: Auth0Config): Auth0Client {
  if (!config.enabled) {
    throw createAuthError("AUTH_DISABLED")
  }

  const key = configCacheKey(config)
  if (cachedClient && cachedConfigKey === key) {
    return cachedClient
  }

  const client = injectableFactory(toAuth0ClientOptions(config))
  cachedClient = client
  cachedConfigKey = key
  return client
}

export function tryCreateAuth0Client(config: Auth0Config): Auth0Client | null {
  if (!config.enabled) {
    return null
  }
  return createAuth0Client(config)
}
