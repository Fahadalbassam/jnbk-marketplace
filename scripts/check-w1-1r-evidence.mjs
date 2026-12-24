import { spawn } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { chromium } from "playwright"

const repoRoot = resolve(process.cwd())
const port = 3187
const baseUrl = `http://127.0.0.1:${port}`
const approvedEvidenceRoot = resolve(repoRoot, "tmp/agent-evidence/w1-1r")
const defaultArtifactPath = resolve(
  approvedEvidenceRoot,
  "browser-manifest.json"
)
const localOrigin = new URL(baseUrl).origin
export const DIALOG_FOCUS_TIMEOUT_MS = 1_500
const dialogSelector = '[data-slot="dialog-content"][role="dialog"]'
const safeFocusTags = new Set([
  "a",
  "body",
  "button",
  "div",
  "html",
  "input",
  "select",
  "textarea",
])
const safeFocusRoles = new Set([
  "button",
  "checkbox",
  "combobox",
  "dialog",
  "link",
  "radio",
  "textbox",
])
const safeFocusDataSlots = new Set([
  "button",
  "dialog-close",
  "dialog-content",
  "input",
  "select",
  "textarea",
])
const SAFE_AUTH_PROOF =
  "guest-only; /auth/login intercepted locally; no provider request allowed"
const SAFE_SHELL_PROOF =
  "w-14/w-64 sidebar, h-12 chrome, and min-h-11 controls are present in the reviewed shell source"
const serverOutput = []

const redirects = [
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
]

function fail(message) {
  throw new Error(`W1.1R browser evidence failed: ${message}`)
}

function assert(condition, message) {
  if (!condition) fail(message)
}

function safeFocusToken(value, allowedValues) {
  if (value === null || value === undefined || value === "") return "none"
  const normalized = String(value).toLowerCase()
  return allowedValues.has(normalized) ? normalized : "other"
}

export function formatSafeFocusDiagnostic(snapshot = {}) {
  return [
    `tag=${safeFocusToken(snapshot.tag, safeFocusTags)}`,
    `role=${safeFocusToken(snapshot.role, safeFocusRoles)}`,
    `data-slot=${safeFocusToken(snapshot.dataSlot, safeFocusDataSlots)}`,
  ].join(" ")
}

async function readSafeActiveElement(page) {
  try {
    return await page.evaluate(() => {
      const activeElement = document.activeElement
      if (!(activeElement instanceof Element)) return {}
      return {
        tag: activeElement.tagName,
        role: activeElement.getAttribute("role"),
        dataSlot: activeElement.getAttribute("data-slot"),
      }
    })
  } catch {
    return {}
  }
}

function remainingFocusWait(deadline) {
  return Math.max(1, deadline - Date.now())
}

async function waitForDialogInitialFocus(page, dialog, locale) {
  const deadline = Date.now() + DIALOG_FOCUS_TIMEOUT_MS

  try {
    await dialog.waitFor({
      state: "attached",
      timeout: remainingFocusWait(deadline),
    })
    await dialog.waitFor({
      state: "visible",
      timeout: remainingFocusWait(deadline),
    })

    const openAndStable = await page.waitForFunction(
      (selector) => {
        const node = document.querySelector(selector)
        return (
          node instanceof HTMLElement &&
          node.hasAttribute("data-open") &&
          !node.hasAttribute("data-closed") &&
          !node.hasAttribute("data-starting-style") &&
          !node.hidden &&
          node.getClientRects().length > 0
        )
      },
      dialogSelector,
      {
        polling: "raf",
        timeout: remainingFocusWait(deadline),
      }
    )
    await openAndStable.dispose()

    const focusedInside = await page.waitForFunction(
      (selector) => {
        const node = document.querySelector(selector)
        return (
          node instanceof HTMLElement &&
          node.hasAttribute("data-open") &&
          node.contains(document.activeElement)
        )
      },
      dialogSelector,
      {
        polling: 16,
        timeout: remainingFocusWait(deadline),
      }
    )
    await focusedInside.dispose()
  } catch {
    const diagnostic = formatSafeFocusDiagnostic(
      await readSafeActiveElement(page)
    )
    fail(
      `${locale} initial focus did not stabilize inside dialog within ${DIALOG_FOCUS_TIMEOUT_MS}ms (${diagnostic})`
    )
  }
}

