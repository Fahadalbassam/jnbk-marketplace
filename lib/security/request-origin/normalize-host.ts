import "server-only"

import type { NormalizedHost } from "@/lib/security/request-origin/types"

const DEFAULT_PORTS: Readonly<Record<string, number>> = {
  http: 80,
  https: 443,
}

function isValidHostname(hostname: string): boolean {
  if (hostname.length === 0 || hostname.length > 253) {
    return false
  }
  if (hostname.endsWith(".")) {
    return false
  }
  if (hostname.includes("..")) {
    return false
  }
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(
    hostname
  )
}

export function normalizeHostname(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) {
    return null
  }
  const withoutTrailingDot = trimmed.endsWith(".") ? null : trimmed
  if (!withoutTrailingDot || !isValidHostname(withoutTrailingDot)) {
    return null
  }
  return withoutTrailingDot
}

export function hostHeaderToNormalized(
  hostHeader: string | null,
  scheme: "http" | "https"
): NormalizedHost | null {
  if (hostHeader === null) {
    return null
  }
  const value = hostHeader.trim()
  if (!value || value.includes(",") || value.includes("@")) {
    return null
  }

  let hostnamePart = value
  let portPart: string | undefined

  if (value.startsWith("[")) {
    const closing = value.indexOf("]")
    if (closing === -1) {
      return null
    }
    hostnamePart = value.slice(1, closing)
    const remainder = value.slice(closing + 1)
    if (remainder.startsWith(":")) {
      portPart = remainder.slice(1)
    } else if (remainder.length > 0) {
      return null
    }
  } else {
    const colonCount = (value.match(/:/g) ?? []).length
    if (colonCount === 1) {
      const split = value.split(":")
      hostnamePart = split[0] ?? ""
      portPart = split[1]
    } else if (colonCount > 1) {
      return null
    }
  }

  const hostname = normalizeHostname(hostnamePart)
  if (!hostname) {
    return null
  }

  let port = DEFAULT_PORTS[scheme]
  if (portPart !== undefined) {
    if (!/^\d+$/.test(portPart)) {
      return null
    }
    port = Number.parseInt(portPart, 10)
    if (port < 1 || port > 65535) {
      return null
    }
  }

  const hostHeaderValue =
    port === DEFAULT_PORTS[scheme] ? hostname : `${hostname}:${port}`

  return Object.freeze({
    scheme,
    hostname,
    port,
    hostHeaderValue,
  })
}

export function originToNormalized(origin: string): NormalizedHost | null {
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return null
  }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    return null
  }
  const scheme = url.protocol === "https:" ? "https" : url.protocol === "http:" ? "http" : null
  if (!scheme) {
    return null
  }
  return hostHeaderToNormalized(url.host, scheme)
}

export function normalizedHostsEqual(
  left: NormalizedHost,
  right: NormalizedHost
): boolean {
  return (
    left.scheme === right.scheme &&
    left.hostname === right.hostname &&
    left.port === right.port
  )
}

export function normalizedHostToOrigin(host: NormalizedHost): string {
  const defaultPort = DEFAULT_PORTS[host.scheme]
  const authority =
    host.port === defaultPort ? host.hostname : `${host.hostname}:${host.port}`
  return `${host.scheme}://${authority}`
}
