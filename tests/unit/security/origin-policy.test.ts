import { describe, expect, it } from "vitest"

import {
  parseOriginHeader,
  validateSourceOrigin,
} from "@/lib/security/request-origin/origin-policy"
import { hostHeaderToNormalized } from "@/lib/security/request-origin/normalize-host"
import { validateFetchMetadata } from "@/lib/security/request-origin/fetch-metadata"
import type { RequestSecurityHostConfig } from "@/lib/security/request-origin/trusted-host"

const config: RequestSecurityHostConfig = {
  publicOrigin: "https://jnbk.sa",
  allowedTargetOrigins: [],
  localDevelopmentOrigins: ["http://localhost:3000"],
}

describe("origin policy", () => {
  it("rejects Origin null", () => {
    expect(parseOriginHeader("null")).toEqual({ ok: false, reason: "null" })
  })

  it("rejects missing origin without referer", () => {
    const host = hostHeaderToNormalized("jnbk.sa", "https")!
    expect(
      validateSourceOrigin(null, null, host, config)
    ).toEqual({ ok: false, reason: "missing" })
  })

  it("accepts exact origin match", () => {
    const host = hostHeaderToNormalized("jnbk.sa", "https")!
    expect(
      validateSourceOrigin("https://jnbk.sa", null, host, config)
    ).toEqual({ ok: true, origin: "https://jnbk.sa" })
  })

  it("rejects mismatched host and origin", () => {
    const host = hostHeaderToNormalized("jnbk.sa", "https")!
    expect(
      validateSourceOrigin("https://evil.example", null, host, config)
    ).toEqual({ ok: false, reason: "not_allowlisted" })
  })

  it("rejects cross-site fetch metadata", () => {
    expect(validateFetchMetadata("cross-site")).toEqual({
      ok: false,
      reason: "cross_site_fetch",
    })
  })

  it("allows absent fetch metadata with valid origin", () => {
    expect(validateFetchMetadata(null)).toEqual({ ok: true })
  })
})
