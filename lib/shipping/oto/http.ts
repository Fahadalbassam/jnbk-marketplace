import "server-only"

import { OTO_SHORT_ADDRESS_RESPONSE_MAX_BYTES } from "@/lib/account/addresses/oto-short-address-contract"
import type { OtoConfig } from "@/lib/shipping/oto/config"
import {
  assertJsonContentType,
  readBoundedResponseText,
} from "@/lib/shipping/oto/bounded-response"
import { otoRuntimeFailure } from "@/lib/shipping/oto/errors"
import {
  createOtoTokenAuthority,
  type OtoTokenAuthority,
} from "@/lib/shipping/oto/token"

export const OTO_ALLOWED_RUNTIME_PATHS = Object.freeze([
  "/rest/v2/getNationalAddressFromShortCode",
] as const)

type OtoRuntimePath = (typeof OTO_ALLOWED_RUNTIME_PATHS)[number]

export type OtoHttpTransport = Readonly<{
  postJsonText(path: OtoRuntimePath, body: unknown): Promise<string>
}>

type OtoHttpDependencies = Readonly<{
  fetchFn?: typeof fetch
  tokenAuthority?: OtoTokenAuthority
  responseMaximumBytes?: number
}>

function classifyHttpStatus(status: number): never {
  if (status === 401 || status === 403) {
    throw otoRuntimeFailure("OTO_AUTHENTICATION_FAILED")
  }
  if (status === 404) throw otoRuntimeFailure("OTO_NOT_FOUND")
  if (status === 408 || status === 504) throw otoRuntimeFailure("OTO_TIMEOUT")
  if (status === 429) throw otoRuntimeFailure("OTO_RATE_LIMITED")
  if (status >= 500 && status <= 599) {
    throw otoRuntimeFailure("OTO_UNAVAILABLE")
  }
  throw otoRuntimeFailure("OTO_CONTRACT_INVALID")
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError"
}

export function createOtoHttpTransport(
  config: OtoConfig,
  dependencies: OtoHttpDependencies = {}
): OtoHttpTransport {
  const fetchFn = dependencies.fetchFn ?? fetch
  const tokenAuthority =
    dependencies.tokenAuthority ?? createOtoTokenAuthority(config, { fetchFn })
  const maximumBytes =
    dependencies.responseMaximumBytes ?? OTO_SHORT_ADDRESS_RESPONSE_MAX_BYTES

  const dispatch = async (
    path: OtoRuntimePath,
    body: unknown,
    authenticationRetried: boolean
  ): Promise<string> => {
    if (!config.enabled) throw otoRuntimeFailure("OTO_DISABLED")
    const accessToken = await tokenAuthority.getAccessToken()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs)
    let response: Response
    try {
      response = await fetchFn(`${config.baseUrl}${path}`, {
        method: "POST",
        headers: Object.freeze({
          accept: "application/json",
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        }),
        body: JSON.stringify(body),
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

    if (response.status === 401 && !authenticationRetried) {
      tokenAuthority.invalidate(accessToken)
      return dispatch(path, body, true)
    }
    if (!response.ok) classifyHttpStatus(response.status)
    assertJsonContentType(response)
    return readBoundedResponseText(response, maximumBytes)
  }

  return Object.freeze({
    async postJsonText(path: OtoRuntimePath, body: unknown): Promise<string> {
      if (!(OTO_ALLOWED_RUNTIME_PATHS as readonly string[]).includes(path)) {
        throw otoRuntimeFailure("OTO_CONFIGURATION_INVALID")
      }
      return dispatch(path, body, false)
    },
  })
}
