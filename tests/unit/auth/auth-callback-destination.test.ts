import { describe, expect, it } from "vitest"

import { resolveAuthCallbackDestination } from "@/lib/auth/auth-callback-destination"

describe("Auth0 callback destination", () => {
  it.each(["not_started", "in_progress"] as const)(
    "forces %s users to localized onboarding",
    (onboardingState) => {
      expect(
        resolveAuthCallbackDestination({
          returnTo: "https://attacker.example/escape",
          onboardingState,
          defaultLocale: "ar",
        })
      ).toBe("/ar/onboarding")
    }
  )

  it.each([
    [
      "not_started",
      "/ar/dashboard?from=login",
      "en",
      "/ar/onboarding?returnTo=%2Far%2Fdashboard%3Ffrom%3Dlogin",
    ],
    [
      "in_progress",
      "/en/profile#saved",
      "ar",
      "/en/onboarding?returnTo=%2Fen%2Fprofile%23saved",
    ],
  ] as const)(
    "preserves the safe requested locale for %s users",
    (onboardingState, returnTo, defaultLocale, expected) => {
      expect(
        resolveAuthCallbackDestination({
          returnTo,
          onboardingState,
          defaultLocale,
        })
      ).toBe(expected)
    }
  )

  it.each([
    "https://attacker.example/escape",
    "/dashboard",
    "/fr/dashboard",
    "/ar/auth/login",
    "/ar/api/v1/account/profile",
    "/ar/onboarding",
    "/ar/%2e%2e/auth/login",
  ])(
    "uses the durable locale for an unsafe onboarding continuation: %s",
    (returnTo) => {
      expect(
        resolveAuthCallbackDestination({
          returnTo,
          onboardingState: "not_started",
          defaultLocale: "en",
        })
      ).toBe("/en/onboarding")
    }
  )

  it("preserves a safe application continuation for completed users", () => {
    expect(
      resolveAuthCallbackDestination({
        returnTo: "/en/dashboard?from=login#profile",
        onboardingState: "completed",
        defaultLocale: "ar",
      })
    ).toBe("/en/dashboard?from=login#profile")
  })

  it.each([
    undefined,
    "https://attacker.example/escape",
    "//attacker.example/escape",
    "/dashboard",
    "/somewhere?from=login#section",
    "/fr/dashboard",
    "/auth/login",
    "/AUTH/callback",
    "/admin-auth/login",
    "/api/v1/account/profile",
    "/_next/static/chunk.js",
    "/en/auth/login",
    "/ar/api/v1/account/profile",
    "/onboarding",
    "/en/onboarding",
    "/ar/onboarding/step",
    "/en/%2e%2e/auth/login",
    "/%61uth/login",
    "/%2561uth/login",
    "/%25252f%25252fattacker.example/escape",
  ])("falls back from an unsafe or looping continuation: %s", (returnTo) => {
    expect(
      resolveAuthCallbackDestination({
        returnTo,
        onboardingState: "completed",
        defaultLocale: "ar",
      })
    ).toBe("/ar")
  })

  it("does not confuse product paths with technical route segments", () => {
    expect(
      resolveAuthCallbackDestination({
        returnTo: "/en/apiary",
        onboardingState: "completed",
        defaultLocale: "en",
      })
    ).toBe("/en/apiary")
  })

  it("accepts each supported locale root", () => {
    expect(
      resolveAuthCallbackDestination({
        returnTo: "/ar?from=login#account",
        onboardingState: "completed",
        defaultLocale: "en",
      })
    ).toBe("/ar?from=login#account")
  })
})
