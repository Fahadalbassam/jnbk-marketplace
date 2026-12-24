import "server-only"

import { normalizeOtoShortAddressCode } from "@/lib/account/addresses/oto-short-address-contract"
import { loadConfig } from "@/lib/config/load-config"
import { OTO_SANDBOX_BASE_URL, type OtoConfig } from "@/lib/shipping/oto/config"
import { OtoRuntimeError, otoRuntimeFailure } from "@/lib/shipping/oto/errors"
import { createOtoHttpTransport } from "@/lib/shipping/oto/http"
import { resolveOtoShortAddress } from "@/lib/shipping/oto/resolver"
import { createOtoTokenAuthority } from "@/lib/shipping/oto/token"

export const OTO_SANDBOX_PROOF_REFRESH_PATH = "/rest/v2/refreshToken" as const
export const OTO_SANDBOX_PROOF_SHORT_ADDRESS_PATH =
  "/rest/v2/getNationalAddressFromShortCode" as const

export type OtoSandboxProofResolution =
  | "RESOLVED"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "CONTRACT_INVALID"
  | "MISMATCH"

export type OtoSandboxShortAddressProofResult = Readonly<{
  OTO_CONFIG: "VALID_SANDBOX"
  TOKEN_REFRESH: "SUCCESS" | "FAILED"
  SHORT_ADDRESS_INPUT: "VALID"
  RESOLUTION: OtoSandboxProofResolution
  SHORT_ADDRESS_MATCH: "YES" | "NO" | "NOT_AVAILABLE"
  COUNTRY: "SA" | "INVALID" | "NOT_AVAILABLE"
  REGION_PRESENT: "YES" | "NO"
  CITY_PRESENT: "YES" | "NO"
  DISTRICT_PRESENT: "YES" | "NO"
  BUILDING_PRESENT: "YES" | "NO"
  STREET_PRESENT: "YES" | "NO"
  ADDITIONAL_NUMBER_PRESENT: "YES" | "NO"
  POSTAL_CODE_PRESENT: "YES" | "NO"
  FORMATTED_ADDRESS_PRESENT: "YES" | "NO"
  COORDINATES_PRESENT: "YES" | "NO"
  OTO_REFRESH_CALLS: number
  OTO_SHORT_ADDRESS_CALLS: number
  OTO_OTHER_CALLS: number
  RAW_PROVIDER_BODY_OUTPUT: "NO"
  TOKEN_OUTPUT: "NO"
  PII_OUTPUT: "NO"
  PROVIDER_BINDING_PERSISTED: "NO"
}>

export class OtoSandboxProofRefusal extends Error {
  readonly code:
    | "OTO_PROOF_CONFIGURATION_INVALID"
    | "OTO_SHORT_ADDRESS_INPUT_INVALID"
    | "OTO_AUTHENTICATION_FAILED"

  constructor(code: OtoSandboxProofRefusal["code"]) {
    super(code)
    this.name = "OtoSandboxProofRefusal"
    this.code = code
  }
}

export type OtoSandboxProofCallCounts = {
  refresh: number
  shortAddress: number
  other: number
}

type OtoSandboxProofDependencies = Readonly<{
  fetchFn?: typeof fetch
}>

function resolveProofConfig(env: NodeJS.ProcessEnv): OtoConfig {
  if (
    env.APP_ENV !== "development" ||
    env.OTO_MODE !== "sandbox" ||
    env.OTO_BASE_URL !== OTO_SANDBOX_BASE_URL ||
    (env.OTO_ENABLED !== undefined && env.OTO_ENABLED !== "false") ||
    !env.OTO_REFRESH_TOKEN?.trim()
  ) {
    throw new OtoSandboxProofRefusal("OTO_PROOF_CONFIGURATION_INVALID")
  }

  try {
    const config = loadConfig({
      ...env,
      OTO_ENABLED: "true",
      OTO_MODE: "sandbox",
      OTO_BASE_URL: OTO_SANDBOX_BASE_URL,
    }).oto
    if (
      !config.enabled ||
      config.mode !== "sandbox" ||
      config.baseUrl !== OTO_SANDBOX_BASE_URL
    ) {
      throw new OtoSandboxProofRefusal("OTO_PROOF_CONFIGURATION_INVALID")
    }
    return config
  } catch (error) {
    if (error instanceof OtoSandboxProofRefusal) throw error
    throw new OtoSandboxProofRefusal("OTO_PROOF_CONFIGURATION_INVALID")
  }
}

