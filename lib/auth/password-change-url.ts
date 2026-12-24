import "server-only"

import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"

/**
 * Auth0 Universal Login change-password URL for password-capable accounts.
 * @see https://auth0.com/docs/authenticate/login/auth0-universal-login/universal-login-page-templates
 */
export function buildAuth0PasswordChangeUrl(
  config: EnabledAuth0Config
): string {
  const params = new URLSearchParams({ client_id: config.clientId })
  return `https://${config.domain}/u/change-password?${params.toString()}`
}