function parseOutputArgument(argv = process.argv.slice(2)) {
  const value = argv.find((argument) => argument.startsWith("--output="))
  return value ? value.slice("--output=".length) : null
}

export function validateOutputPath(candidate) {
  if (candidate !== undefined && candidate !== null) {
    assert(typeof candidate === "string" && candidate.length > 0, "output must be a non-empty path")
    assert(
      !candidate.replaceAll("\\", "/").split("/").includes(".."),
      "output path traversal is not allowed"
    )
  }
  const output = resolve(repoRoot, candidate ?? defaultArtifactPath)
  const relativePath = relative(approvedEvidenceRoot, output)
  assert(
    relativePath === "" ||
      (!relativePath.startsWith("..") && !isAbsolute(relativePath)),
    "output must remain under tmp/agent-evidence/w1-1r"
  )
  assert(output !== approvedEvidenceRoot, "output must be a file path")
  return output
}

function pathOnly(value) {
  const url = new URL(value, baseUrl)
  assert(url.origin === localOrigin, "path value must remain local")
  return `${url.pathname}${url.search}`
}

function assertSafeUrl(value, expectedOrigin, label) {
  assert(typeof value === "string" && value.length > 0, `${label} missing`)
  const url = new URL(value, expectedOrigin)
  assert(url.origin === expectedOrigin, `${label} origin mismatch`)
  assert(
    url.username === "" && url.password === "",
    `${label} contains credentials`
  )
  assert(
    url.search === "" && url.hash === "",
    `${label} contains query or fragment`
  )
  return url.href
}

export function assertExactLocalRedirect(location, destination) {
  const safeLocation = assertSafeUrl(
    location,
    baseUrl,
    "redirect Location"
  )
  assert(
    safeLocation === `${baseUrl}${destination}`,
    "redirect Location does not match the exact local contract"
  )
  return safeLocation
}

async function waitForServer(server) {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      fail(
        `local Next server exited before readiness (${serverOutput.slice(-4).join(" | ")})`
      )
    }
    try {
      const response = await fetch(`${baseUrl}/en/dashboard`)
      if (response.status === 200) return
    } catch {
      // The development server is still compiling or listening.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500))
  }
  fail("local Next server did not become ready")
}

async function assertMetadata(page, locale) {
  const expectedOrigin = baseUrl
  const canonical = await page
    .locator('link[rel="canonical"]')
    .getAttribute("href")
  assertSafeUrl(canonical, expectedOrigin, `${locale} canonical`)
  assert(
    canonical === `${expectedOrigin}/${locale}/dashboard`,
    `${locale} canonical mismatch`
  )

  for (const alternateLocale of ["en", "ar"]) {
    const alternate = await page
      .locator(`link[rel="alternate"][hreflang="${alternateLocale}"]`)
      .getAttribute("href")
    assertSafeUrl(
      alternate,
      expectedOrigin,
      `${locale} ${alternateLocale} alternate`
    )
    assert(
      alternate === `${expectedOrigin}/${alternateLocale}/dashboard`,
      `${locale} ${alternateLocale} alternate mismatch`
    )
  }

  const robots = await page
    .locator('meta[name="robots"]')
    .getAttribute("content")
  assert(
    robots
      ?.toLowerCase()
      .split(",")
      .map((item) => item.trim())
      .sort()
      .join(",") === "nofollow,noindex",
    `${locale} dashboard robots must be exactly noindex,nofollow`
  )
}

function createEvidence() {
  return {
    consoleErrors: [],
    unexpectedWarnings: [],
    hydrationWarnings: [],
    pageErrors: [],
    unhandledRejections: [],
    failedLocalResources: [],
    unexpectedExternalRequests: [],
    interceptedLoginPaths: [],
  }
}

