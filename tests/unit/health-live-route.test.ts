import { describe, expect, it, vi } from "vitest"

import { GET } from "@/app/health/live/route"
import { assertHealthProjectionSafe } from "@/lib/server/health-contract"

describe("/health/live route", () => {
  it("returns 200 with the canonical live body", async () => {
    const response = await GET()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const body = await response.json()
    expect(body).toEqual({ status: "live" })
  })

  it("response body contains no sensitive fields", async () => {
    const body = await (await GET()).json()
    assertHealthProjectionSafe(body)
    expect(JSON.stringify(body)).not.toMatch(
      /mongodb|secret|password|auth0|token|host|stack|trace|index|provider/i
    )
  })

  it("never calls loadConfig regardless of env state", async () => {
    // Proof of isolation: the live route must succeed even when the entire
    // environment is missing config (MONGODB_URI, JNBK_SESSION_SECRET, etc.).
    // If the route called loadConfig it would throw ConfigValidationError here.
    const saved: Record<string, string | undefined> = {}
    const keysToDelete = [
      "MONGODB_URI",
      "MONGODB_DB_NAME",
      "JNBK_SESSION_SECRET",
      "APP_ORIGIN",
      "NEXT_PUBLIC_APP_URL",
    ]
    for (const key of keysToDelete) {
      saved[key] = process.env[key]
      delete process.env[key]
    }
    try {
      const response = await GET()
      // If loadConfig were called, it would throw and this would not be 200.
      expect(response.status).toBe(200)
    } finally {
      for (const key of keysToDelete) {
        if (saved[key] !== undefined) process.env[key] = saved[key]
      }
    }
  })

  it("returns 200 even when MONGODB_URI is absent from env", async () => {
    const original = process.env.MONGODB_URI
    delete process.env.MONGODB_URI
    try {
      const response = await GET()
      expect(response.status).toBe(200)
    } finally {
      if (original !== undefined) process.env.MONGODB_URI = original
    }
  })
})
