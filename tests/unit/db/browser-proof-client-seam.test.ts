import type { MongoClient } from "mongodb"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  installBrowserProofMongoClient,
  resolveBrowserProofMongoClient,
} from "@/lib/db/browser-proof-client-seam"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("browser proof Mongo client seam", () => {
  it("cannot be installed or resolved in production", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("APP_ENV", "test")

    expect(() => installBrowserProofMongoClient({} as MongoClient)).toThrow(
      /APP_ENV=test/u
    )
    expect(resolveBrowserProofMongoClient()).toBeNull()
  })

  it("is absent from an ordinary development process", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("APP_ENV", "development")

    expect(resolveBrowserProofMongoClient()).toBeNull()
  })

  it("uses only an explicit in-process test installation", () => {
    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("APP_ENV", "test")
    const client = {} as MongoClient
    const uninstall = installBrowserProofMongoClient(client)

    expect(resolveBrowserProofMongoClient()).toBe(client)
    uninstall()
    expect(resolveBrowserProofMongoClient()).toBeNull()
  })

  it("does not treat browser-controlled data as authority", () => {
    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("APP_ENV", "test")
    const request = new Request(
      "http://localhost/?proofMode=true&execute=true",
      {
        headers: { "x-proof-mode": "true", cookie: "execute=true" },
      }
    )

    expect(request.url).toContain("proofMode=true")
    expect(resolveBrowserProofMongoClient()).toBeNull()
  })
})