async function installNetworkAndConsoleGuards(context) {
  const evidence = createEvidence()
  const attachedPages = new WeakSet()

  function attachPageDiagnostics(page) {
    if (attachedPages.has(page)) return
    attachedPages.add(page)
    page.on("console", (message) => {
      const text = message.text()
      if (message.type() === "error") evidence.consoleErrors.push("console.error")
      if (message.type() === "warning") {
        evidence.unexpectedWarnings.push("console.warn")
        if (/hydration|server html|client html/i.test(text)) {
          evidence.hydrationWarnings.push("hydration warning")
        }
      }
    })
    page.on("pageerror", () => evidence.pageErrors.push("pageerror"))
  }

  context.on("page", attachPageDiagnostics)
  context.on("weberror", () => evidence.unhandledRejections.push("web error"))
  context.on("requestfailed", (request) => {
    const url = new URL(request.url())
    if (url.origin === localOrigin && !url.pathname.startsWith("/auth/login")) {
      evidence.failedLocalResources.push(pathOnly(request.url()))
    }
  })
  context.on("request", (request) => {
    const url = new URL(request.url())
    if (url.origin !== localOrigin && url.protocol !== "data:") {
      evidence.unexpectedExternalRequests.push("external request")
    }
  })

  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== localOrigin && url.protocol !== "data:") {
      evidence.unexpectedExternalRequests.push("external request")
      await route.abort()
      return
    }
    await route.continue()
  })
  await context.route("**/auth/login*", async (route) => {
    const url = new URL(route.request().url())
    assert(url.origin === localOrigin, "Auth0 login interception left localhost")
    evidence.interceptedLoginPaths.push(pathOnly(route.request().url()))
    await route.fulfill({ status: 204, body: "" })
  })

  for (const page of context.pages()) attachPageDiagnostics(page)
  return evidence
}

function assertEvidenceClean(evidence, label) {
  assert(evidence.consoleErrors.length === 0, `${label} emitted console errors`)
  assert(
    evidence.unexpectedWarnings.length === 0,
    `${label} emitted unexpected console warnings`
  )
  assert(
    evidence.hydrationWarnings.length === 0,
    `${label} emitted hydration warnings`
  )
  assert(evidence.pageErrors.length === 0, `${label} emitted page errors`)
  assert(
    evidence.unhandledRejections.length === 0,
    `${label} emitted unhandled rejections`
  )
  assert(
    evidence.failedLocalResources.length === 0,
    `${label} emitted failed local resources: ${evidence.failedLocalResources.join(",")}`
  )
  assert(
    evidence.unexpectedExternalRequests.length === 0,
    `${label} emitted unexpected external requests`
  )
}

async function assertShellComponentContract() {
  const source = await readFile(
    resolve(
      repoRoot,
      "components/jnbk/dashboard/dashboard-workspace-shell.tsx"
    ),
    "utf8"
  )
  for (const token of [
    'expanded ? "w-64!" : "w-14!"',
    'className="h-12 justify-center',
    'className="fixed inset-x-0 top-0 z-40 hidden h-12',
    'className="min-h-11 gap-3',
  ]) {
    assert(source.includes(token), `shell geometry contract missing ${token}`)
  }
  return {
    level: "component-contract",
    authenticatedBrowserGeometry: false,
    proof: SAFE_SHELL_PROOF,
  }
}

