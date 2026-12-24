import "server-only"

import type {
  NormalizedHost,
  TrustedHostValidationResult,
} from "@/lib/security/request-origin/types"
import {
  hostHeaderToNormalized,
  normalizedHostsEqual,
} from "@/lib/security/request-origin/normalize-host"

export type RequestSecurityHostConfig = Readonly<{
  publicOrigin: string
  allowedTargetOrigins: readonly string[]
  adminOrigin?: string
  localDevelopmentOrigins: readonly string[]
}>

function buildAllowedHosts(
  config: RequestSecurityHostConfig
): NormalizedHost[] {
  const origins = [
    config.publicOrigin,
    ...(config.adminOrigin ? [config.adminOrigin] : []),
    ...config.localDevelopmentOrigins,
    ...config.allowedTargetOrigins,
  ]
  const seen = new Set<string>()
  const hosts: NormalizedHost[] = []

  for (const origin of origins) {
    let url: URL
    try {
      url = new URL(origin)
    } catch {
      continue
    }
    const scheme = url.protocol === "https:" ? "https" : "http"
    const host = hostHeaderToNormalized(url.host, scheme)
    if (!host) {
      continue
    }
    const key = `${host.scheme}|${host.hostname}|${host.port}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    hosts.push(host)
  }

  return hosts
}

export function validateTargetHost(
  hostHeader: string | null,
  forwardedHostHeader: string | null,
  scheme: "http" | "https",
  config: RequestSecurityHostConfig,
  options: Readonly<{ requireAdminHost?: boolean }> = {}
): TrustedHostValidationResult {
  if (forwardedHostHeader && forwardedHostHeader.trim().includes(",")) {
    return { ok: false, reason: "comma_separated" }
  }

  const host = hostHeaderToNormalized(hostHeader, scheme)
  if (!host) {
    return { ok: false, reason: hostHeader ? "malformed" : "missing" }
  }

  if (forwardedHostHeader !== null) {
    const forwardedHost = hostHeaderToNormalized(forwardedHostHeader, scheme)
    if (!forwardedHost) {
      return { ok: false, reason: "malformed" }
    }
    if (!normalizedHostsEqual(forwardedHost, host)) {
      return { ok: false, reason: "not_allowlisted" }
    }
  }

  const allowed = buildAllowedHosts(config)
  const matched = allowed.some((candidate) =>
    normalizedHostsEqual(candidate, host)
  )
  if (!matched) {
    return { ok: false, reason: "not_allowlisted" }
  }

  if (options.requireAdminHost) {
    if (!config.adminOrigin) {
      return { ok: false, reason: "admin_public_confusion" }
    }
    let adminUrl: URL
    try {
      adminUrl = new URL(config.adminOrigin)
    } catch {
      return { ok: false, reason: "admin_public_confusion" }
    }
    const adminHost = hostHeaderToNormalized(
      adminUrl.host,
      adminUrl.protocol === "https:" ? "https" : "http"
    )
    if (!adminHost || !normalizedHostsEqual(adminHost, host)) {
      return { ok: false, reason: "admin_public_confusion" }
    }
  } else if (config.adminOrigin) {
    let adminUrl: URL
    try {
      adminUrl = new URL(config.adminOrigin)
    } catch {
      return { ok: true, host }
    }
    const adminHost = hostHeaderToNormalized(
      adminUrl.host,
      adminUrl.protocol === "https:" ? "https" : "http"
    )
    if (adminHost && normalizedHostsEqual(adminHost, host)) {
      return { ok: false, reason: "admin_public_confusion" }
    }
  }

  return { ok: true, host }
}

export function isExactAllowlistedOrigin(
  origin: string,
  config: RequestSecurityHostConfig
): boolean {
  const allowedOrigins = new Set(
    [
      config.publicOrigin,
      ...(config.adminOrigin ? [config.adminOrigin] : []),
      ...config.localDevelopmentOrigins,
      ...config.allowedTargetOrigins,
    ].map((value) => value.trim().toLowerCase())
  )
  return allowedOrigins.has(origin.trim().toLowerCase())
}

export function targetHostMatchesOrigin(
  host: NormalizedHost,
  origin: string
): boolean {
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  const scheme = url.protocol === "https:" ? "https" : "http"
  const originHost = hostHeaderToNormalized(url.host, scheme)
  if (!originHost) {
    return false
  }
  return normalizedHostsEqual(host, originHost)
}
