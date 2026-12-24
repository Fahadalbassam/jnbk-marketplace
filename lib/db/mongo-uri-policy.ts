import "server-only"

import { ConfigValidationError } from "@/lib/config/errors"
import { MongoConfigurationError } from "@/lib/db/errors"

export type MongoAppEnv = "development" | "test" | "production"

const SRV_SCHEME = "mongodb+srv://" as const
const STANDARD_SCHEME = "mongodb://" as const

const LOOPBACK_HOSTNAMES = new Set([
  "localhost",
  "0.0.0.0",
  "127.0.0.1",
  "::1",
])

const TLS_DISABLE_OPTIONS = ["tls", "ssl"] as const
const TLS_BYPASS_OPTIONS = [
  "tlsallowinvalidcertificates",
  "tlsallowinvalidhostnames",
] as const

type ParsedMongoUri = Readonly<{
  scheme: "srv" | "standard"
  hosts: readonly string[]
  options: URLSearchParams
}>

function failPolicy(): never {
  throw new MongoConfigurationError("MongoDB URI policy validation failed")
}

function splitQuery(value: string): readonly [string, string] {
  const queryIndex = value.indexOf("?")
  if (queryIndex < 0) {
    return [value, ""]
  }
  return [value.slice(0, queryIndex), value.slice(queryIndex + 1)]
}

function stripDatabasePath(value: string): string {
  const slashIndex = value.indexOf("/")
  if (slashIndex < 0) {
    return value
  }
  return value.slice(0, slashIndex)
}

function extractAuthority(value: string): string {
  const atIndex = value.lastIndexOf("@")
  const authority = atIndex >= 0 ? value.slice(atIndex + 1) : value
  return stripDatabasePath(authority)
}

function extractHostname(hostPort: string): string {
  const trimmed = hostPort.trim()
  if (!trimmed) {
    return ""
  }

  if (trimmed.startsWith("[")) {
    const closingBracket = trimmed.indexOf("]")
    if (closingBracket < 1) {
      return ""
    }
    return trimmed.slice(1, closingBracket).toLowerCase()
  }

  if (trimmed.includes("::")) {
    const lastColon = trimmed.lastIndexOf(":")
    const maybePort = trimmed.slice(lastColon + 1)
    if (lastColon > 0 && /^\d+$/.test(maybePort)) {
      return trimmed.slice(0, lastColon).toLowerCase()
    }
    return trimmed.toLowerCase()
  }

  const colonCount = (trimmed.match(/:/g) ?? []).length
  if (colonCount > 1) {
    return trimmed.toLowerCase()
  }

  const portSeparator = trimmed.lastIndexOf(":")
  if (portSeparator <= 0) {
    return trimmed.toLowerCase()
  }

  return trimmed.slice(0, portSeparator).toLowerCase()
}

function optionEntries(options: URLSearchParams): readonly (readonly [string, string])[] {
  return [...options.entries()].map(
    ([key, value]) => [key.toLowerCase(), value.trim().toLowerCase()] as const
  )
}

function hasOptionValue(
  options: URLSearchParams,
  keys: readonly string[],
  expected: "true" | "false"
): boolean {
  return optionEntries(options).some(
    ([key, value]) => keys.includes(key) && value === expected
  )
}

function parseHosts(authority: string): readonly string[] {
  if (!authority) {
    return []
  }

  return authority
    .split(",")
    .map((hostPort) => extractHostname(hostPort))
    .filter((host) => host.length > 0)
}

function parseMongoUri(uri: string): ParsedMongoUri | null {
  if (uri.startsWith(SRV_SCHEME)) {
    const remainder = uri.slice(SRV_SCHEME.length)
    const [body, query] = splitQuery(remainder)
    const authority = extractAuthority(body)
    const hosts = parseHosts(authority)
    if (hosts.length !== 1) {
      return null
    }
    return {
      scheme: "srv",
      hosts,
      options: new URLSearchParams(query),
    }
  }

  if (uri.startsWith(STANDARD_SCHEME)) {
    const remainder = uri.slice(STANDARD_SCHEME.length)
    const [body, query] = splitQuery(remainder)
    const authority = extractAuthority(body)
    const hosts = parseHosts(authority)
    if (hosts.length === 0) {
      return null
    }
    return {
      scheme: "standard",
      hosts,
      options: new URLSearchParams(query),
    }
  }

  return null
}

function isLoopbackHost(hostname: string): boolean {
  if (LOOPBACK_HOSTNAMES.has(hostname)) {
    return true
  }

  if (hostname.startsWith("127.")) {
    return true
  }

  return false
}

function readBooleanOption(options: URLSearchParams, key: string): boolean | undefined {
  const entry = optionEntries(options).find(([candidate]) => candidate === key)
  if (!entry) {
    return undefined
  }

  const value = entry[1]
  if (value === "true") {
    return true
  }
  if (value === "false") {
    return false
  }

  return undefined
}

function assertTlsPolicy(options: URLSearchParams, scheme: ParsedMongoUri["scheme"]): void {
  for (const key of TLS_DISABLE_OPTIONS) {
    if (hasOptionValue(options, [key], "false")) {
      failPolicy()
    }
  }

  for (const key of TLS_BYPASS_OPTIONS) {
    if (hasOptionValue(options, [key], "true")) {
      failPolicy()
    }
  }

  if (scheme === "standard") {
    const tlsEnabled = readBooleanOption(options, "tls") === true
    const sslEnabled = readBooleanOption(options, "ssl") === true
    if (!tlsEnabled && !sslEnabled) {
      failPolicy()
    }
  }
}

function assertStandardDevelopmentHosts(hosts: readonly string[]): void {
  for (const host of hosts) {
    if (isLoopbackHost(host)) {
      failPolicy()
    }
  }
}

export function validateMongoUriPolicy(uri: string, appEnv: MongoAppEnv): void {
  const parsed = parseMongoUri(uri)
  if (!parsed) {
    failPolicy()
  }

  if (appEnv === "production") {
    if (parsed.scheme !== "srv") {
      failPolicy()
    }
    assertTlsPolicy(parsed.options, parsed.scheme)
    return
  }

  if (parsed.scheme === "standard") {
    assertStandardDevelopmentHosts(parsed.hosts)
  }

  assertTlsPolicy(parsed.options, parsed.scheme)
}

export function isMongoConfigurationPolicyError(error: unknown): boolean {
  if (error instanceof MongoConfigurationError) {
    return true
  }

  if (error instanceof ConfigValidationError) {
    return error.message.includes("MONGODB_URI")
  }

  return false
}