async function assertGuestDashboard(
  page,
  evidence,
  locale,
  width,
  height,
  theme
) {
  const response = await page.goto(`${baseUrl}/${locale}/dashboard`, {
    waitUntil: "networkidle",
  })
  assert(response?.status() === 200, `${locale} dashboard did not return 200`)

  const lang = await page.locator("html").getAttribute("lang")
  const dir = await page.locator("html").getAttribute("dir")
  assert(lang === locale, `${locale} html lang mismatch`)
  assert(dir === (locale === "ar" ? "rtl" : "ltr"), `${locale} dir mismatch`)
  const resolvedTheme = await page.locator("html").evaluate((node) => ({
    dark: node.classList.contains("dark"),
    colorScheme: node.style.colorScheme,
  }))
  assert(
    resolvedTheme.dark === (theme === "dark"),
    `${locale} theme class mismatch`
  )
  assert(resolvedTheme.colorScheme === theme, `${locale} color-scheme mismatch`)
  await assertMetadata(page, locale)

  const dialog = page.getByRole("dialog")
  await waitForDialogInitialFocus(page, dialog, locale)
  assert(
    (await page.locator('[role="alertdialog"]').count()) === 0,
    `${locale} used alertdialog`
  )
  assert(
    (await page.locator("main").count()) === 1,
    `${locale} must have one main`
  )
  assert(
    (await dialog.getByRole("heading").count()) === 1,
    `${locale} dialog title missing`
  )
  assert(
    (await dialog.getByRole("heading").getAttribute("id")) !== null,
    `${locale} title lacks id`
  )
  assert(
    (await dialog.getByRole("paragraph").count()) === 1,
    `${locale} dialog description missing`
  )
  assert(
    (await dialog.getAttribute("aria-labelledby")) !== null,
    `${locale} dialog lacks labelledby`
  )
  assert(
    (await dialog.getAttribute("aria-describedby")) !== null,
    `${locale} dialog lacks describedby`
  )

  const signIn = dialog.locator('a[href^="/auth/login"]')
  assert((await signIn.count()) === 1, `${locale} sign-in must be one anchor`)
  assert(
    (await signIn.evaluate((node) => node.tagName)) === "A",
    `${locale} sign-in is not an anchor`
  )
  assert(
    (await signIn.getAttribute("href")) ===
      `/auth/login?returnTo=%2F${locale}%2Fdashboard`,
    `${locale} sign-in return path mismatch`
  )

  await page.keyboard.press("Tab")
  assert(
    await dialog.evaluate((node) => node.contains(document.activeElement)),
    `${locale} forward tab escaped dialog`
  )
  await page.keyboard.press("Shift+Tab")
  assert(
    await dialog.evaluate((node) => node.contains(document.activeElement)),
    `${locale} reverse tab escaped dialog`
  )

  assert(
    (await page
      .locator('body > [inert], body > [aria-hidden="true"]')
      .count()) > 0,
    `${locale} modal did not isolate background content`
  )
  const dialogBox = await dialog.boundingBox()
  const viewport = page.viewportSize()
  assert(
    Boolean(dialogBox && viewport && dialogBox.x >= 0 && dialogBox.y >= 0),
    `${locale} dialog starts outside viewport`
  )
  assert(
    Boolean(
      dialogBox &&
      viewport &&
      dialogBox.x + dialogBox.width <= viewport.width + 1 &&
      dialogBox.y + dialogBox.height <= viewport.height + 1
    ),
    `${locale} dialog exceeds viewport`
  )
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    ),
    `${locale} has horizontal overflow`
  )

  await signIn.click()
  assert(
    evidence.interceptedLoginPaths.includes(
      `/auth/login?returnTo=%2F${locale}%2Fdashboard`
    ),
    `${locale} login navigation was not intercepted locally`
  )
  assert(
    new URL(page.url()).origin === new URL(baseUrl).origin,
    `${locale} left the local origin after intercepted login`
  )

  assertEvidenceClean(evidence, locale)

  return {
    locale,
    theme,
    viewport: { width, height },
    dialog: {
      width: Math.round(dialogBox.width),
      height: Math.round(dialogBox.height),
    },
    assertions: {
      langDir: true,
      metadataAbsolute: true,
      dialogRoleTitleDescription: true,
      noAlertDialog: true,
      nativeAuth0Anchor: true,
      focusTrapForwardReverse: true,
      backgroundInert: true,
      noHorizontalOverflow: true,
      interceptedLoginPath: `/auth/login?returnTo=%2F${locale}%2Fdashboard`,
      consoleErrors: 0,
      unexpectedWarnings: 0,
      hydrationWarnings: 0,
      pageErrors: 0,
      unhandledRejections: 0,
      failedLocalResources: 0,
      unexpectedExternalRequests: 0,
    },
  }
}

async function assertDismissal(baseContext, locale, mode, theme) {
  const page = await baseContext.newPage()
  await page.goto(`${baseUrl}/${locale}/dashboard`, {
    waitUntil: "networkidle",
  })
  if (mode === "escape") {
    await page.keyboard.press("Escape")
  } else if (mode === "back") {
    await page.getByRole("button", { name: /back|العودة/i }).click()
  } else {
    await page
      .locator('[data-slot="dialog-overlay"]')
      .click({ position: { x: 2, y: 2 } })
  }
  await page.waitForURL(`${baseUrl}/${locale}`)
  assert(
    new URL(page.url()).origin === new URL(baseUrl).origin,
    `${locale} ${theme} ${mode} left local origin`
  )
  await page.close()
}

