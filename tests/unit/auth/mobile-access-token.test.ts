// @vitest-environment node

import {
  exportJWK,
  generateKeyPair,
  generateSecret,
  SignJWT,
  type JWTHeaderParameters,
} from "jose"
import { beforeAll, describe, expect, it, vi } from "vitest"

import {
  MobileAccessTokenError,
  validateMobileAccessToken,
} from "@/lib/auth/mobile-access-token"
import { MobileJwksProvider } from "@/lib/auth/mobile-jwks"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"

const now = new Date("2026-08-12T00:00:00.000Z")
const nowSeconds = Math.floor(now.getTime() / 1000)
const claim = "https://jnbk.sa/claims/connection"
const config: EnabledAuth0Config = {
  enabled: true,
  domain: "tenant.auth0.test",
  issuerBaseUrl: "https://tenant.auth0.test",
  clientId: "web",
  clientSecret: "secret",
  appBaseUrl: "https://jnbk.sa",
  audience: "https://api.jnbk.sa/",
  secret: "s".repeat(32),
  mobileClientId: "native-client",
  tokenClockToleranceSeconds: 30,
  mobileMaxTokenSeconds: 900,
  mobileDeviceSessionIdleSeconds: 300,
  mobileDeviceSessionAbsoluteSeconds: 600,
  mobileMaxActiveSessions: 4,
  loginEnabled: false,
  mobileApiEnabled: true,
  connectionClaimNamespace: claim,
  allowedConnections: ["jnbk-db"],
}

let privateKey: CryptoKey
let publicJwk: Record<string, unknown>

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true })
  privateKey = pair.privateKey
  publicJwk = { ...(await exportJWK(pair.publicKey)), kid: "key-1", alg: "RS256", use: "sig" }
})

async function token(
  overrides: Record<string, unknown> = {},
  header: JWTHeaderParameters = { alg: "RS256", kid: "key-1" }
) {
  const payload = {
    iss: `${config.issuerBaseUrl}/`,
    aud: "https://api.jnbk.sa/",
    sub: "auth0|Opaque/Subject:ABC",
    azp: "native-client",
    scope: "read:self",
    [claim]: "jnbk-db",
    iat: nowSeconds,
    exp: nowSeconds + 300,
    ...overrides,
  }
  return new SignJWT(payload)
    .setProtectedHeader(header)
    .sign(privateKey)
}

function provider(keys: Record<string, unknown>[] = [publicJwk]) {
  return new MobileJwksProvider({
    tokenIssuer: `${config.issuerBaseUrl}/`,
    fetch: vi.fn(async () =>
      Response.json({ keys }, { headers: { "content-type": "application/json" } })
    ),
    now: () => now.getTime(),
  })
}

async function failureKind(value: Promise<unknown>) {
  try {
    await value
    return "none"
  } catch (error) {
    expect(error).toBeInstanceOf(MobileAccessTokenError)
    return (error as MobileAccessTokenError).kind
  }
}

