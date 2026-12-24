import "server-only"

import { importJWK, type JWK } from "jose"

const JWKS_TIMEOUT_MS = 5_000
const JWKS_MAX_BYTES = 64 * 1024
const JWKS_MAX_KEYS = 10
const JWKS_FRESH_MS = 10 * 60 * 1_000
const JWKS_UNKNOWN_KID_COOLDOWN_MS = 30 * 1_000
const KID_PATTERN = /^[\x21-\x7E]{1,128}$/

export class MobileJwksError extends Error {
  constructor(readonly kind: "authentication_invalid" | "dependency_unavailable") {
    super("Mobile signing-key validation failed")
    this.name = "MobileJwksError"
  }
}

type CachedJwks = Readonly<{
  keys: ReadonlyMap<string, CryptoKey>
  refreshedAt: number
}>

export type MobileJwksProviderOptions = Readonly<{
  tokenIssuer: string
  fetch?: typeof globalThis.fetch
  now?: () => number
}>

async function readBoundedBody(response: Response): Promise<Uint8Array> {
  const declared = response.headers.get("content-length")
  if (declared !== null) {
    const size = Number(declared)
    if (!Number.isSafeInteger(size) || size < 0 || size > JWKS_MAX_BYTES) {
      throw new MobileJwksError("dependency_unavailable")
    }
  }

  if (!response.body) {
    throw new MobileJwksError("dependency_unavailable")
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const next = await reader.read()
    if (next.done) break
    size += next.value.byteLength
    if (size > JWKS_MAX_BYTES) {
      await reader.cancel()
      throw new MobileJwksError("dependency_unavailable")
    }
    chunks.push(next.value)
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

function jwksEndpoint(tokenIssuer: string): URL {
  const issuer = new URL(tokenIssuer)
  if (
    issuer.protocol !== "https:" ||
    issuer.username ||
    issuer.password ||
    issuer.search ||
    issuer.hash
  ) {
    throw new MobileJwksError("dependency_unavailable")
  }
  const endpoint = new URL(".well-known/jwks.json", issuer)
  if (endpoint.origin !== issuer.origin) {
    throw new MobileJwksError("dependency_unavailable")
  }
  return endpoint
}

export class MobileJwksProvider {
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly now: () => number
  private readonly endpoint: URL
  private cache: CachedJwks | null = null
  private lastUnknownKidRefreshAt = Number.NEGATIVE_INFINITY
  private refreshPromise: Promise<void> | null = null

  constructor(options: MobileJwksProviderOptions) {
    this.fetchImpl = options.fetch ?? globalThis.fetch
    this.now = options.now ?? Date.now
    this.endpoint = jwksEndpoint(options.tokenIssuer)
  }

  async getKey(kid: unknown): Promise<CryptoKey> {
    if (typeof kid !== "string" || !KID_PATTERN.test(kid)) {
      throw new MobileJwksError("authentication_invalid")
    }

    const now = this.now()
    if (this.cache && now - this.cache.refreshedAt <= JWKS_FRESH_MS) {
      const cached = this.cache.keys.get(kid)
      if (cached) return cached
    } else {
      await this.refresh()
      const refreshed = this.cache?.keys.get(kid)
      if (refreshed) return refreshed
    }

    if (this.refreshPromise) {
      await this.refreshPromise
      const concurrentlyRotated = this.cache?.keys.get(kid)
      if (concurrentlyRotated) return concurrentlyRotated
    }
    if (now - this.lastUnknownKidRefreshAt < JWKS_UNKNOWN_KID_COOLDOWN_MS) {
      throw new MobileJwksError("authentication_invalid")
    }
    this.lastUnknownKidRefreshAt = now
    await this.refresh()
    const rotated = this.cache?.keys.get(kid)
    if (!rotated) {
      throw new MobileJwksError("authentication_invalid")
    }
    return rotated
  }

  private async refresh(): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise
    this.refreshPromise = this.refreshUncoalesced()
    try {
      await this.refreshPromise
    } finally {
      this.refreshPromise = null
    }
  }

  private async refreshUncoalesced(): Promise<void> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), JWKS_TIMEOUT_MS)
    let response: Response
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      })
    } catch {
      clearTimeout(timeout)
      throw new MobileJwksError("dependency_unavailable")
    }

    if (!response.ok || response.url && new URL(response.url).origin !== this.endpoint.origin) {
      clearTimeout(timeout)
      throw new MobileJwksError("dependency_unavailable")
    }

    let parsed: unknown
    try {
      const bytes = await readBoundedBody(response)
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
    } catch (error) {
      if (error instanceof MobileJwksError) throw error
      throw new MobileJwksError("dependency_unavailable")
    } finally {
      clearTimeout(timeout)
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray((parsed as { keys?: unknown }).keys) ||
      (parsed as { keys: unknown[] }).keys.length === 0 ||
      (parsed as { keys: unknown[] }).keys.length > JWKS_MAX_KEYS
    ) {
      throw new MobileJwksError("dependency_unavailable")
    }

    const imported = new Map<string, CryptoKey>()
    try {
      for (const candidate of (parsed as { keys: unknown[] }).keys) {
        if (!candidate || typeof candidate !== "object") throw new Error()
        const jwk = candidate as JWK
        if (
          jwk.kty !== "RSA" ||
          typeof jwk.kid !== "string" ||
          !KID_PATTERN.test(jwk.kid) ||
          (jwk.alg !== undefined && jwk.alg !== "RS256") ||
          (jwk.use !== undefined && jwk.use !== "sig") ||
          imported.has(jwk.kid)
        ) {
          throw new Error()
        }
        const key = await importJWK(jwk, "RS256")
        if (!(key instanceof CryptoKey)) throw new Error()
        imported.set(jwk.kid, key)
      }
    } catch {
      throw new MobileJwksError("dependency_unavailable")
    }

    this.cache = Object.freeze({ keys: imported, refreshedAt: this.now() })
  }
}

export const MOBILE_JWKS_LIMITS = Object.freeze({
  timeoutMs: JWKS_TIMEOUT_MS,
  maxBytes: JWKS_MAX_BYTES,
  maxKeys: JWKS_MAX_KEYS,
  freshMs: JWKS_FRESH_MS,
  unknownKidCooldownMs: JWKS_UNKNOWN_KID_COOLDOWN_MS,
})
