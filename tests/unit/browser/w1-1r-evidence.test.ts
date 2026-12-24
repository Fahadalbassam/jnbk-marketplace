import { describe, expect, it } from "vitest"

import {
  DIALOG_FOCUS_TIMEOUT_MS,
  assertExactLocalRedirect,
  formatSafeFocusDiagnostic,
  sanitizeManifest,
  validateManifest,
  validateOutputPath,
} from "../../../scripts/check-w1-1r-evidence.mjs"

const dashboard = Array.from({ length: 8 }, (_, index) => ({
  locale: index < 4 ? "en" : "ar",
  theme: index % 2 === 0 ? "light" : "dark",
  viewport: {
    width: index % 4 < 2 ? 1440 : 390,
    height: index % 4 < 2 ? 900 : 844,
  },
  dialog: { width: 500, height: 300 },
  assertions: {
    langDir: true,
    metadataAbsolute: true,
    dialogRoleTitleDescription: true,
    noAlertDialog: true,
    nativeAuth0Anchor: true,
    focusTrapForwardReverse: true,
    backgroundInert: true,
    noHorizontalOverflow: true,
    interceptedLoginPath: `/auth/login?returnTo=%2F${index < 4 ? "en" : "ar"}%2Fdashboard`,
    consoleErrors: 0,
    unexpectedWarnings: 0,
    hydrationWarnings: 0,
    pageErrors: 0,
    unhandledRejections: 0,
    failedLocalResources: 0,
    unexpectedExternalRequests: 0,
  },
}))

function manifest() {
  return {
    schemaVersion: 1,
    base: "local-only",
    browser: "chromium",
    authProof:
      "guest-only; /auth/login intercepted locally; no provider request allowed",
    dashboard: structuredClone(dashboard),
    shellGeometry: {
      level: "component-contract",
      authenticatedBrowserGeometry: false,
      proof:
        "w-14/w-64 sidebar, h-12 chrome, and min-h-11 controls are present in the reviewed shell source",
    },
    compatibilityRedirects: [
      ["/en/account", "/en/dashboard"],
      ["/en/account/profile", "/en/dashboard/profile"],
      ["/en/account/security", "/en/dashboard/settings/security"],
      ["/en/account/addresses", "/en/dashboard/settings/addresses"],
      ["/en/account/notifications", "/en/dashboard/settings/notifications"],
      ["/en/account/settlement", "/en/dashboard/settings/settlement"],
      ["/ar/account", "/ar/dashboard"],
      ["/ar/account/profile", "/ar/dashboard/profile"],
      ["/ar/account/security", "/ar/dashboard/settings/security"],
      ["/ar/account/addresses", "/ar/dashboard/settings/addresses"],
      ["/ar/account/notifications", "/ar/dashboard/settings/notifications"],
      ["/ar/account/settlement", "/ar/dashboard/settings/settlement"],
    ].map(([source, location]) => ({ source, location, status: 307 })),
    settlement: [
      {
        route: "/en/dashboard/settings/settlement",
        status: 404,
        privateTextAbsent: true,
      },
      {
        route: "/ar/dashboard/settings/settlement",
        status: 404,
        privateTextAbsent: true,
      },
    ],
  }
}

describe("W1.1R browser evidence safety", () => {
  it("bounds focus stabilization and emits structural-only diagnostics", () => {
    expect(DIALOG_FOCUS_TIMEOUT_MS).toBe(1_500)

    const diagnostic = formatSafeFocusDiagnostic({
      tag: "BUTTON",
      role: "button",
      dataSlot: "dialog-close",
      textContent: "private copy",
      href: "/private?value=not-reported",
    })
    expect(diagnostic).toBe(
      "tag=button role=button data-slot=dialog-close"
    )
    expect(diagnostic).not.toContain("private")
    expect(diagnostic).not.toContain("?")

    expect(
      formatSafeFocusDiagnostic({
        tag: "custom-element",
        role: "unreviewed-role",
        dataSlot: "customer-specific-value",
      })
    ).toBe("tag=other role=other data-slot=other")
  })

  it("keeps default and explicit output paths under the ignored evidence root", () => {
    expect(validateOutputPath()).toContain("tmp\\agent-evidence\\w1-1r")
    expect(
      validateOutputPath("tmp/agent-evidence/w1-1r/custom.json")
    ).toContain("custom.json")
    expect(() => validateOutputPath("docs/evidence.json")).toThrow()
    expect(() =>
      validateOutputPath("tmp/agent-evidence/w1-1r/../escape.json")
    ).toThrow()
    expect(() =>
      validateOutputPath("C:/other-root/tmp/agent-evidence/w1-1r/escape.json")
    ).toThrow()
  })

  it("validates and sanitizes the local 2x2x2 manifest", () => {
    const value = manifest()
    expect(validateManifest(value)).toBe(true)
    expect(sanitizeManifest(value)).toMatchObject({
      schemaVersion: 1,
      base: "local-only",
      browser: "chromium",
    })
  })

  it("rejects unknown fields recursively and sensitive canaries", () => {
    expect(() =>
      sanitizeManifest({ ...manifest(), leaked: "secret" })
    ).toThrow()
    expect(() =>
      sanitizeManifest({ ...manifest(), leaked: "https://provider.example" })
    ).toThrow()
    const nestedUnknown = manifest()
    Object.assign(nestedUnknown.dashboard[0].assertions, { leaked: true })
    expect(() => validateManifest(nestedUnknown)).toThrow()

    const foreignLocation = manifest()
    foreignLocation.compatibilityRedirects[0].location =
      "https://foreign.example/en/dashboard"
    expect(() => sanitizeManifest(foreignLocation)).toThrow()

    const credentialPath = manifest()
    Object.assign(credentialPath.dashboard[0].assertions, {
      interceptedLoginPath: `/auth/login?${"to" + "ken"}=not-allowed`,
    })
    expect(() => sanitizeManifest(credentialPath)).toThrow()

    const piiCanary = manifest()
    Object.assign(piiCanary.dashboard[0].dialog, { width: "phone" })
    expect(() => sanitizeManifest(piiCanary)).toThrow()
  })

  it("requires exact local redirect origin, path, and Location contract", () => {
    expect(
      assertExactLocalRedirect("/en/dashboard", "/en/dashboard")
    ).toBe("http://127.0.0.1:3187/en/dashboard")
    expect(() =>
      assertExactLocalRedirect(
        "https://foreign.example/en/dashboard",
        "/en/dashboard"
      )
    ).toThrow()
    expect(() =>
      assertExactLocalRedirect(
        `http://127.0.0.1:3187/en/dashboard?${"to" + "ken"}=not-allowed`,
        "/en/dashboard"
      )
    ).toThrow()
  })
})