describe("mobile access token", () => {
  it("validates RS256 and preserves an opaque subject exactly", async () => {
    const result = await validateMobileAccessToken(await token(), config, {
      jwks: provider(),
      now,
    })
    expect(result.identity).toMatchObject({
      issuer: "https://tenant.auth0.test",
      subject: "auth0|Opaque/Subject:ABC",
      connection: "jnbk-db",
    })
  })

  it("allows only API audience plus optional /userinfo", async () => {
    await expect(
      validateMobileAccessToken(
        await token({ aud: ["https://api.jnbk.sa/", "/userinfo"] }),
        config,
        { jwks: provider(), now }
      )
    ).resolves.toBeDefined()
    expect(
      await failureKind(
        validateMobileAccessToken(
          await token({ aud: ["https://api.jnbk.sa/", "unexpected"] }),
          config,
          { jwks: provider(), now }
        )
      )
    ).toBe("authentication_invalid")
  })

  it.each([
    [{ iss: "https://tenant.auth0.test" }, "issuer slash mismatch"],
    [{ aud: "https://api.jnbk.sa" }, "wrong audience"],
    [{ azp: "other" }, "wrong azp"],
    [{ azp: undefined, client_id: "native-client" }, "client_id only"],
    [{ sub: "" }, "missing subject"],
    [{ [claim]: "other" }, "unapproved connection"],
    [{ [claim]: ["jnbk-db"] }, "non-string connection"],
    [{ exp: nowSeconds }, "exp not after iat"],
    [{ exp: nowSeconds + 901 }, "excessive lifetime"],
    [{ iat: nowSeconds + 31, exp: nowSeconds + 300 }, "future iat"],
    [{ nbf: nowSeconds + 31 }, "future nbf"],
    [{ exp: nowSeconds - 31, iat: nowSeconds - 300 }, "expired beyond tolerance"],
    [{ exp: undefined }, "missing exp"],
    [{ iat: undefined }, "missing iat"],
    [{ azp: undefined }, "missing azp"],
    [{ azp: 7 }, "non-string azp"],
    [{ azp: ["native-client"] }, "array azp"],
    [{ [claim]: undefined }, "missing connection"],
  ])("rejects %s", async (overrides, _label) => {
    void _label
    expect(
      await failureKind(
        validateMobileAccessToken(await token(overrides), config, {
          jwks: provider(),
          now,
        })
      )
    ).toBe("authentication_invalid")
  })

  it("distinguishes a valid token lacking read:self", async () => {
    expect(
      await failureKind(
        validateMobileAccessToken(await token({ scope: "openid" }), config, {
          jwks: provider(),
          now,
        })
      )
    ).toBe("authorization_denied")
  })

  it("maps a missing scope to authorization denial and malformed scope to invalid", async () => {
    expect(
      await failureKind(
        validateMobileAccessToken(await token({ scope: undefined }), config, {
          jwks: provider(), now,
        })
      )
    ).toBe("authorization_denied")
    expect(
      await failureKind(
        validateMobileAccessToken(await token({ scope: "read:self  openid" }), config, {
          jwks: provider(), now,
        })
      )
    ).toBe("authentication_invalid")
  })

  it("rejects wrong algorithms and signatures", async () => {
    const valid = await token()
    const [, payloadPart, signaturePart] = valid.split(".")
    const wrongAlgorithm = `${Buffer.from(
      JSON.stringify({ alg: "none", kid: "key-1" })
    ).toString("base64url")}.${payloadPart}.${signaturePart}`
    expect(
      await failureKind(
        validateMobileAccessToken(
          wrongAlgorithm,
          config,
          { jwks: provider(), now }
        )
      )
    ).toBe("authentication_invalid")
    const other = await generateKeyPair("RS256")
    const forged = await new SignJWT({
      iss: `${config.issuerBaseUrl}/`, aud: "https://api.jnbk.sa/", sub: "x",
      azp: "native-client", scope: "read:self", [claim]: "jnbk-db",
      iat: nowSeconds, exp: nowSeconds + 300,
    }).setProtectedHeader({ alg: "RS256", kid: "key-1" }).sign(other.privateKey)
    expect(
      await failureKind(validateMobileAccessToken(forged, config, { jwks: provider(), now }))
    ).toBe("authentication_invalid")

    const hsToken = await new SignJWT({ sub: "opaque" })
      .setProtectedHeader({ alg: "HS256", kid: "key-1" })
      .sign(await generateSecret("HS256"))
    expect(
      await failureKind(validateMobileAccessToken(hsToken, config, { jwks: provider(), now }))
    ).toBe("authentication_invalid")
  })

  it("rejects missing and overlong key identifiers", async () => {
    for (const header of [
      { alg: "RS256" },
      { alg: "RS256", kid: "k".repeat(129) },
    ] satisfies JWTHeaderParameters[]) {
      expect(
        await failureKind(
          validateMobileAccessToken(await token({}, header), config, {
            jwks: provider(),
            now,
          })
        )
      ).toBe("authentication_invalid")
    }
  })

  it("accepts the configured clock-tolerance boundary", async () => {
    await expect(
      validateMobileAccessToken(
        await token({
          iat: nowSeconds + 30,
          nbf: nowSeconds + 30,
          exp: nowSeconds + 300,
        }),
        config,
        { jwks: provider(), now }
      )
    ).resolves.toBeDefined()
    await expect(
      validateMobileAccessToken(
        await token({ iat: nowSeconds - 300, exp: nowSeconds - 29 }),
        config,
        { jwks: provider(), now }
      )
    ).resolves.toBeDefined()
  })

  it("binds validation to the exact configured canonical issuer", async () => {
    const customDomainConfig = {
      ...config,
      domain: "login.jnbk.sa",
      issuerBaseUrl: "https://login.jnbk.sa",
    }
    expect(
      await failureKind(
        validateMobileAccessToken(await token(), customDomainConfig, {
          jwks: new MobileJwksProvider({
            tokenIssuer: "https://login.jnbk.sa/",
            fetch: vi.fn(async () => Response.json({ keys: [publicJwk] })),
          }),
          now,
        })
      )
    ).toBe("authentication_invalid")
  })
})

