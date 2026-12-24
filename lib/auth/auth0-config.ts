import "server-only"

import { Auth0Client } from "@auth0/nextjs-auth0/server"

import {
  createAuth0BeforeSessionSavedHook,
  createAuth0OnCallbackHook,
} from "@/lib/auth/auth0-hooks"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"

export type Auth0SdkClientOptions = NonNullable<ConstructorParameters<typeof Auth0Client>[0]>

export function toAuth0ClientOptions(config: EnabledAuth0Config): Auth0SdkClientOptions {
  return {
    domain: config.domain,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    appBaseUrl: config.appBaseUrl,
    secret: config.secret,
    authorizationParameters: {
      audience: config.audience,
    },
    enableAccessTokenEndpoint: false,
    enableConnectAccountEndpoint: false,
    // Minimized sessions strip id tokens; v2 logout is the supported contract here.
    logoutStrategy: "v2",
    includeIdTokenHintInOIDCLogoutUrl: false,
    beforeSessionSaved: createAuth0BeforeSessionSavedHook(config),
    onCallback: createAuth0OnCallbackHook(config),
    routes: {
      login: "/auth/login",
      logout: "/auth/logout",
      callback: "/auth/callback",
      profile: "/auth/profile",
    },
  }
}