async function assertRedirects(request) {
  const results = []
  for (const [source, destination] of redirects) {
    const sourceUrl = `${baseUrl}${source}`
    assert(new URL(sourceUrl).origin === localOrigin, "redirect source left localhost")
    const response = await request.get(sourceUrl, {
      maxRedirects: 0,
    })
    const location = response.headers().location
    assert(response.status() === 307, `${source} did not return 307`)
    assert(response.url() === sourceUrl, `${source} response origin/path mismatch`)
    assertExactLocalRedirect(location, destination)
    results.push({ source, status: 307, location: destination })
  }
  return results
}

async function assertSettlement404(request) {
  const results = []
  for (const locale of ["en", "ar"]) {
    const route = `/${locale}/dashboard/settings/settlement`
    const routeUrl = `${baseUrl}${route}`
    assert(new URL(routeUrl).origin === localOrigin, "settlement request left localhost")
    const response = await request.get(routeUrl, { maxRedirects: 0 })
    const body = (await response.text()).toLowerCase()
    assert(response.status() === 404, `${route} must be 404`)
    assert(response.url() === routeUrl, `${route} response origin/path mismatch`)
    assert(
      !/iban|beneficiary|account secret/.test(body),
      `${route} leaked private route text`
    )
    results.push({ route, status: 404, privateTextAbsent: true })
  }
  return results
}

