import { describe, expect, it } from "vitest"

import {
  isAuthCallbackRequest,
  isAuthLoginRequest,
  isAuthLogoutRequest,
  prepareLogoutRequest,
} from "@/lib/auth/logout-request"

const appBaseUrl = "http://localhost:3000"

describe("logout request preparation", () => {
  it("detects auth route kinds", () => {
    expect(isAuthLogoutRequest(new Request("http://localhost:3000/auth/logout"))).toBe(true)
    expect(isAuthLoginRequest(new Request("http://localhost:3000/auth/login"))).toBe(true)
    expect(isAuthCallbackRequest(new Request("http://localhost:3000/auth/callback"))).toBe(true)
  })

  it("accepts same-origin relative return paths", () => {
    const prepared = prepareLogoutRequest(
      new Request("http://localhost:3000/auth/logout?returnTo=/dashboard"),
      appBaseUrl
    )
    const url = new URL(prepared.url)

    expect(url.searchParams.get("returnTo")).toBe("http://localhost:3000/dashboard")
  })

  it("rejects external return paths by falling back to the app root", () => {
    const prepared = prepareLogoutRequest(
      new Request("http://localhost:3000/auth/logout?returnTo=https://evil.example"),
      appBaseUrl
    )
    const url = new URL(prepared.url)

    expect(url.searchParams.get("returnTo")).toBe("http://localhost:3000/")
  })

  it("rejects protocol-relative return paths", () => {
    const prepared = prepareLogoutRequest(
      new Request("http://localhost:3000/auth/logout?returnTo=//evil.example"),
      appBaseUrl
    )
    const url = new URL(prepared.url)

    expect(url.searchParams.get("returnTo")).toBe("http://localhost:3000/")
  })

  it("leaves requests without returnTo unchanged", () => {
    const request = new Request("http://localhost:3000/auth/logout")
    expect(prepareLogoutRequest(request, appBaseUrl)).toBe(request)
  })
})
