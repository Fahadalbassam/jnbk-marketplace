import "server-only"

const MAX_BEARER_TOKEN_BYTES = 16_384
const VISIBLE_ASCII_TOKEN = /^[\x21-\x7E]+$/

export type MobileAuthorizationResult =
  | { ok: true; present: false }
  | { ok: true; present: true; token: string }
  | { ok: false; present: true }

export function parseMobileAuthorizationHeader(
  headers: Headers
): MobileAuthorizationResult {
  const value = headers.get("authorization")
  if (value === null) {
    return { ok: true, present: false }
  }

  if (
    value.includes(",") ||
    !value.startsWith("Bearer ") ||
    value.length <= "Bearer ".length
  ) {
    return { ok: false, present: true }
  }

  const token = value.slice("Bearer ".length)
  if (
    Buffer.byteLength(token, "utf8") > MAX_BEARER_TOKEN_BYTES ||
    !VISIBLE_ASCII_TOKEN.test(token)
  ) {
    return { ok: false, present: true }
  }

  return { ok: true, present: true, token }
}

export { MAX_BEARER_TOKEN_BYTES }
