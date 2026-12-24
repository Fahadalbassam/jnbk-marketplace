import { describe, expect, it, vi } from "vitest"

import {
  buildLogoutDiagnosticLogLine,
  classifyLogoutError,
  logLogoutDiagnostic,
} from "@/lib/auth/logout-diagnostic"
import { ConfigValidationError } from "@/lib/config/errors"

describe("logout diagnostics", () => {
  it("classifies configuration failures", () => {
    expect(classifyLogoutError(new ConfigValidationError("bad"))).toBe(
      "logout_config_invalid"
    )
  })

  it("classifies redirect-related SDK failures", () => {
    expect(classifyLogoutError(new Error("invalid redirect target"))).toBe(
      "logout_return_path_invalid"
    )
  })

  it("emits sanitized development log lines without secrets", () => {
    const line = buildLogoutDiagnosticLogLine("logout_sdk_failed")
    expect(line).toContain("jnbk_auth_logout_failed")
    expect(line).not.toMatch(/secret|token|password/i)
  })

  it("logs only in development", () => {
    const original = process.env.APP_ENV
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined)

    try {
      process.env.APP_ENV = "production"
      logLogoutDiagnostic("logout_unknown")
      expect(errorSpy).not.toHaveBeenCalled()

      process.env.APP_ENV = "development"
      logLogoutDiagnostic("logout_unknown")
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      process.env.APP_ENV = original
      errorSpy.mockRestore()
    }
  })
})