function createProofFetch(
  fetchFn: typeof fetch,
  counts: OtoSandboxProofCallCounts
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    let url: URL
    try {
      url = new URL(String(input))
    } catch {
      counts.other += 1
      throw otoRuntimeFailure("OTO_CONFIGURATION_INVALID")
    }
    const method = init?.method?.toUpperCase()
    if (
      url.origin !== OTO_SANDBOX_BASE_URL ||
      url.search ||
      url.hash ||
      method !== "POST"
    ) {
      counts.other += 1
      throw otoRuntimeFailure("OTO_CONFIGURATION_INVALID")
    }
    if (url.pathname === OTO_SANDBOX_PROOF_REFRESH_PATH) {
      counts.refresh += 1
      if (counts.refresh > 2) {
        throw otoRuntimeFailure("OTO_CONFIGURATION_INVALID")
      }
    } else if (url.pathname === OTO_SANDBOX_PROOF_SHORT_ADDRESS_PATH) {
      counts.shortAddress += 1
      if (counts.shortAddress > 2) {
        throw otoRuntimeFailure("OTO_CONFIGURATION_INVALID")
      }
    } else {
      counts.other += 1
      throw otoRuntimeFailure("OTO_CONFIGURATION_INVALID")
    }
    return fetchFn(input, init)
  }) as typeof fetch
}

function emptyFacts(
  resolution: OtoSandboxProofResolution,
  tokenRefresh: "SUCCESS" | "FAILED",
  counts: OtoSandboxProofCallCounts
): OtoSandboxShortAddressProofResult {
  return Object.freeze({
    OTO_CONFIG: "VALID_SANDBOX",
    TOKEN_REFRESH: tokenRefresh,
    SHORT_ADDRESS_INPUT: "VALID",
    RESOLUTION: resolution,
    SHORT_ADDRESS_MATCH: resolution === "MISMATCH" ? "NO" : "NOT_AVAILABLE",
    COUNTRY: resolution === "CONTRACT_INVALID" ? "INVALID" : "NOT_AVAILABLE",
    REGION_PRESENT: "NO",
    CITY_PRESENT: "NO",
    DISTRICT_PRESENT: "NO",
    BUILDING_PRESENT: "NO",
    STREET_PRESENT: "NO",
    ADDITIONAL_NUMBER_PRESENT: "NO",
    POSTAL_CODE_PRESENT: "NO",
    FORMATTED_ADDRESS_PRESENT: "NO",
    COORDINATES_PRESENT: "NO",
    OTO_REFRESH_CALLS: counts.refresh,
    OTO_SHORT_ADDRESS_CALLS: counts.shortAddress,
    OTO_OTHER_CALLS: counts.other,
    RAW_PROVIDER_BODY_OUTPUT: "NO",
    TOKEN_OUTPUT: "NO",
    PII_OUTPUT: "NO",
    PROVIDER_BINDING_PERSISTED: "NO",
  })
}

function classifyResolutionError(
  error: OtoRuntimeError
): OtoSandboxProofResolution {
  const classifications: Partial<
    Record<OtoRuntimeError["code"], OtoSandboxProofResolution>
  > = {
    OTO_NOT_FOUND: "NOT_FOUND",
    OTO_RATE_LIMITED: "RATE_LIMITED",
    OTO_TIMEOUT: "TIMEOUT",
    OTO_UNAVAILABLE: "UNAVAILABLE",
    OTO_CONTRACT_INVALID: "CONTRACT_INVALID",
    OTO_RESPONSE_TOO_LARGE: "CONTRACT_INVALID",
    OTO_SHORT_ADDRESS_MISMATCH: "MISMATCH",
  }
  return classifications[error.code] ?? "UNAVAILABLE"
}

