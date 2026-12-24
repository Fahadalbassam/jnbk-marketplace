import { describe, expect, it } from "vitest"

import {
  hostHeaderToNormalized,
  normalizeHostname,
  normalizedHostsEqual,
  originToNormalized,
} from "@/lib/security/request-origin/normalize-host"
import {
  validateTargetHost,
  type RequestSecurityHostConfig,
} from "@/lib/security/request-origin/trusted-host"
import {
  assertTrustedProxyConfigured,
  deriveClientNetwork,
  rejectUntrustedForwardedHost,
} from "@/lib/security/request-origin/trusted-proxy"

const baseHostConfig: RequestSecurityHostConfig = {
  publicOrigin: "https://jnbk.sa",
  allowedTargetOrigins: [],
  adminOrigin: "https://admin.jnbk.sa",
  localDevelopmentOrigins: ["http://localhost:3000"],
}

describe("normalizeHostname", () => {
  it("rejects suffix confusion hosts", () => {
    expect(normalizeHostname("jnbk.sa.evil.example")).toBe(
      "jnbk.sa.evil.example"
    )
    expect(normalizeHostname("eviljnbk.sa")).toBe("eviljnbk.sa")
  })

  it("rejects trailing dot ambiguity", () => {
    expect(normalizeHostname("jnbk.sa.")).toBeNull()
  })
})

describe("validateTargetHost", () => {
  it("accepts exact public host", () => {
    const result = validateTargetHost("jnbk.sa", null, "https", baseHostConfig)
    expect(result.ok).toBe(true)
  })

  it.each(["jnbk.sa", "JNBK.SA", "jnbk.sa:443"])(
    "accepts public authority %s",
    (host) => {
      expect(
        validateTargetHost(host, null, "https", baseHostConfig)
      ).toMatchObject({ ok: true })
    }
  )

  it.each([
    "admin.jnbk.sa",
    "ADMIN.JNBK.SA",
    "admin.jnbk.sa:443",
    "ADMIN.JNBK.SA:443",
  ])("accepts exact admin authority %s when required", (host) => {
    const result = validateTargetHost(host, null, "https", baseHostConfig, {
      requireAdminHost: true,
    })
    expect(result).toMatchObject({ ok: true })
    if (result.ok) {
      expect(result.host.hostname).toBe("admin.jnbk.sa")
      expect(result.host.port).toBe(443)
      expect(result.host.hostHeaderValue).toBe("admin.jnbk.sa")
    }
  })

  it("rejects spoofed host", () => {
    const result = validateTargetHost(
      "eviljnbk.sa",
      null,
      "https",
      baseHostConfig
    )
    expect(result).toEqual({ ok: false, reason: "not_allowlisted" })
  })

  it.each([
    "admin.jnbk.sa.evil.example",
    "eviladmin.jnbk.sa",
    "jnbk.sa.evil.example",
    "admin-jnbk.sa",
  ])("rejects suffix-confusion host %s", (host) => {
    expect(
      validateTargetHost(host, null, "https", baseHostConfig, {
        requireAdminHost: true,
      })
    ).toEqual({ ok: false, reason: "not_allowlisted" })
    expect(
      validateTargetHost(host, null, "https", baseHostConfig)
    ).toEqual({ ok: false, reason: "not_allowlisted" })
  })

  it.each(["admin.jnbk.sa.", "jnbk.sa."])(
    "rejects trailing-dot host %s",
    (host) => {
      expect(validateTargetHost(host, null, "https", baseHostConfig)).toEqual({
        ok: false,
        reason: "malformed",
      })
      expect(
        validateTargetHost(host, null, "https", baseHostConfig, {
          requireAdminHost: true,
        })
      ).toEqual({ ok: false, reason: "malformed" })
    }
  )

  it("rejects missing or empty host authority", () => {
    expect(validateTargetHost(null, null, "https", baseHostConfig)).toEqual({
      ok: false,
      reason: "missing",
    })
    expect(validateTargetHost("", null, "https", baseHostConfig)).toEqual({
      ok: false,
      reason: "missing",
    })
    expect(validateTargetHost("   ", null, "https", baseHostConfig)).toEqual({
      ok: false,
      reason: "malformed",
    })
  })

  it("rejects comma-separated host", () => {
    const result = validateTargetHost(
      "jnbk.sa, evil.example",
      null,
      "https",
      baseHostConfig
    )
    expect(result).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects malformed or mismatched forwarded host", () => {
    expect(
      validateTargetHost("jnbk.sa", "evil.example", "https", baseHostConfig)
    ).toEqual({ ok: false, reason: "not_allowlisted" })
    expect(validateTargetHost("jnbk.sa", " ", "https", baseHostConfig)).toEqual(
      { ok: false, reason: "malformed" }
    )
    expect(
      validateTargetHost(
        "jnbk.sa",
        "jnbk.sa, evil.example",
        "https",
        baseHostConfig
      )
    ).toEqual({ ok: false, reason: "comma_separated" })
  })

  it("accepts an equivalent forwarded host", () => {
    expect(
      validateTargetHost("jnbk.sa", "JNBK.SA:443", "https", baseHostConfig)
    ).toMatchObject({ ok: true })
  })

  it("rejects admin host on public routes", () => {
    const result = validateTargetHost(
      "admin.jnbk.sa",
      null,
      "https",
      baseHostConfig
    )
    expect(result).toEqual({ ok: false, reason: "admin_public_confusion" })
  })

  it("accepts only the exact admin host when requireAdminHost is true", () => {
    expect(
      validateTargetHost("admin.jnbk.sa", null, "https", baseHostConfig, {
        requireAdminHost: true,
      })
    ).toMatchObject({ ok: true })

    expect(
      validateTargetHost("jnbk.sa", null, "https", baseHostConfig, {
        requireAdminHost: true,
      })
    ).toEqual({ ok: false, reason: "admin_public_confusion" })
  })

  it("accepts localhost in development config", () => {
    const result = validateTargetHost(
      "localhost:3000",
      null,
      "http",
      baseHostConfig
    )
    expect(result.ok).toBe(true)
  })

  it("follows existing IPv6 host-authority normalization contract", () => {
    const ipv6DevConfig: RequestSecurityHostConfig = {
      ...baseHostConfig,
      localDevelopmentOrigins: ["http://[::1]:3000"],
    }

    // Existing normalizeHostname rejects IPv6 literals, so even an
    // explicitly configured bracketed development origin cannot become a
    // valid target/Admin authority without expanding shared normalization.
    expect(
      validateTargetHost("[::1]:3000", null, "http", ipv6DevConfig)
    ).toEqual({ ok: false, reason: "malformed" })
    expect(
      validateTargetHost("[::1]:3000", null, "http", ipv6DevConfig, {
        requireAdminHost: true,
      })
    ).toEqual({ ok: false, reason: "malformed" })

    expect(
      validateTargetHost("[2001:db8::1]", null, "https", baseHostConfig, {
        requireAdminHost: true,
      })
    ).toEqual({ ok: false, reason: "malformed" })
    expect(
      validateTargetHost("::1", null, "http", ipv6DevConfig)
    ).toEqual({ ok: false, reason: "malformed" })
    expect(
      validateTargetHost("[fe80::1%eth0]", null, "http", ipv6DevConfig)
    ).toEqual({ ok: false, reason: "malformed" })
    expect(
      validateTargetHost("[fe80::1%25eth0]", null, "http", ipv6DevConfig)
    ).toEqual({ ok: false, reason: "malformed" })
  })
})

