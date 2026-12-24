import "server-only"

export const OTO_RUNTIME_ERROR_CODES = Object.freeze([
  "OTO_DISABLED",
  "OTO_CONFIGURATION_INVALID",
  "OTO_AUTHENTICATION_FAILED",
  "OTO_RATE_LIMITED",
  "OTO_TIMEOUT",
  "OTO_UNAVAILABLE",
  "OTO_NOT_FOUND",
  "OTO_CONTRACT_INVALID",
  "OTO_RESPONSE_TOO_LARGE",
  "OTO_SHORT_ADDRESS_MISMATCH",
  "OTO_ADDRESS_NOT_FOUND",
  "OTO_ADDRESS_NOT_ELIGIBLE",
  "OTO_VERSION_CONFLICT",
  "OTO_PERSISTENCE_FAILED",
  "OTO_PERSISTENCE_UNCERTAIN",
] as const)

export type OtoRuntimeErrorCode = (typeof OTO_RUNTIME_ERROR_CODES)[number]

const SAFE_MESSAGES: Readonly<Record<OtoRuntimeErrorCode, string>> =
  Object.freeze({
    OTO_DISABLED: "OTO is disabled.",
    OTO_CONFIGURATION_INVALID: "OTO configuration is invalid.",
    OTO_AUTHENTICATION_FAILED: "OTO authentication failed.",
    OTO_RATE_LIMITED: "OTO rate limited the request.",
    OTO_TIMEOUT: "OTO request timed out.",
    OTO_UNAVAILABLE: "OTO is unavailable.",
    OTO_NOT_FOUND: "OTO address was not found.",
    OTO_CONTRACT_INVALID: "OTO returned an invalid response.",
    OTO_RESPONSE_TOO_LARGE: "OTO response exceeded the allowed size.",
    OTO_SHORT_ADDRESS_MISMATCH: "OTO returned a different short address.",
    OTO_ADDRESS_NOT_FOUND: "The address was not found.",
    OTO_ADDRESS_NOT_ELIGIBLE: "The address is not eligible for OTO resolution.",
    OTO_VERSION_CONFLICT: "The address changed during OTO resolution.",
    OTO_PERSISTENCE_FAILED: "OTO resolution could not be persisted.",
    OTO_PERSISTENCE_UNCERTAIN: "OTO resolution persistence is uncertain.",
  })

export class OtoRuntimeError extends Error {
  readonly code: OtoRuntimeErrorCode

  constructor(code: OtoRuntimeErrorCode) {
    super(SAFE_MESSAGES[code])
    this.name = "OtoRuntimeError"
    this.code = code
  }
}

export function otoRuntimeFailure(code: OtoRuntimeErrorCode): OtoRuntimeError {
  return new OtoRuntimeError(code)
}
