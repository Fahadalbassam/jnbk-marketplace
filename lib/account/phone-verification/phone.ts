import "server-only"

export const ACCOUNT_PRIMARY_PHONE_PURPOSE = "ACCOUNT_PRIMARY_PHONE" as const

export type PhoneVerificationPurpose =
  typeof ACCOUNT_PRIMARY_PHONE_PURPOSE

export type SaudiPhoneNormalizationResult =
  | Readonly<{ ok: true; canonicalPhone: string }>
  | Readonly<{ ok: false; code: "PHONE_REQUIRED" | "PHONE_INVALID" }>

const CANONICAL_SAUDI_MOBILE = /^\+9665[0-9]{8}$/
const SUPPORTED_SAUDI_INPUT = /^(?:\+9665[0-9]{8}|9665[0-9]{8}|05[0-9]{8}|5[0-9]{8})$/

/**
 * Identity normalization is intentionally ASCII-only and punctuation-free.
 * Formatting conveniences belong in clients; the server never guesses.
 */
export function normalizeSaudiAccountPhone(
  input: unknown
): SaudiPhoneNormalizationResult {
  if (typeof input !== "string" || input.length === 0) {
    return { ok: false, code: "PHONE_REQUIRED" }
  }
  if (!SUPPORTED_SAUDI_INPUT.test(input)) {
    return { ok: false, code: "PHONE_INVALID" }
  }

  const canonicalPhone = input.startsWith("+966")
    ? input
    : input.startsWith("966")
      ? `+${input}`
      : input.startsWith("05")
        ? `+966${input.slice(1)}`
        : `+966${input}`

  return CANONICAL_SAUDI_MOBILE.test(canonicalPhone)
    ? Object.freeze({ ok: true, canonicalPhone })
    : { ok: false, code: "PHONE_INVALID" }
}

export function phoneDigestInput(canonicalPhone: string): string {
  if (!CANONICAL_SAUDI_MOBILE.test(canonicalPhone)) {
    throw new TypeError("Canonical Saudi phone is invalid")
  }
  return `jnbk:account-primary-phone:v1\0${canonicalPhone}`
}

export function maskSaudiAccountPhone(canonicalPhone: string): string {
  if (!CANONICAL_SAUDI_MOBILE.test(canonicalPhone)) {
    throw new TypeError("Canonical Saudi phone is invalid")
  }
  return `+9665****${canonicalPhone.slice(-4)}`
}
