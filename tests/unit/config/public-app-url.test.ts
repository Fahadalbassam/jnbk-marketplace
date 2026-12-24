import { describe, expect, it } from "vitest"

import { loadPublicAppUrl } from "@/lib/config/load-public-app-url"

describe("public metadata origin", () => {
  it("loads the canonical public application URL without full configuration", () => {
    const result = loadPublicAppUrl({
      NEXT_PUBLIC_APP_URL: "https://www.jnbk.sa",
      AUTH0_SECRET: "invalid-and-unrelated",
      MONGODB_URI: "invalid-and-unrelated",
    })

    expect(result).toBeInstanceOf(URL)
    expect(result.toString()).toBe("https://www.jnbk.sa/")
  })

  it.each([
    undefined,
    "",
    "not-a-url",
    "ftp://www.jnbk.sa",
    "https://reviewed-placeholder@www.jnbk.sa",
    "https://www.jnbk.sa/path",
    "https://www.jnbk.sa?source=reviewed-placeholder",
    "https://www.jnbk.sa#fragment",
  ])(
    "rejects an invalid public URL without exposing its value",
    (value) => {
      expect(() =>
        loadPublicAppUrl({ NEXT_PUBLIC_APP_URL: value })
      ).toThrowError("Configuration validation failed for: NEXT_PUBLIC_APP_URL")
    }
  )
})
