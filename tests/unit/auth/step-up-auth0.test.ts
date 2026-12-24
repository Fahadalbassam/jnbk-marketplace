import { describe, expect, it } from "vitest"

import {
  assertStepUpActionFamilyFixed,
  buildStepUpAuthorizationUrlResponse,
  encodeStepUpTechnicalReturnTo,
  extractAuthorizationUrlFromSdkResponse,
  isStepUpTechnicalSentinel,
  parseStepUpTechnicalReturnTo,
  preserveSdkSetCookieHeaders,
  STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS,
  STEP_UP_TECHNICAL_ACTION_SEGMENT,
  STEP_UP_TECHNICAL_SENTINEL_PREFIX,
  stepUpTechnicalLocaleToFinalTarget,
} from "@/lib/auth/step-up-auth0"
import { generateStepUpChallengeHandle } from "@/lib/security/step-up/challenge"
import { STEP_UP_CHALLENGE_ACTION_FAMILY } from "@/lib/security/step-up/challenge"

describe("step-up technical sentinel", () => {
  const handle = generateStepUpChallengeHandle()
  const createdAtMs = 1_700_000_000_000

  it("encodes and parses a valid continuation", () => {
    const encoded = encodeStepUpTechnicalReturnTo({
      handle,
      challengeCreatedAtMs: createdAtMs,
      targetLocale: "en",
    })

    expect(encoded).toBe(
      `${STEP_UP_TECHNICAL_SENTINEL_PREFIX}${STEP_UP_TECHNICAL_ACTION_SEGMENT}/${handle}/${createdAtMs}/en`
    )
    expect(isStepUpTechnicalSentinel(encoded)).toBe(true)
    expect(parseStepUpTechnicalReturnTo(encoded)).toEqual({
      ok: true,
      value: {
        handle,
        challengeCreatedAtMs: createdAtMs,
        targetLocale: "en",
      },
    })
  })

  it("maps locales to fixed settlement targets", () => {
    expect(stepUpTechnicalLocaleToFinalTarget("en")).toBe(
      "/en/dashboard/settings/settlement"
    )
    expect(stepUpTechnicalLocaleToFinalTarget("ar")).toBe(
      "/ar/dashboard/settings/settlement"
    )
  })

  it("rejects invalid encode inputs", () => {
    expect(() =>
      encodeStepUpTechnicalReturnTo({
        handle: "bad-handle",
        challengeCreatedAtMs: createdAtMs,
        targetLocale: "en",
      })
    ).toThrow(/handle invalid/)
    expect(() =>
      encodeStepUpTechnicalReturnTo({
        handle,
        challengeCreatedAtMs: -1,
        targetLocale: "en",
      })
    ).toThrow(/timestamp invalid/)
    expect(() =>
      encodeStepUpTechnicalReturnTo({
        handle,
        challengeCreatedAtMs: createdAtMs,
        targetLocale: "fr" as "en",
      })
    ).toThrow(/target locale invalid/)
  })

  it.each([
    ["missing", undefined],
    ["missing", ""],
    ["prefix", "/en/dashboard/settings/settlement"],
    ["prefix", "/auth/login"],
    ["extra_data", `${STEP_UP_TECHNICAL_SENTINEL_PREFIX}a/b/c?x=1`],
    ["extra_data", `${STEP_UP_TECHNICAL_SENTINEL_PREFIX}a/b/c#x`],
    ["extra_data", `${STEP_UP_TECHNICAL_SENTINEL_PREFIX}a\\b`],
    ["segment_count", `${STEP_UP_TECHNICAL_SENTINEL_PREFIX}too/few`],
    ["prefix", `/__jnbk/step-up/v2/${STEP_UP_TECHNICAL_ACTION_SEGMENT}/${handle}/${createdAtMs}/en`],
    ["action", `/__jnbk/step-up/v1/wrong-action/${handle}/${createdAtMs}/en`],
    ["handle", `/__jnbk/step-up/v1/${STEP_UP_TECHNICAL_ACTION_SEGMENT}/bad/${createdAtMs}/en`],
    ["created_at", `/__jnbk/step-up/v1/${STEP_UP_TECHNICAL_ACTION_SEGMENT}/${handle}/not-a-number/en`],
    ["created_at", `/__jnbk/step-up/v1/${STEP_UP_TECHNICAL_ACTION_SEGMENT}/${handle}/-1/en`],
    ["target_locale", `/__jnbk/step-up/v1/${STEP_UP_TECHNICAL_ACTION_SEGMENT}/${handle}/${createdAtMs}/fr`],
  ] as const)("parse fails with reason %s", (reason, value) => {
    const parsed = parseStepUpTechnicalReturnTo(value)
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.reason).toBe(reason)
    }
  })

  it("does not treat product paths as technical sentinels", () => {
    expect(isStepUpTechnicalSentinel("/en/dashboard/settings/settlement")).toBe(
      false
    )
    expect(isStepUpTechnicalSentinel(null)).toBe(false)
  })

  it("fixes the action family to settlement beneficiary write", () => {
    expect(assertStepUpActionFamilyFixed()).toBe(STEP_UP_CHALLENGE_ACTION_FAMILY)
    expect(STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS).toEqual({
      prompt: "login",
      max_age: 0,
    })
  })
})

