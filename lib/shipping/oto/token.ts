import "server-only"

import type { OtoConfig } from "@/lib/shipping/oto/config"
import {
  assertJsonContentType,
  readBoundedResponseText,
} from "@/lib/shipping/oto/bounded-response"
import { OtoRuntimeError, otoRuntimeFailure } from "@/lib/shipping/oto/errors"

export const OTO_TOKEN_RESPONSE_MAX_BYTES = 32 * 1024
export const OTO_TOKEN_CACHE_TTL_MS = 5 * 60 * 1000
export const OTO_TOKEN_CACHE_SKEW_MS = 30 * 1000

export type OtoTokenAuthority = Readonly<{
  getAccessToken(): Promise<string>
  invalidate(accessToken?: string): void
}>

type TokenAuthorityDependencies = Readonly<{
  fetchFn?: typeof fetch
  now?: () => number
}>

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError"
}

export function createOtoTokenAuthority(
  config: OtoConfig,
  dependencies: TokenAuthorityDependencies = {}
): OtoTokenAuthority {
  const fetchFn = dependencies.fetchFn ?? fetch
  const now = dependencies.now ?? Date.now
  let cache: Readonly<{ token: string; expiresAt: number }> | null = null
  let pending: Promise<string> | null = null

  const authenticate = async (): Promise<string> => {
    if (!config.enabled) throw otoRuntimeFailure("OTO_DISABLED")
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs)
    let response: Response
    try {
      response = await fetchFn(`${config.baseUrl}/rest/v2/refreshToken`, {
        method: "POST",
        headers: Object.freeze({
          accept: "application/json",
          "content-type": "application/json",
        }),
        body: JSON.stringify({ refresh_token: config.refreshToken }),
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      })
    } catch (error) {
      throw otoRuntimeFailure(
        controller.signal.aborted || isAbort(error)
          ? "OTO_TIMEOUT"
          : "OTO_UNAVAILABLE"
      )
    } finally {
      clearTimeout(timer)
    }

    if (!response.ok) {
      throw otoRuntimeFailure("OTO_AUTHENTICATION_FAILED")
    }
    try {
      assertJsonContentType(response)
      const raw = await readBoundedResponseText(
        response,
        OTO_TOKEN_RESPONSE_MAX_BYTES
      )
      const parsed = JSON.parse(raw) as unknown
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        typeof (parsed as Record<string, unknown>).access_token !== "string" ||
        !(parsed as Record<string, string>).access_token.trim()
      ) {
        throw otoRuntimeFailure("OTO_AUTHENTICATION_FAILED")
      }
      const token = (parsed as Record<string, string>).access_token.trim()
      cache = Object.freeze({
        token,
        expiresAt: now() + OTO_TOKEN_CACHE_TTL_MS,
      })
      return token
    } catch (error) {
      if (
        error instanceof OtoRuntimeError &&
        error.code === "OTO_RESPONSE_TOO_LARGE"
      ) {
        throw error
      }
      throw otoRuntimeFailure("OTO_AUTHENTICATION_FAILED")
    }
  }

  return Object.freeze({
    async getAccessToken(): Promise<string> {
      if (!config.enabled) throw otoRuntimeFailure("OTO_DISABLED")
      if (cache && now() < cache.expiresAt - OTO_TOKEN_CACHE_SKEW_MS) {
        return cache.token
      }
      if (!pending) {
        pending = authenticate().finally(() => {
          pending = null
        })
      }
      return pending
    },
    invalidate(accessToken?: string): void {
      if (!accessToken || cache?.token === accessToken) cache = null
    },
  })
}
