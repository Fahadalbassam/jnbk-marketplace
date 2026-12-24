import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

describe("request guard inventory contract", () => {
  it("documents canonical guard modules", () => {
    const inventoryPath = path.join(
      process.cwd(),
      "docs/07-security/request-guard-inventory.md"
    )
    const content = readFileSync(inventoryPath, "utf8")
    expect(content).toContain("api-browser-mutation-guard")
    expect(content).toContain("strict-json-object")
    expect(content).toContain("BROWSER_COOKIE_MUTATION")
    expect(content).toContain("api-mobile-request-guard")
    expect(content).toContain("MOBILE_BEARER_MUTATION")
  })

  it("requires guard source files to exist", () => {
    const files = [
      "lib/api/v1/api-browser-mutation-guard.ts",
      "lib/api/v1/api-mobile-request-guard.ts",
      "lib/api/v1/strict-json-object.ts",
      "lib/api/v1/account-step-up-start-route.ts",
      "lib/api/v1/account-settlement-beneficiary-route.ts",
      "lib/security/csrf/token.ts",
      "lib/security/rate-limit/mongo-adapter.ts",
      "app/api/v1/security/csrf/route.ts",
      "app/api/v1/security/step-up/settlement-beneficiary-write/start/route.ts",
      "app/api/v1/account/settlement-beneficiary/route.ts",
    ]
    for (const file of files) {
      expect(readFileSync(path.join(process.cwd(), file), "utf8").length).toBeGreaterThan(0)
    }
  })

  it("registers settlement beneficiary POST with exact policy bundle", () => {
    const routeSource = readFileSync(
      path.join(
        process.cwd(),
        "lib/api/v1/account-settlement-beneficiary-route.ts"
      ),
      "utf8"
    )
    expect(routeSource).toContain("SETTLEMENT_BENEFICIARY_CREATE_ACTION")
    expect(routeSource).toContain("SETTLEMENT_BENEFICIARY_WRITE_POLICIES")
    expect(routeSource).toContain("runBrowserCookieMutationGuard")
  })
})
