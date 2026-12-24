import "server-only"

import { canonicalLowercaseUuidV4Schema } from "@/lib/contracts/mobile-session-schemas"

export type MobileDeviceSessionHeaderResult =
  | { ok: true; deviceSessionId: string }
  | { ok: false; reason: "missing" | "invalid" }

export function parseMobileDeviceSessionHeader(
  headers: Headers
): MobileDeviceSessionHeaderResult {
  const value = headers.get("x-jnbk-device-session")
  if (value === null) return { ok: false, reason: "missing" }
  if (value.includes(",") || !canonicalLowercaseUuidV4Schema.safeParse(value).success) {
    return { ok: false, reason: "invalid" }
  }
  return { ok: true, deviceSessionId: value }
}