export async function proveOtoSandboxShortAddress(
  env: NodeJS.ProcessEnv,
  dependencies: OtoSandboxProofDependencies = {}
): Promise<OtoSandboxShortAddressProofResult> {
  const config = resolveProofConfig(env)
  const normalized = normalizeOtoShortAddressCode(
    env.JNBK_DEV_OTO_PROOF_SHORT_ADDRESS ?? ""
  )
  if (!normalized) {
    throw new OtoSandboxProofRefusal("OTO_SHORT_ADDRESS_INPUT_INVALID")
  }

  const counts: OtoSandboxProofCallCounts = {
    refresh: 0,
    shortAddress: 0,
    other: 0,
  }
  const proofFetch = createProofFetch(dependencies.fetchFn ?? fetch, counts)
  const tokenAuthority = createOtoTokenAuthority(config, {
    fetchFn: proofFetch,
  })

  try {
    await tokenAuthority.getAccessToken()
  } catch (error) {
    if (
      error instanceof OtoRuntimeError &&
      error.code === "OTO_AUTHENTICATION_FAILED"
    ) {
      throw new OtoSandboxProofRefusal("OTO_AUTHENTICATION_FAILED")
    }
    return emptyFacts(
      error instanceof OtoRuntimeError
        ? classifyResolutionError(error)
        : "UNAVAILABLE",
      "FAILED",
      counts
    )
  }

  const transport = createOtoHttpTransport(config, {
    fetchFn: proofFetch,
    tokenAuthority,
  })
  try {
    const projection = await resolveOtoShortAddress(normalized, transport)
    return Object.freeze({
      OTO_CONFIG: "VALID_SANDBOX",
      TOKEN_REFRESH: "SUCCESS",
      SHORT_ADDRESS_INPUT: "VALID",
      RESOLUTION: "RESOLVED",
      SHORT_ADDRESS_MATCH: "YES",
      COUNTRY: projection.countryCode === "SA" ? "SA" : "INVALID",
      REGION_PRESENT: projection.region ? "YES" : "NO",
      CITY_PRESENT: projection.city ? "YES" : "NO",
      DISTRICT_PRESENT: projection.district ? "YES" : "NO",
      BUILDING_PRESENT: projection.nationalAddress.buildingNumber
        ? "YES"
        : "NO",
      STREET_PRESENT: projection.nationalAddress.street ? "YES" : "NO",
      ADDITIONAL_NUMBER_PRESENT: projection.nationalAddress.additionalNumber
        ? "YES"
        : "NO",
      POSTAL_CODE_PRESENT: projection.nationalAddress.postalCode ? "YES" : "NO",
      FORMATTED_ADDRESS_PRESENT: projection.nationalAddress.formattedAddress
        ? "YES"
        : "NO",
      COORDINATES_PRESENT: projection.coordinates ? "YES" : "NO",
      OTO_REFRESH_CALLS: counts.refresh,
      OTO_SHORT_ADDRESS_CALLS: counts.shortAddress,
      OTO_OTHER_CALLS: counts.other,
      RAW_PROVIDER_BODY_OUTPUT: "NO",
      TOKEN_OUTPUT: "NO",
      PII_OUTPUT: "NO",
      PROVIDER_BINDING_PERSISTED: "NO",
    })
  } catch (error) {
    if (
      error instanceof OtoRuntimeError &&
      error.code === "OTO_AUTHENTICATION_FAILED"
    ) {
      throw new OtoSandboxProofRefusal("OTO_AUTHENTICATION_FAILED")
    }
    return emptyFacts(
      error instanceof OtoRuntimeError
        ? classifyResolutionError(error)
        : "UNAVAILABLE",
      "SUCCESS",
      counts
    )
  }
}