describe("step-up SDK response helpers", () => {
  it("extracts an https authorization URL from SDK redirect headers", () => {
    const response = new Response(null, {
      status: 302,
      headers: {
        Location: "https://tenant.auth0.com/authorize?client_id=abc&state=xyz",
      },
    })

    expect(
      extractAuthorizationUrlFromSdkResponse(
        response,
        "https://tenant.auth0.com"
      )
    ).toBe(
      "https://tenant.auth0.com/authorize?client_id=abc&state=xyz"
    )
  })

  it.each([
    ["missing location", new Response(null, { status: 302 })],
    [
      "non-http protocol",
      new Response(null, {
        status: 302,
        headers: { Location: "javascript:alert(1)" },
      }),
    ],
    [
      "malformed location",
      new Response(null, {
        status: 302,
        headers: { Location: "not a url" },
      }),
    ],
    [
      "wrong host",
      new Response(null, {
        status: 302,
        headers: { Location: "https://attacker.example/authorize" },
      }),
    ],
    [
      "lookalike subdomain",
      new Response(null, {
        status: 302,
        headers: { Location: "https://tenant.auth0.com.evil/authorize" },
      }),
    ],
    [
      "wrong scheme",
      new Response(null, {
        status: 302,
        headers: { Location: "http://tenant.auth0.com/authorize" },
      }),
    ],
    [
      "wrong endpoint",
      new Response(null, {
        status: 302,
        headers: { Location: "https://tenant.auth0.com/oauth/token" },
      }),
    ],
  ])("returns null when %s", (_label, response) => {
    expect(
      extractAuthorizationUrlFromSdkResponse(
        response,
        "https://tenant.auth0.com"
      )
    ).toBeNull()
  })

  it("rejects userinfo confusion without embedding a credential-shaped URI literal", () => {
    const hostileAuthorizationUrl = new URL(
      "https://tenant.auth0.com/authorize"
    )
    hostileAuthorizationUrl.username = "attacker"

    expect(hostileAuthorizationUrl.username).not.toBe("")
    expect(hostileAuthorizationUrl.password).toBe("")
    expect(hostileAuthorizationUrl.host).toBe("tenant.auth0.com")
    expect(hostileAuthorizationUrl.pathname).toBe("/authorize")
    expect(
      extractAuthorizationUrlFromSdkResponse(
        new Response(null, {
          status: 302,
          headers: { Location: hostileAuthorizationUrl.toString() },
        }),
        "https://tenant.auth0.com"
      )
    ).toBeNull()
  })

  it("preserves every SDK Set-Cookie via getSetCookie when available", () => {
    const source = new Headers()
    const cookies = [
      "auth0_transaction=abc; Path=/; HttpOnly",
      "auth0_state=def; Path=/; HttpOnly",
    ]
    Object.assign(source, {
      getSetCookie: () => cookies,
    })

    const target = new Headers()
    preserveSdkSetCookieHeaders(source, target)

    expect(target.getSetCookie()).toEqual(cookies)
  })

  it("fails closed when exact multi-header Set-Cookie access is unavailable", () => {
    const source = new Headers({
      "set-cookie":
        "auth0_transaction=abc; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/; HttpOnly",
    })
    Object.defineProperty(source, "getSetCookie", { value: undefined })
    const target = new Headers()
    expect(() => preserveSdkSetCookieHeaders(source, target)).toThrow(
      /Exact SDK Set-Cookie access unavailable/
    )
    expect(target.has("Set-Cookie")).toBe(false)
  })

  it("preserves multiple cookies and Expires commas without changing attributes", () => {
    const cookies = [
      "auth0_transaction=abc; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/; HttpOnly; Secure",
      "auth0_state=def; Path=/auth/callback; HttpOnly; SameSite=Lax",
    ]
    const source = new Headers()
    Object.assign(source, { getSetCookie: () => cookies })
    const target = new Headers()

    preserveSdkSetCookieHeaders(source, target)

    expect(target.getSetCookie()).toEqual(cookies)
  })

  it("builds bounded no-store JSON while forwarding SDK cookies", () => {
    const sdkResponse = new Response(null, {
      status: 302,
      headers: {
        Location: "https://tenant.auth0.com/authorize?client_id=abc",
        "set-cookie": "auth0_transaction=abc; Path=/; HttpOnly",
      },
    })
    const authorizationUrl = "https://tenant.auth0.com/authorize?client_id=abc"
    const response = buildStepUpAuthorizationUrlResponse(
      sdkResponse,
      authorizationUrl
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(response.headers.get("Content-Type")).toBe("application/json")
    expect(response.headers.get("Set-Cookie")).toContain("auth0_transaction")
    return expect(response.json()).resolves.toEqual({ authorizationUrl })
  })
})
