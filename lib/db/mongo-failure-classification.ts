import "server-only"

import { isMongoConfigurationPolicyError } from "@/lib/db/mongo-uri-policy"

export const MONGO_FAILURE_CLASSES = [
  "mongodb_configuration_invalid",
  "mongodb_dns_srv_failed",
  "mongodb_dns_host_failed",
  "mongodb_server_selection_timeout",
  "mongodb_ipv4_connect_failed",
  "mongodb_ipv6_connect_failed",
  "mongodb_tls_failed",
  "mongodb_ip_access_denied",
  "mongodb_auth_failed",
  "mongodb_connection_unknown",
] as const

export type MongoFailureClass = (typeof MONGO_FAILURE_CLASSES)[number]

type ErrorLink = Readonly<{
  name?: string
  code?: unknown
  syscall?: string
  codeName?: string
}>

function readErrorLink(error: unknown): ErrorLink | null {
  if (!error || typeof error !== "object") {
    return null
  }

  const candidate = error as ErrorLink & { cause?: unknown }
  return {
    name: candidate.name,
    code: candidate.code,
    syscall: candidate.syscall,
    codeName: candidate.codeName,
  }
}

export function collectMongoErrorChain(error: unknown): readonly ErrorLink[] {
  const chain: ErrorLink[] = []
  let current: unknown = error
  const seen = new Set<unknown>()

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current)
    const link = readErrorLink(current)
    if (link) {
      chain.push(link)
    }
    current = (current as { cause?: unknown }).cause
  }

  return chain
}

function hasCode(chain: readonly ErrorLink[], code: string): boolean {
  return chain.some((link) => link.code === code)
}

function hasSyscall(chain: readonly ErrorLink[], syscall: string): boolean {
  return chain.some((link) => link.syscall === syscall)
}

function hasName(chain: readonly ErrorLink[], name: string): boolean {
  return chain.some((link) => link.name === name)
}

function hasNumericCode(chain: readonly ErrorLink[], code: number): boolean {
  return chain.some((link) => link.code === code)
}

function hasCodeName(chain: readonly ErrorLink[], codeName: string): boolean {
  return chain.some((link) => link.codeName === codeName)
}

function hasSslErrorCode(chain: readonly ErrorLink[]): boolean {
  return chain.some(
    (link) => typeof link.code === "string" && link.code.startsWith("ERR_SSL")
  )
}

export function classifyMongoFailureClass(error: unknown): MongoFailureClass {
  if (isMongoConfigurationPolicyError(error)) {
    return "mongodb_configuration_invalid"
  }

  const chain = collectMongoErrorChain(error)

  if (
    hasNumericCode(chain, 18) ||
    hasCodeName(chain, "AuthenticationFailed") ||
    hasCodeName(chain, "AuthenticationFailedError")
  ) {
    return "mongodb_auth_failed"
  }

  if (hasNumericCode(chain, 8000) && hasCodeName(chain, "AtlasError")) {
    return "mongodb_ip_access_denied"
  }

  if (hasSyscall(chain, "querySrv")) {
    return "mongodb_dns_srv_failed"
  }

  if (hasSyscall(chain, "getaddrinfo") && hasCode(chain, "ENOTFOUND")) {
    return "mongodb_dns_host_failed"
  }

  if (hasSslErrorCode(chain)) {
    return "mongodb_tls_failed"
  }

  if (hasCode(chain, "EAFNOSUPPORT")) {
    return "mongodb_ipv6_connect_failed"
  }

  if (hasCode(chain, "ENETUNREACH") || hasCode(chain, "ECONNREFUSED")) {
    return "mongodb_ipv4_connect_failed"
  }

  if (
    hasCode(chain, "ETIMEDOUT") ||
    hasName(chain, "MongoTimeoutError") ||
    (hasName(chain, "MongoServerSelectionError") &&
      !hasSyscall(chain, "querySrv") &&
      !hasSyscall(chain, "getaddrinfo") &&
      !hasSslErrorCode(chain))
  ) {
    return "mongodb_server_selection_timeout"
  }

  if (
    hasName(chain, "MongoServerSelectionError") ||
    hasName(chain, "MongoNetworkError") ||
    hasName(chain, "MongoConnectionError") ||
    hasName(chain, "MongoTopologyClosedError")
  ) {
    return "mongodb_connection_unknown"
  }

  return "mongodb_connection_unknown"
}