describe("mobile JWKS provider", () => {
  it("coalesces concurrent cold-cache refreshes", async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const fetch = vi.fn(async () => {
      await gate
      return Response.json({ keys: [publicJwk] })
    })
    const jwks = new MobileJwksProvider({
      tokenIssuer: `${config.issuerBaseUrl}/`, fetch,
    })
    const pending = [jwks.getKey("key-1"), jwks.getKey("key-1"), jwks.getKey("key-1")]
    release()
    await expect(Promise.all(pending)).resolves.toHaveLength(3)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it("refreshes once for an unknown kid and supports rotation", async () => {
    const second = await generateKeyPair("RS256", { extractable: true })
    const secondJwk = {
      ...(await exportJWK(second.publicKey)),
      kid: "key-2",
      alg: "RS256",
      use: "sig",
    }
    let calls = 0
    const fetch = vi.fn(async () => {
      calls += 1
      return Response.json({ keys: calls === 1 ? [publicJwk] : [publicJwk, secondJwk] })
    })
    const jwks = new MobileJwksProvider({
      tokenIssuer: `${config.issuerBaseUrl}/`, fetch, now: () => now.getTime(),
    })
    await expect(jwks.getKey("key-1")).resolves.toBeDefined()
    await expect(jwks.getKey("key-2")).resolves.toBeDefined()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("coalesces concurrent requests for the same newly rotated kid", async () => {
    const second = await generateKeyPair("RS256", { extractable: true })
    const secondJwk = {
      ...(await exportJWK(second.publicKey)),
      kid: "key-2",
      alg: "RS256",
      use: "sig",
    }
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let calls = 0
    const fetch = vi.fn(async () => {
      calls += 1
      if (calls === 2) await gate
      return Response.json({ keys: calls === 1 ? [publicJwk] : [publicJwk, secondJwk] })
    })
    const jwks = new MobileJwksProvider({
      tokenIssuer: `${config.issuerBaseUrl}/`, fetch, now: () => now.getTime(),
    })
    await jwks.getKey("key-1")
    const rotated = [jwks.getKey("key-2"), jwks.getKey("key-2")]
    release()
    await expect(Promise.all(rotated)).resolves.toHaveLength(2)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("applies an unknown-kid cooldown without a retry loop", async () => {
    const fetch = vi.fn(async () => Response.json({ keys: [publicJwk] }))
    const jwks = new MobileJwksProvider({
      tokenIssuer: `${config.issuerBaseUrl}/`, fetch, now: () => now.getTime(),
    })
    await jwks.getKey("key-1")
    await expect(jwks.getKey("unknown-1")).rejects.toMatchObject({
      kind: "authentication_invalid",
    })
    await expect(jwks.getKey("unknown-2")).rejects.toMatchObject({
      kind: "authentication_invalid",
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("bounds a response body stall with the total JWKS timeout", async () => {
    vi.useFakeTimers()
    try {
      const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => {
              controller.error(new Error("aborted"))
            })
          },
        })
        return new Response(body, { status: 200 })
      })
      const jwks = new MobileJwksProvider({
        tokenIssuer: `${config.issuerBaseUrl}/`,
        fetch: fetch as typeof globalThis.fetch,
      })
      const pending = jwks.getKey("key-1")
      const rejection = expect(pending).rejects.toMatchObject({
        kind: "dependency_unavailable",
      })
      await vi.advanceTimersByTimeAsync(5_001)
      await rejection
    } finally {
      vi.useRealTimers()
    }
  })

  it("uses manual redirects and rejects a cross-origin response", async () => {
    const response = Response.json({ keys: [publicJwk] })
    Object.defineProperty(response, "url", { value: "https://attacker.test/jwks" })
    const fetch = vi.fn(async () => response)
    const jwks = new MobileJwksProvider({
      tokenIssuer: `${config.issuerBaseUrl}/`, fetch,
    })
    await expect(jwks.getKey("key-1")).rejects.toMatchObject({
      kind: "dependency_unavailable",
    })
    expect(fetch).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({ redirect: "manual" })
    )
  })

  it.each([
    [async () => { throw new Error("network") }, "network"],
    [async () => new Response("not-json", { status: 200 }), "malformed"],
    [async () => Response.json({ keys: Array.from({ length: 11 }, (_, i) => ({ ...publicJwk, kid: `k-${i}` })) }), "too many keys"],
    [async () => new Response("x".repeat(65 * 1024), { status: 200 }), "oversized"],
  ])("sanitizes %s JWKS failure", async (fetchImpl) => {
    const jwks = new MobileJwksProvider({
      tokenIssuer: `${config.issuerBaseUrl}/`,
      fetch: fetchImpl as typeof fetch,
    })
    await expect(jwks.getKey("key-1")).rejects.toMatchObject({
      kind: "dependency_unavailable",
    })
  })
})