function assertObject(value, label, keys) {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label} must be an object`
  )
  const actualKeys = Object.keys(value).sort()
  const expectedKeys = [...keys].sort()
  assert(
    JSON.stringify(actualKeys) === JSON.stringify(expectedKeys),
    `${label} contains unknown or missing fields`
  )
  return value
}

function assertString(value, label) {
  assert(typeof value === "string" && value.length > 0, `${label} must be a string`)
  return value
}

function assertBoolean(value, label) {
  assert(typeof value === "boolean", `${label} must be boolean`)
  return value
}

function assertInteger(value, label, min, max) {
  assert(
    Number.isInteger(value) && value >= min && value <= max,
    `${label} must be a safe integer`
  )
  return value
}

function assertSafePath(value, label) {
  assertString(value, label)
  assert(
    value.startsWith("/") &&
      !value.includes("\\") &&
      !value.includes("?") &&
      !value.includes("#") &&
      !value.includes("://") &&
      !value.includes("//") &&
      !value.split("/").includes("..") &&
      !value.split("/").includes("."),
    `${label} must be a safe local path`
  )
  assert(
    /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/.test(value),
    `${label} contains unsafe path characters`
  )
  return value
}

function assertSafeLoginPath(value, label) {
  assert(
    value === "/auth/login?returnTo=%2Fen%2Fdashboard" ||
      value === "/auth/login?returnTo=%2Far%2Fdashboard",
    `${label} must be the reviewed local login path`
  )
  return value
}

function normalizeDashboardEntry(entry, index) {
  const value = assertObject(entry, `dashboard[${index}]`, [
    "assertions",
    "dialog",
    "locale",
    "theme",
    "viewport",
  ])
  assert(
    value.locale === "en" || value.locale === "ar",
    `dashboard[${index}].locale is not reviewed`
  )
  assert(
    value.theme === "light" || value.theme === "dark",
    `dashboard[${index}].theme is not reviewed`
  )
  const viewport = assertObject(value.viewport, `dashboard[${index}].viewport`, [
    "height",
    "width",
  ])
  const dialog = assertObject(value.dialog, `dashboard[${index}].dialog`, [
    "height",
    "width",
  ])
  const assertions = assertObject(
    value.assertions,
    `dashboard[${index}].assertions`,
    [
      "backgroundInert",
      "consoleErrors",
      "dialogRoleTitleDescription",
      "failedLocalResources",
      "focusTrapForwardReverse",
      "hydrationWarnings",
      "interceptedLoginPath",
      "langDir",
      "metadataAbsolute",
      "nativeAuth0Anchor",
      "noAlertDialog",
      "noHorizontalOverflow",
      "pageErrors",
      "unexpectedExternalRequests",
      "unexpectedWarnings",
      "unhandledRejections",
    ]
  )

  assertInteger(viewport.width, `dashboard[${index}].viewport.width`, 320, 4096)
  assertInteger(viewport.height, `dashboard[${index}].viewport.height`, 480, 4096)
  assertInteger(dialog.width, `dashboard[${index}].dialog.width`, 0, 4096)
  assertInteger(dialog.height, `dashboard[${index}].dialog.height`, 0, 4096)
  for (const key of [
    "backgroundInert",
    "dialogRoleTitleDescription",
    "focusTrapForwardReverse",
    "langDir",
    "metadataAbsolute",
    "nativeAuth0Anchor",
    "noAlertDialog",
    "noHorizontalOverflow",
  ]) {
    assertBoolean(assertions[key], `dashboard[${index}].assertions.${key}`)
  }
  assertSafeLoginPath(
    assertions.interceptedLoginPath,
    `dashboard[${index}].assertions.interceptedLoginPath`
  )
  for (const key of [
    "consoleErrors",
    "failedLocalResources",
    "hydrationWarnings",
    "pageErrors",
    "unexpectedExternalRequests",
    "unexpectedWarnings",
    "unhandledRejections",
  ]) {
    assertInteger(assertions[key], `dashboard[${index}].assertions.${key}`, 0, 1000)
  }

  return {
    locale: value.locale,
    theme: value.theme,
    viewport: { width: viewport.width, height: viewport.height },
    dialog: { width: dialog.width, height: dialog.height },
    assertions: { ...assertions },
  }
}

function normalizeManifest(manifest) {
  const value = assertObject(manifest, "manifest", [
    "authProof",
    "base",
    "browser",
    "compatibilityRedirects",
    "dashboard",
    "schemaVersion",
    "settlement",
    "shellGeometry",
  ])
  assert(value.schemaVersion === 1, "manifest schema version missing")
  assert(value.base === "local-only", "manifest is not local-only")
  assert(value.browser === "chromium", "manifest browser is not reviewed")
  assert(value.authProof === SAFE_AUTH_PROOF, "manifest auth proof is not safe")

  assert(
    Array.isArray(value.dashboard) && value.dashboard.length === 8,
    "manifest is not the 2x2x2 matrix"
  )
  const dashboard = value.dashboard.map(normalizeDashboardEntry)

  const shellGeometry = assertObject(value.shellGeometry, "shellGeometry", [
    "authenticatedBrowserGeometry",
    "level",
    "proof",
  ])
  assert(shellGeometry.level === "component-contract", "shell geometry level is not reviewed")
  assertBoolean(shellGeometry.authenticatedBrowserGeometry, "shell geometry browser proof")
  assert(
    shellGeometry.authenticatedBrowserGeometry === false,
    "authenticated geometry cannot be claimed as browser proof"
  )
  assert(shellGeometry.proof === SAFE_SHELL_PROOF, "shell geometry proof is not safe")

  assert(
    Array.isArray(value.compatibilityRedirects) &&
      value.compatibilityRedirects.length === redirects.length,
    "manifest does not contain all redirects"
  )
  const compatibilityRedirects = value.compatibilityRedirects.map((entry, index) => {
    const redirect = assertObject(entry, `compatibilityRedirects[${index}]`, [
      "location",
      "source",
      "status",
    ])
    const expected = redirects.find(([source]) => source === redirect.source)
    assert(expected, `compatibilityRedirects[${index}] source is not reviewed`)
    assertSafePath(redirect.source, `compatibilityRedirects[${index}].source`)
    assertSafePath(redirect.location, `compatibilityRedirects[${index}].location`)
    assert(redirect.location === expected[1], `compatibilityRedirects[${index}] location mismatch`)
    assertInteger(redirect.status, `compatibilityRedirects[${index}].status`, 300, 399)
    assert(redirect.status === 307, `compatibilityRedirects[${index}] status mismatch`)
    return {
      source: redirect.source,
      status: redirect.status,
      location: redirect.location,
    }
  })

  assert(
    Array.isArray(value.settlement) && value.settlement.length === 2,
    "manifest does not contain both settlement checks"
  )
  const settlement = value.settlement.map((entry, index) => {
    const check = assertObject(entry, `settlement[${index}]`, [
      "privateTextAbsent",
      "route",
      "status",
    ])
    assertSafePath(check.route, `settlement[${index}].route`)
    assert(
      check.route === "/en/dashboard/settings/settlement" ||
        check.route === "/ar/dashboard/settings/settlement",
      `settlement[${index}] route is not reviewed`
    )
    assertInteger(check.status, `settlement[${index}].status`, 400, 499)
    assert(check.status === 404, `settlement[${index}] status mismatch`)
    assertBoolean(check.privateTextAbsent, `settlement[${index}].privateTextAbsent`)
    assert(check.privateTextAbsent, `settlement[${index}] private text was not absent`)
    return {
      route: check.route,
      status: check.status,
      privateTextAbsent: check.privateTextAbsent,
    }
  })

  return {
    schemaVersion: 1,
    base: "local-only",
    browser: "chromium",
    authProof: SAFE_AUTH_PROOF,
    dashboard,
    shellGeometry: {
      level: shellGeometry.level,
      authenticatedBrowserGeometry: false,
      proof: shellGeometry.proof,
    },
    compatibilityRedirects,
    settlement,
  }
}

export function sanitizeManifest(manifest) {
  return normalizeManifest(manifest)
}

export function validateManifest(manifest) {
  normalizeManifest(manifest)
  return true
}

async function main() {
  const artifactPath = validateOutputPath(parseOutputArgument())
  const server = spawn(
    process.execPath,
    [
      resolve(repoRoot, "node_modules/next/dist/bin/next"),
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        APP_ENV: "development",
        APP_ORIGIN: baseUrl,
        APP_BASE_URL: baseUrl,
        NEXT_PUBLIC_APP_URL: baseUrl,
        AUTH0_ENABLED: "true",
        AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
        AUTH0_CLIENT_ID: "browser-proof-client",
        AUTH0_CLIENT_SECRET: "reviewed_placeholder_browser_client_secret",
        AUTH0_AUDIENCE: "https://api.jnbk.sa",
        AUTH0_SECRET: "reviewed_placeholder_browser_session_secret_0000",
        AUTH0_MOBILE_CLIENT_ID: "browser-proof-mobile-client",
        AUTH0_ALLOWED_CONNECTIONS: "Username-Password-Authentication",
        AUTH0_LOGIN_ENABLED: "true",
        AUTH0_MOBILE_API_ENABLED: "false",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    }
  )

  for (const stream of [server.stdout, server.stderr]) {
    stream?.on("data", (chunk) => {
      serverOutput.push(String(chunk).replace(/\s+/g, " ").trim().slice(0, 240))
      if (serverOutput.length > 20) serverOutput.shift()
    })
  }

  let browser
  try {
    await waitForServer(server)
    browser = await chromium.launch({ headless: true })
    const browserEvidence = []
    for (const [locale, width, height, theme] of [
      ["en", 1440, 900, "light"],
      ["en", 1440, 900, "dark"],
      ["en", 390, 844, "light"],
      ["en", 390, 844, "dark"],
      ["ar", 1440, 900, "light"],
      ["ar", 1440, 900, "dark"],
      ["ar", 390, 844, "light"],
      ["ar", 390, 844, "dark"],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme: theme,
      })
      await context.addCookies([
        { name: "jnbk-theme", value: theme, domain: "127.0.0.1", path: "/" },
      ])
      const evidence = await installNetworkAndConsoleGuards(context)
      const page = await context.newPage()
      browserEvidence.push(
        await assertGuestDashboard(page, evidence, locale, width, height, theme)
      )
      await page.close()
      for (const mode of ["escape", "back", "outside"]) {
        await assertDismissal(context, locale, mode, theme)
      }
      await context.close()
    }

    const requestContext = await browser.newContext()
    const redirectsEvidence = await assertRedirects(requestContext.request)
    const settlementEvidence = await assertSettlement404(requestContext.request)
    await requestContext.close()

    const evidenceManifest = {
      schemaVersion: 1,
      base: "local-only",
      browser: "chromium",
      authProof: SAFE_AUTH_PROOF,
      dashboard: browserEvidence,
      shellGeometry: await assertShellComponentContract(),
      compatibilityRedirects: redirectsEvidence,
      settlement: settlementEvidence,
    }
    validateManifest(evidenceManifest)
    const manifest = sanitizeManifest(evidenceManifest)
    validateManifest(manifest)
    await mkdir(dirname(artifactPath), { recursive: true })
    await writeFile(
      artifactPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8"
    )
    console.log(`W1.1R browser evidence passed: ${artifactPath}`)
  } finally {
    await browser?.close()
    if (server.exitCode === null) server.kill()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
