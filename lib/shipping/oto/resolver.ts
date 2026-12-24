import "server-only"

import {
  normalizeOtoShortAddressCode,
  parseOtoShortAddressRawResponse,
  type OtoShortAddressProjection,
} from "@/lib/account/addresses/oto-short-address-contract"
import { OtoRuntimeError, otoRuntimeFailure } from "@/lib/shipping/oto/errors"
import type { OtoHttpTransport } from "@/lib/shipping/oto/http"

export async function resolveOtoShortAddress(
  normalizedShortAddressCode: string,
  transport: OtoHttpTransport
): Promise<OtoShortAddressProjection> {
  const normalized = normalizeOtoShortAddressCode(normalizedShortAddressCode)
  if (!normalized || normalized !== normalizedShortAddressCode) {
    throw otoRuntimeFailure("OTO_CONTRACT_INVALID")
  }

  let raw: string
  try {
    raw = await transport.postJsonText(
      "/rest/v2/getNationalAddressFromShortCode",
      { shortAddressCode: normalized }
    )
  } catch (error) {
    if (error instanceof OtoRuntimeError) throw error
    throw otoRuntimeFailure("OTO_UNAVAILABLE")
  }

  const result = parseOtoShortAddressRawResponse(raw, normalized)
  if (result.classification === "RESOLVED") return result.value
  const mapped = {
    MALFORMED: "OTO_CONTRACT_INVALID",
    NOT_FOUND: "OTO_NOT_FOUND",
    RATE_LIMITED: "OTO_RATE_LIMITED",
    UNAVAILABLE: "OTO_UNAVAILABLE",
    TIMEOUT: "OTO_TIMEOUT",
    RESPONSE_TOO_LARGE: "OTO_RESPONSE_TOO_LARGE",
    CONTRACT_INVALID: "OTO_CONTRACT_INVALID",
    SHORT_ADDRESS_MISMATCH: "OTO_SHORT_ADDRESS_MISMATCH",
  } as const
  throw otoRuntimeFailure(mapped[result.classification])
}
