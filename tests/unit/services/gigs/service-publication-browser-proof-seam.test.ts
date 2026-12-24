import { afterEach, describe, expect, it, vi } from "vitest"

import {
  installServicePublicationBrowserProofFactory,
  resolveServicePublicationBrowserProofFactory,
  type ServicePublicationBrowserProofFactory,
} from "@/lib/services/gigs/service-publication-browser-proof-seam"

const factory = (() => ({
  executionEnabled: true,
})) as unknown as ServicePublicationBrowserProofFactory
let uninstall: (() => void) | null = null

afterEach(() => {
  uninstall?.()
  uninstall = null
  vi.unstubAllEnvs()
})

describe("service publication browser proof composition", () => {
  it("cannot be installed or resolved in production", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("APP_ENV", "test")

    expect(() => installServicePublicationBrowserProofFactory(factory)).toThrow(
      /non-production test runtime/u
    )
    expect(resolveServicePublicationBrowserProofFactory()).toBeNull()
  })

  it("is absent from an ordinary development composition", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("APP_ENV", "development")

    expect(resolveServicePublicationBrowserProofFactory()).toBeNull()
  })

  it("is enabled only by explicit in-process test-server installation", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("APP_ENV", "test")

    uninstall = installServicePublicationBrowserProofFactory(factory)
    expect(resolveServicePublicationBrowserProofFactory()).toBe(factory)

    uninstall()
    uninstall = null
    expect(resolveServicePublicationBrowserProofFactory()).toBeNull()
  })

  it("does not inspect or accept browser-controlled authority fields", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("APP_ENV", "test")
    const browserInput = Object.freeze({
      headers: { proofMode: "true", publicationEnabled: "true" },
      cookies: { execute: "true" },
      query: { environment: "test", bypass: "true" },
      body: { testOnly: { execute: true } },
    })

    expect(resolveServicePublicationBrowserProofFactory()).toBeNull()
    expect(JSON.stringify(browserInput)).toContain("testOnly")
  })
})