describe("trusted proxy boundary", () => {
  it("requires ingress marker in production when proxy is enabled", () => {
    expect(
      assertTrustedProxyConfigured(
        { enabled: true, requiredIngressMarker: "nginx" },
        "production"
      )
    ).toBe(true)
    expect(assertTrustedProxyConfigured({ enabled: true }, "production")).toBe(
      false
    )
  })

  it("fails closed in production without proxy config", () => {
    expect(assertTrustedProxyConfigured({ enabled: false }, "production")).toBe(
      false
    )
  })

  it("allows development without proxy", () => {
    expect(
      assertTrustedProxyConfigured({ enabled: false }, "development")
    ).toBe(true)
  })

  it("rejects forwarded host in production when proxy trust is disabled", () => {
    const headers = new Headers({ "x-forwarded-host": "jnbk.sa" })
    expect(
      rejectUntrustedForwardedHost(headers, { enabled: false }, "production")
    ).toBe(true)
  })

  it.each(["development", "test"] as const)(
    "allows direct %s requests to continue to target validation",
    (appEnv) => {
      expect(
        rejectUntrustedForwardedHost(new Headers(), { enabled: false }, appEnv)
      ).toBe(false)
      expect(
        rejectUntrustedForwardedHost(
          new Headers({ "x-forwarded-host": "localhost:3000" }),
          { enabled: false },
          appEnv
        )
      ).toBe(false)
    }
  )

  it("does not trust comma-chained x-forwarded-for", () => {
    const headers = new Headers({
      "x-forwarded-for": "1.1.1.1, 2.2.2.2",
      "x-jnbk-ingress": "nginx",
    })
    const network = deriveClientNetwork(headers, {
      enabled: true,
      requiredIngressMarker: "nginx",
    })
    expect(network.signal).toBe("unknown")
  })

  it("uses cf-connecting-ip only with trusted proxy enabled", () => {
    const headers = new Headers({ "cf-connecting-ip": "203.0.113.10" })
    const trusted = deriveClientNetwork(headers, { enabled: true })
    const untrusted = deriveClientNetwork(headers, { enabled: false })
    expect(trusted.signal).toBe("trusted_proxy")
    expect(untrusted.signal).toBe("unknown")
    expect(trusted.networkDigest).not.toEqual(untrusted.networkDigest)
  })

  it("canonicalizes equivalent trusted IPv6 addresses", () => {
    const expanded = deriveClientNetwork(
      new Headers({ "cf-connecting-ip": "2001:0db8:0:0:0:0:0:1" }),
      { enabled: true, networkKeyMaterial: "network-test-key" }
    )
    const compressed = deriveClientNetwork(
      new Headers({ "cf-connecting-ip": "2001:db8::1" }),
      { enabled: true, networkKeyMaterial: "network-test-key" }
    )
    expect(expanded.signal).toBe("trusted_proxy")
    expect(expanded.networkDigest).toBe(compressed.networkDigest)
  })

  it.each([
    "999.1.1.1",
    "203.0.113.1, 198.51.100.1",
    "fe80::1%eth0",
    "not-an-ip",
  ])("rejects invalid trusted network input %s", (value) => {
    const network = deriveClientNetwork(
      new Headers({ "cf-connecting-ip": value }),
      { enabled: true }
    )
    expect(network.signal).toBe("unknown")
  })

  it("ignores arbitrary x-real-ip input", () => {
    const network = deriveClientNetwork(
      new Headers({ "x-real-ip": "203.0.113.10" }),
      { enabled: true }
    )
    expect(network.signal).toBe("unknown")
  })
})

describe("origin host alignment", () => {
  it("matches equivalent host and origin", () => {
    const host = hostHeaderToNormalized("jnbk.sa", "https")
    const originHost = originToNormalized("https://jnbk.sa")
    expect(host && originHost && normalizedHostsEqual(host, originHost)).toBe(
      true
    )
  })
})
