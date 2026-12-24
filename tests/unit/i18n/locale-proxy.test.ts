import { NextRequest } from "next/server"
import { describe, expect, it } from "vitest"

import { LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import {
  buildLocaleRequestHeaders,
  handleLocaleProxyRequest,
  shouldBypassLocaleProxy,
} from "@/lib/i18n/locale-proxy"

function createRequest(url: string, headers?: Record<string, string>) {
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    headers,
  })
}

describe("shouldBypassLocaleProxy", () => {
  it("bypasses only the exact Socket.IO transport path", () => {
    expect(shouldBypassLocaleProxy("/socket.io")).toBe(true)
    expect(shouldBypassLocaleProxy("/socket.io/")).toBe(true)
    expect(shouldBypassLocaleProxy("/socket-io-other")).toBe(false)
  })
  it.each(["/api", "/api/", "/api/v1", "/api/v1/me"])(
    "bypasses API paths including exact root %s",
    (pathname) => {
      expect(shouldBypassLocaleProxy(pathname)).toBe(true)
    }
  )

  it.each(["/health/live", "/health/ready"])(
    "bypasses canonical health paths %s",
    (pathname) => {
      expect(shouldBypassLocaleProxy(pathname)).toBe(true)
    }
  )

  it("does not bypass extensionless application routes", () => {
    expect(shouldBypassLocaleProxy("/en")).toBe(false)
    expect(shouldBypassLocaleProxy("/about")).toBe(false)
  })
})

describe("handleLocaleProxyRequest", () => {
  it("redirects / to a supported locale", async () => {
    const response = handleLocaleProxyRequest(
      createRequest("http://localhost:3000/", {
        "accept-language": "en-US,en;q=0.9",
      })
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("http://localhost:3000/en")
  })

  it("redirects / using a valid locale cookie", async () => {
    const response = handleLocaleProxyRequest(
      createRequest("http://localhost:3000/", {
        cookie: "jnbk-locale=ar",
        "accept-language": "en-US,en;q=0.9",
      })
    )

    expect(response.headers.get("location")).toBe("http://localhost:3000/ar")
  })

  it("forwards supported locale routes without redirecting", async () => {
    const response = handleLocaleProxyRequest(
      createRequest("http://localhost:3000/en")
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("location")).toBeNull()
  })

  it("returns 404 for unsupported locale prefixes", async () => {
    const response = handleLocaleProxyRequest(
      createRequest("http://localhost:3000/fr")
    )

    expect(response.status).toBe(404)
  })

  it("does not treat Brand assets as locale routes", async () => {
    expect(shouldBypassLocaleProxy("/Brand/JNBKLoaderLight.gif")).toBe(true)
  })

  it("keeps /en English even with a spoofed locale header", async () => {
    const request = createRequest("http://localhost:3000/en", {
      [LOCALE_REQUEST_HEADER]: "ar",
    })
    const headers = buildLocaleRequestHeaders(request, "en")

    expect(headers.get(LOCALE_REQUEST_HEADER)).toBe("en")
  })

  it("keeps /ar Arabic even with a spoofed locale header", async () => {
    const request = createRequest("http://localhost:3000/ar", {
      [LOCALE_REQUEST_HEADER]: "en",
    })
    const headers = buildLocaleRequestHeaders(request, "ar")

    expect(headers.get(LOCALE_REQUEST_HEADER)).toBe("ar")
  })

  it("redirects / only to supported locales without loops", async () => {
    const response = handleLocaleProxyRequest(
      createRequest("http://localhost:3000/", {
        "accept-language": "en-US,en;q=0.9",
      })
    )

    expect(response.status).toBe(307)
    const location = response.headers.get("location")
    expect(location).toMatch(/\/(en|ar)$/)
    expect(location).not.toBe("http://localhost:3000/")
  })
})
