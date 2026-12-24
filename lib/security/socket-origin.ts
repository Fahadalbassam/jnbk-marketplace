import "server-only"
import { isIP } from "node:net"
import type { AppConfig } from "@/lib/config/schema"
import {
  assertTrustedProxyConfigured,
  deriveClientNetwork,
  targetHostMatchesOrigin,
  validateTargetHost,
} from "@/lib/security/request-origin"

export function validateSocketOrigin(
  config: AppConfig,
  headers: Headers
): boolean {
  const origin = headers.get("origin")
  const trusted = config.requestSecurity.trustedProxy
  if (
    !origin ||
    !config.socket.allowedOrigins.includes(origin) ||
    !assertTrustedProxyConfigured(trusted, config.runtime.appEnv)
  )
    return false
  if (
    trusted.enabled &&
    trusted.requiredIngressMarker &&
    headers.get("x-jnbk-ingress") !== trusted.requiredIngressMarker
  )
    return false
  if (config.runtime.appEnv === "production") {
    if (
      headers.get("x-forwarded-proto") !== "https" ||
      deriveClientNetwork(headers, trusted).signal !== "trusted_proxy"
    )
      return false
    for (const name of ["cf-connecting-ip", "x-forwarded-for"]) {
      const value = headers.get(name)
      if (value !== null && (value !== value.trim() || !isIP(value)))
        return false
    }
  }
  const scheme =
    new URL(config.runtime.appOrigin).protocol === "https:" ? "https" : "http"
  const host = validateTargetHost(
    headers.get("host"),
    headers.get("x-forwarded-host"),
    scheme,
    {
      ...config.requestSecurity,
      allowedTargetOrigins: [...config.socket.allowedOrigins],
    }
  )
  return host.ok && targetHostMatchesOrigin(host.host, origin)
}
