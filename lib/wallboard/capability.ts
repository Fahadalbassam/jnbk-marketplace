import "server-only"

import type { RequestSecurityConfig } from "@/lib/config/request-security-schema"
import type { WallboardConfig } from "@/lib/config/wallboard-schema"

export const WALLBOARD_CAPABILITY_HEADER = "x-jnbk-wallboard-capability" as const

function hasTrustedIngressMarker(
  headers: Headers,
  requestSecurity: RequestSecurityConfig
): boolean {
  const marker = requestSecurity.trustedProxy.requiredIngressMarker?.trim()
  if (!requestSecurity.trustedProxy.enabled || !marker) {
    return requestSecurity.trustedProxy.enabled === false
  }

  const presented = headers.get("x-jnbk-ingress")
  return (
    presented !== null &&
    !presented.includes(",") &&
    presented.trim() === marker
  )
}

export function hasWallboardCapability(
  headers: Headers,
  wallboard: WallboardConfig,
  requestSecurity: RequestSecurityConfig
): boolean {
  if (!wallboard.enabled) {
    return false
  }

  const capabilityMarker = wallboard.capabilityMarker?.trim()
  if (!capabilityMarker) {
    return false
  }

  if (!hasTrustedIngressMarker(headers, requestSecurity)) {
    return false
  }

  const presented = headers.get(WALLBOARD_CAPABILITY_HEADER)
  return (
    presented !== null &&
    !presented.includes(",") &&
    presented.trim() === capabilityMarker
  )
}
