import "server-only"

import type {
  OriginRejectionReason,
  OriginValidationResult,
} from "@/lib/security/request-origin/types"
import {
  isExactAllowlistedOrigin,
  targetHostMatchesOrigin,
  type RequestSecurityHostConfig,
} from "@/lib/security/request-origin/trusted-host"
import type { NormalizedHost } from "@/lib/security/request-origin/types"

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase())
}

export function parseOriginHeader(originHeader: string | null): OriginValidationResult {
  if (originHeader === null) {
    return { ok: false, reason: "missing" }
  }
  const trimmed = originHeader.trim()
  if (trimmed.toLowerCase() === "null") {
    return { ok: false, reason: "null" }
  }
  try {
    const url = new URL(trimmed)
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      return { ok: false, reason: "malformed" }
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, reason: "malformed" }
    }
    return { ok: true, origin: url.origin }
  } catch {
    return { ok: false, reason: "malformed" }
  }
}

export function parseRefererAsOrigin(
  refererHeader: string | null,
  config: RequestSecurityHostConfig
): OriginValidationResult {
  if (!refererHeader) {
    return { ok: false, reason: "missing" }
  }
  let url: URL
  try {
    url = new URL(refererHeader.trim())
  } catch {
    return { ok: false, reason: "malformed" }
  }
  const origin = url.origin
  if (!isExactAllowlistedOrigin(origin, config)) {
    return { ok: false, reason: "not_allowlisted" }
  }
  return { ok: true, origin }
}

export function validateSourceOrigin(
  originHeader: string | null,
  refererHeader: string | null,
  targetHost: NormalizedHost,
  config: RequestSecurityHostConfig
): OriginValidationResult {
  const parsedOrigin = parseOriginHeader(originHeader)
  if (parsedOrigin.ok) {
    if (!isExactAllowlistedOrigin(parsedOrigin.origin, config)) {
      return { ok: false, reason: "not_allowlisted" }
    }
    if (!targetHostMatchesOrigin(targetHost, parsedOrigin.origin)) {
      return { ok: false, reason: "mismatch" }
    }
    return parsedOrigin
  }

  if (parsedOrigin.reason === "missing") {
    const refererFallback = parseRefererAsOrigin(refererHeader, config)
    if (!refererFallback.ok) {
      return refererFallback
    }
    if (!targetHostMatchesOrigin(targetHost, refererFallback.origin)) {
      return { ok: false, reason: "mismatch" }
    }
    return refererFallback
  }

  return parsedOrigin
}

export function originRejectionReasonToCode(
  reason: OriginRejectionReason
): string {
  switch (reason) {
    case "cross_site_fetch":
    case "null":
    case "missing":
    case "malformed":
    case "mismatch":
    case "not_allowlisted":
      return reason
    default:
      return "rejected"
  }
}
