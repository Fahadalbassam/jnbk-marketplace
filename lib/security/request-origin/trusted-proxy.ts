import "server-only"

import { createHmac } from "node:crypto"
import { isIP } from "node:net"

export type TrustedProxyConfig = Readonly<{
  enabled: boolean
  /** When enabled, requests must present this marker from nginx/Cloudflare. */
  requiredIngressMarker?: string
  /** HMAC key material for network digest derivation. */
  networkKeyMaterial?: string
}>

export type DerivedClientNetwork = Readonly<{
  /** Opaque digest for rate-limit keys; never raw IP in logs. */
  networkDigest: string
  signal: "trusted_proxy" | "direct" | "unknown"
}>

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"])

function digestNetwork(value: string, keyMaterial?: string): string {
  const material = keyMaterial ?? "jnbk-network-v1-dev-only"
  return createHmac("sha256", Buffer.from(material, "utf8"))
    .update("jnbk-network-v1\0", "utf8")
    .update(value, "utf8")
    .digest("hex")
    .slice(0, 32)
}

function normalizeIpCandidate(value: string | null): string | null {
  if (!value) {
    return null
  }
  const trimmed = value.trim()
  if (
    !trimmed ||
    trimmed.length > 64 ||
    trimmed.includes(",") ||
    trimmed.includes("%")
  ) {
    return null
  }
  const version = isIP(trimmed)
  if (version === 4) {
    return trimmed
      .split(".")
      .map((part) => String(Number(part)))
      .join(".")
  }
  if (version === 6) {
    try {
      const hostname = new URL(`http://[${trimmed}]/`).hostname
      return hostname.slice(1, -1).toLowerCase()
    } catch {
      return null
    }
  }
  return null
}

export function deriveClientNetwork(
  headers: Headers,
  config: TrustedProxyConfig
): DerivedClientNetwork {
  const keyMaterial = config.networkKeyMaterial

  if (!config.enabled) {
    return Object.freeze({
      networkDigest: digestNetwork("direct-unknown", keyMaterial),
      signal: "unknown",
    })
  }

  if (config.requiredIngressMarker) {
    const marker = headers.get("x-jnbk-ingress")?.trim()
    if (marker !== config.requiredIngressMarker) {
      return Object.freeze({
        networkDigest: digestNetwork("untrusted-ingress", keyMaterial),
        signal: "unknown",
      })
    }
  }

  const rawCfConnectingIp = headers.get("cf-connecting-ip")
  const cfConnectingIp = normalizeIpCandidate(rawCfConnectingIp)
  if (cfConnectingIp) {
    return Object.freeze({
      networkDigest: digestNetwork(`ip:${cfConnectingIp}`, keyMaterial),
      signal: "trusted_proxy",
    })
  }
  if (rawCfConnectingIp !== null) {
    return Object.freeze({
      networkDigest: digestNetwork("invalid-cf-ip", keyMaterial),
      signal: "unknown",
    })
  }

  const forwardedFor = headers.get("x-forwarded-for")
  if (forwardedFor?.includes(",")) {
    return Object.freeze({
      networkDigest: digestNetwork("ambiguous-xff", keyMaterial),
      signal: "unknown",
    })
  }

  const singleXff = normalizeIpCandidate(forwardedFor)
  if (singleXff && !LOOPBACK.has(singleXff)) {
    return Object.freeze({
      networkDigest: digestNetwork(`ip:${singleXff}`, keyMaterial),
      signal: "trusted_proxy",
    })
  }

  return Object.freeze({
    networkDigest: digestNetwork("direct-unknown", keyMaterial),
    signal: "unknown",
  })
}

export function assertTrustedProxyConfigured(
  config: TrustedProxyConfig,
  appEnv: "development" | "test" | "production"
): boolean {
  if (appEnv === "development" || appEnv === "test") {
    return true
  }

  if (!config.enabled) {
    return false
  }

  const marker = config.requiredIngressMarker?.trim()
  return Boolean(marker && marker.length > 0)
}

export function rejectUntrustedForwardedHost(
  headers: Headers,
  config: TrustedProxyConfig,
  appEnv: "development" | "test" | "production"
): boolean {
  // Development servers may synthesize X-Forwarded-Host from Host. Every
  // caller must still pass both authorities to validateTargetHost afterward.
  if (config.enabled || appEnv !== "production") {
    return false
  }
  const forwardedHost = headers.get("x-forwarded-host")
  return Boolean(forwardedHost && forwardedHost.trim().length > 0)
}
