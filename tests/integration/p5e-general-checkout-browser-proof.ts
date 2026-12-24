import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import { once } from "node:events"
import path from "node:path"
import { chromium, type BrowserContext, type Page } from "playwright"
createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const { seedSyntheticManagedBeneficiary } =
  await import("../helpers/managed-offer-fixtures")
const { checkoutRequest, checkoutSelection, checkoutPublication } =
  await import("../helpers/general-checkout-fixtures")
const { getServiceCheckoutCopy } = await import("@/lib/i18n/service-checkout")
const { getManagedOfferCopy } = await import("@/lib/i18n/managed-offers")
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function eventually(
  test: () => boolean | Promise<boolean>,
  label: string,
  timeout = 45000
) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await test()) return
    await delay(100)
  }
  throw new Error(`Timed out: ${label}`)
}
async function post(
  context: BrowserContext,
  origin: string,
  route: string,
  body: unknown,
  key = randomUUID()
) {
  const csrf = await context.request.get(`${origin}/api/v1/security/csrf`, {
    timeout: 120000,
  })
  assert.equal(csrf.status(), 200)
  return context.request.post(`${origin}${route}`, {
    timeout: 120000,
    headers: {
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Mode": "cors",
      "X-JNBK-CSRF": (await csrf.json()).data.csrfToken,
      "Idempotency-Key": key,
    },
    data: body,
  })
}
async function main() {
  const port = await fixtures.freePort()
  fixtures.configureTestProcess(port)
  const origin = `http://localhost:${port}`,
    mongo = await fixtures.startDisposableMongo()
  assert.match(
    mongo.uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/jnbk_v2_test\?replicaSet=rs0&directConnection=true$/u
  )
  const output = path.resolve("tmp/p5e-general-checkout/browser", mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    mongo: mongo.uri,
    mongoRoot: mongo.root,
    mongoPid: mongo.process.pid,
    port,
    rootPid: process.pid,
    assertions: [] as string[],
    screenshots: [] as string[],
    focusedLoadingScreenshots: [] as string[],
    additionalViewportFrames: [] as string[],
    cells: [] as {
      locale: string
      theme: string
      width: number
      height: number
      surfaces: string[]
    }[],
    externalRequests: [] as string[],
    consoleErrors: [] as string[],
    cleanup: false,
    providerCalls: 0,
    atlasCalls: 0,
  }
  const save = () =>
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
  const pass = (name: string) => {
    receipt.assertions.push(name)
    process.stdout.write(`PASS ${name}\n`)
    save()
  }
  let server:
      | Awaited<ReturnType<typeof import("../../server").startJnbkServer>>
      | undefined,
    browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  let disposeMongo: (() => void) | undefined,
    disposePolicy: (() => void) | undefined,
    page: Page | undefined
  try {
    disposeMongo = (
      await import("@/lib/db/browser-proof-client-seam")
    ).installBrowserProofMongoClient(mongo.client)
    const sessions = await fixtures.seedDatabase(mongo.db)
    await seedSyntheticManagedBeneficiary(mongo.db, fixtures.PROVIDER_B_ID)
    const { sources, policy } = await (
      await import("./p5e-checkout-proof-fixtures")
    ).seedCheckoutSources(mongo.db)
    const seam =
      await import("@/lib/services/checkout/checkout-test-policy-seam")
    server = await (
      await import("../../server")
    ).startJnbkServer({ dev: true, hostname: "localhost", port })
    browser = await chromium.launch({ headless: true })
    const buyer = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        sessions.clientACookie
      ),
      provider = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        sessions.providerBCookie
      ),
      attacker = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        sessions.attackerCCookie
      ),
      anonymous = await browser.newContext(),
      matrix = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        sessions.clientACookie
      )
    for (const context of [buyer, provider, attacker, anonymous, matrix]) {
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) {
          receipt.externalRequests.push(new URL(route.request().url()).origin)
          return route.abort()
        }
        return route.continue()
      })
      context.on("page", (page) =>
        page.on("pageerror", (error) =>
          receipt.consoleErrors.push(error.message)
        )
      )
    }
    const fixed = sources[0].snapshot,
      packages = sources[3].snapshot,
      refs = checkoutSelection(fixed, 0, false)
    const selectionUrl = (source = refs) =>
      `${origin}/api/v1/services/${source.serviceId}/checkout-selection?${new URLSearchParams({ sourceToken: source.sourceToken, packageId: source.packageId })}`
    const missing = await buyer.request.get(selectionUrl(), { timeout: 120000 })
    assert.equal(missing.status(), 200, await missing.text())
    assert.equal((await missing.json()).data.availability, "POLICY_UNAVAILABLE")
    assert.equal(
      (
        await post(
          buyer,
          origin,
          "/api/v1/checkout-sessions",
          checkoutRequest(fixed)
        )
      ).status(),
      503
    )
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      0
    )
    pass("real-route-environment-alone-and-missing-policy-fail-closed")
    disposePolicy = seam.installCheckoutTestPolicy(mongo.client, policy)
    assert.equal((await anonymous.request.get(selectionUrl())).status(), 401)
    const foreign = await buyer.request.post(
      `${origin}/api/v1/checkout-sessions`,
      {
        headers: {
          Origin: "https://foreign.invalid",
          "Idempotency-Key": randomUUID(),
        },
        data: checkoutRequest(fixed),
      }
    )
    assert([401, 403].includes(foreign.status()))
    const noCsrf = await buyer.request.post(
      `${origin}/api/v1/checkout-sessions`,
      {
        headers: {
          Origin: origin,
          "Sec-Fetch-Site": "same-origin",
          "Idempotency-Key": randomUUID(),
        },
        data: checkoutRequest(fixed),
      }
    )
    assert.equal(noCsrf.status(), 403)
    assert.equal(
      (
        await post(buyer, origin, "/api/v1/checkout-sessions", {
          ...checkoutRequest(fixed),
          subtotal: "1",
        })
      ).status(),
      400
    )
    assert.equal(
      (
        await post(
          provider,
          origin,
          "/api/v1/checkout-sessions",
          checkoutRequest(fixed)
        )
      ).status(),
      503
    )
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      0
    )
    pass(
      "real-route-auth-origin-csrf-strict-price-forgery-and-self-purchase-denials"
    )
    for (const route of [
      "/api/v1/checkout-sessions",
      `/api/v1/checkout-sessions/${randomUUID()}/cancel`,
    ])
      assert.equal(
        (await buyer.request.get(origin + route, { timeout: 120000 })).status(),
        405
      )
    page = await buyer.newPage()
    const copy = getServiceCheckoutCopy("en"),
      oldCopy = getManagedOfferCopy("en")
    const goSelection = async (
      p: Page,
      id: string,
      locale: "en" | "ar" = "en"
    ) => {
      await p.goto(`${origin}/${locale}/services/${id}`, {
        waitUntil: "domcontentloaded",
        timeout: 120000,
      })
      await p.locator("[data-service-selection]").waitFor({ timeout: 120000 })
      await eventually(
        () =>
          p
            .getByRole("button", {
              name: getServiceCheckoutCopy(locale).review,
              exact: true,
            })
            .isEnabled(),
        "authoritative preparation ready",
        120000
      )
    }
    await goSelection(page, fixed.snapshot.serviceId)
    assert.equal(await page.getByRole("radio").count(), 1)
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      0
    )
    if (process.argv.includes("--focused-loading")) {
      const extra = page.getByRole("checkbox", {
        name: "Content setup",
        exact: true,
      })
      await extra.scrollIntoViewIfNeeded()
      const review = page.getByRole("button", {
        name: copy.review,
        exact: true,
      })
      const top = () =>
        review.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
      const before = await top()
      let reached = false,
        release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const preparationRoute = "**/checkout-selection?**"
      await page.route(preparationRoute, async (route) => {
        reached = true
        await held
        await route.continue()
      })
      try {
        await extra.check()
        await eventually(() => reached, "real preparation request held")
        await page
          .locator("[data-service-selection]")
          .getByRole("status")
          .filter({ hasText: copy.loading })
          .waitFor()
        assert.equal(await review.isEnabled(), false)
        assert.equal(
          await page.locator("[data-checkout-subtotal]").isVisible(),
          false
        )
        assert(
          Math.abs((await top()) - before) <= 1,
          "Re-preparation preserves the review action position"
        )
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1
          )
        )
        const file = path.join(
          output,
          "supplement-loading-real-preparation-en.png"
        )
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.screenshot({
          path: file,
          fullPage: true,
          animations: "disabled",
        })
        receipt.focusedLoadingScreenshots.push(file)
      } finally {
        release()
      }
      await eventually(() => review.isEnabled(), "released real preparation")
      await page.unroute(preparationRoute)
      assert.match(
        await page.locator("[data-checkout-subtotal]").innerText(),
        /1,100\.75/
      )
      assert.equal(
        await mongo.db.collection("checkout_sessions").countDocuments(),
        0
      )
      assert.equal(receipt.externalRequests.length, 0)
      assert.equal(receipt.consoleErrors.length, 0)
      pass(
        "actual-loading-disabled-create-hidden-stale-price-stable-layout-real-released-subtotal-no-commercial-writes"
      )
      return
    }
    await page
      .getByRole("checkbox", { name: "Content setup", exact: true })
      .check()
    await eventually(
      () =>
        page!
          .getByRole("button", { name: copy.review, exact: true })
          .isEnabled(),
      "extra preparation"
    )
    assert.match(
      await page.locator("[data-checkout-subtotal]").innerText(),
      /1,100\.75/
    )
    const attempts: { key: string; body: string }[] = []
    await page.route("**/api/v1/checkout-sessions", async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      attempts.push({
        key: route.request().headers()["idempotency-key"],
        body: route.request().postData()!,
      })
      if (attempts.length === 1) {
        const response = await route.fetch()
        assert.equal(response.status(), 201, await response.text())
        await route.abort("failed")
      } else await route.continue()
    })
    await page.getByRole("button", { name: copy.review, exact: true }).click()
    await page.getByRole("button", { name: copy.retry, exact: true }).waitFor()
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      1
    )
    await page.reload({ waitUntil: "domcontentloaded" })
    await page.getByRole("button", { name: copy.retry, exact: true }).waitFor()
    assert.equal(attempts.length, 1)
    await page.getByRole("button", { name: copy.retry, exact: true }).click()
    await page.waitForURL(/\/dashboard\/services\/checkout\//u, {
      timeout: 120000,
    })
    await page
      .locator("[data-published-checkout-terms]")
      .waitFor({ timeout: 120000 })
    assert.equal(attempts.length, 2)
    assert.deepEqual(attempts[0], attempts[1])
    const fixedId = page.url().split("/").at(-1)!
    await page.reload()
    await page.locator("[data-published-checkout-terms]").waitFor()
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      1
    )
    await page.unroute("**/api/v1/checkout-sessions")
    assert.equal(
      (
        await attacker.request.get(
          `${origin}/api/v1/checkout-sessions/${fixedId}`
        )
      ).status(),
      404
    )
    assert.equal(
      (
        await provider.request.get(
          `${origin}/api/v1/checkout-sessions/${fixedId}`
        )
      ).status(),
      404
    )
    assert.equal(
      (
        await anonymous.request.get(
          `${origin}/api/v1/checkout-sessions/${fixedId}`
        )
      ).status(),
      401
    )
    pass(
      "actual-fixed-selection-extras-lost-create-response-reload-same-key-intent-retry-one-checkout"
    )
    // An explicit new-selection action starts a new purchase; browser reload did not.
    await page
      .getByRole("link", { name: copy.newSelection, exact: true })
      .click()
    await eventually(
      () =>
        page!
          .getByRole("button", { name: copy.review, exact: true })
          .isEnabled(),
      "explicit new selection"
    )
    await page.getByRole("button", { name: copy.review, exact: true }).click()
    await page.waitForURL(/\/dashboard\/services\/checkout\//u)
    await page.locator("[data-published-checkout-terms]").waitFor()
    assert.notEqual(page.url().split("/").at(-1), fixedId)
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      2
    )
    pass("explicit-repeat-purchase-produces-distinct-unpaid-checkout")
    await goSelection(page, packages.snapshot.serviceId)
    assert.equal(await page.getByRole("radio").count(), 3)
    await page.getByRole("radio").nth(1).check()
    await eventually(
      () =>
        page!
          .getByRole("button", { name: copy.review, exact: true })
          .isEnabled(),
      "package preparation"
    )
    await page
      .getByRole("checkbox", { name: "Source guide", exact: true })
      .check()
    await eventually(
      () =>
        page!
          .getByRole("button", { name: copy.review, exact: true })
          .isEnabled(),
      "package extra preparation"
    )
    assert.match(
      await page.locator("[data-checkout-subtotal]").innerText(),
      /2,201\.25/
    )
    await page.getByRole("button", { name: copy.review, exact: true }).click()
    await page.waitForURL(/\/dashboard\/services\/checkout\//u)
    await page.locator("[data-published-checkout-terms]").waitFor()
    const packageId = page.url().split("/").at(-1)!
    assert.match(
      await page.locator("[data-published-checkout-terms]").innerText(),
      /Business website/
    )
    pass(
      "actual-three-package-choice-extras-authoritative-subtotal-and-frozen-summary"
    )
    const matrixPage = await matrix.newPage()
    const capture = async (p: Page, name: string, selector: string) => {
      await p.evaluate(() => document.fonts.ready.then(() => undefined))
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        ),
        `overflow ${name}`
      )
      assert.equal(await p.locator('input[type="file"]').count(), 0)
      assert.equal(
        await p
          .getByRole("button", { name: /^(Pay|Pay now|ادفع|الدفع الآن)$/u })
          .count(),
        0
      )
      const file = path.join(output, `${name}.png`)
      const internalScroll = await p.locator(selector).evaluate((el) => {
        for (
          let parent = el.parentElement;
          parent;
          parent = parent.parentElement
        ) {
          if (
            parent.scrollHeight > parent.clientHeight + 1 &&
            /auto|scroll/u.test(getComputedStyle(parent).overflowY)
          ) {
            parent.scrollTop = 0
            return true
          }
        }
        window.scrollTo(0, 0)
        return false
      })
      // A full-element screenshot can include a sticky header in the middle or
      // blank clipped content inside the dashboard scroller. Preserve real page
      // pixels with full document captures, or overlapping normal viewport frames.
      await p.screenshot({
        path: file,
        fullPage: !internalScroll,
        animations: "disabled",
      })
      receipt.screenshots.push(file)
      if (internalScroll)
        for (let frame = 2; frame <= 12; frame++) {
          const moved = await p.locator(selector).evaluate((el) => {
            for (
              let parent = el.parentElement;
              parent;
              parent = parent.parentElement
            ) {
              if (
                parent.scrollHeight > parent.clientHeight + 1 &&
                /auto|scroll/u.test(getComputedStyle(parent).overflowY)
              ) {
                const before = parent.scrollTop
                parent.scrollTop = Math.min(
                  parent.scrollHeight - parent.clientHeight,
                  before + Math.floor(parent.clientHeight * 0.65)
                )
                return parent.scrollTop > before + 1
              }
            }
            return false
          })
          if (!moved) break
          const framePath = path.join(output, `${name}-viewport-${frame}.png`)
          await p.screenshot({ path: framePath, animations: "disabled" })
          receipt.additionalViewportFrames.push(framePath)
        }
      save()
    }
    for (const locale of ["en", "ar"] as const)
      for (const theme of ["light", "dark"] as const)
        for (const viewport of [
          { width: 390, height: 844 },
          { width: 768, height: 1024 },
          { width: 1440, height: 900 },
        ]) {
          await matrixPage.setViewportSize(viewport)
          await matrixPage.addInitScript((value) => {
            localStorage.setItem("jnbk-theme", value)
            document.cookie = `jnbk-theme=${value}; Path=/; SameSite=Lax`
          }, theme)
          const cell = { locale, theme, ...viewport, surfaces: [] as string[] }
          for (const [kind, source, sessionId] of [
            ["fixed", fixed, fixedId],
            ["packages", packages, packageId],
          ] as const) {
            await goSelection(matrixPage, source.snapshot.serviceId, locale)
            assert.equal(
              await matrixPage.locator("html").getAttribute("dir"),
              locale === "ar" ? "rtl" : "ltr"
            )
            await eventually(
              () =>
                matrixPage
                  .locator("html")
                  .evaluate((el, value) => el.classList.contains(value), theme),
              "actual selected theme"
            )
            await capture(
              matrixPage,
              `selection-${kind}-${locale}-${theme}-${viewport.width}x${viewport.height}`,
              "[data-service-selection]"
            )
            cell.surfaces.push(`selection-${kind}`)
            await matrixPage.goto(
              `${origin}/${locale}/dashboard/services/checkout/${sessionId}`,
              { waitUntil: "domcontentloaded" }
            )
            await matrixPage
              .locator("[data-published-checkout-terms]")
              .waitFor()
            await capture(
              matrixPage,
              `checkout-${kind}-${locale}-${theme}-${viewport.width}x${viewport.height}`,
              "[data-managed-checkout]"
            )
            cell.surfaces.push(`checkout-${kind}`)
          }
          receipt.cells.push(cell)
          save()
          process.stdout.write(
            `PASS matrix ${locale} ${theme} ${viewport.width} four primary surfaces\n`
          )
        }
    assert.equal(receipt.cells.length, 12)
    assert.equal(receipt.screenshots.length, 48)
    pass(
      "actual-48-fixed-package-selection-and-checkout-surfaces-across-en-ar-light-dark-mobile-tablet-desktop"
    )
    for (const source of sources.slice(1, 3)) {
      await goSelection(matrixPage, source.serviceId)
      assert.equal(
        await matrixPage.getByRole("radio").count(),
        source.snapshot.snapshot.content.packages.length
      )
      await matrixPage.getByRole("radio").last().focus()
      await matrixPage.keyboard.press("Space")
      await eventually(
        () =>
          matrixPage
            .getByRole("button", { name: copy.review, exact: true })
            .isEnabled(),
        "keyboard package selection"
      )
    }
    await matrixPage.emulateMedia({ reducedMotion: "reduce" })
    assert(
      await matrixPage.evaluate(
        () => matchMedia("(prefers-reduced-motion: reduce)").matches
      )
    )
    const anonymousPage = await anonymous.newPage()
    await anonymousPage.goto(
      `${origin}/ar/services/${fixed.snapshot.serviceId}`,
      { waitUntil: "domcontentloaded" }
    )
    await anonymousPage
      .getByRole("link", {
        name: getServiceCheckoutCopy("ar").signIn,
        exact: true,
      })
      .waitFor()
    assert.equal(
      await anonymousPage
        .getByRole("button", {
          name: getServiceCheckoutCopy("ar").review,
          exact: true,
        })
        .count(),
      0
    )
    const ownerPage = await provider.newPage()
    await ownerPage.goto(`${origin}/en/services/${fixed.snapshot.serviceId}`, {
      waitUntil: "domcontentloaded",
    })
    await ownerPage.getByText(copy.self, { exact: true }).waitFor()
    assert.equal(
      await ownerPage
        .getByRole("button", { name: copy.review, exact: true })
        .count(),
      0
    )
    pass(
      "actual-one-two-package-keyboard-reduced-motion-anonymous-signin-and-self-purchase-experience"
    )
    await page.goto(`${origin}/en/dashboard/services/checkout/${packageId}`)
    await page.locator("[data-published-checkout-terms]").waitFor()
    const cancelAttempts: { key: string; body: string }[] = []
    await page.route(
      `**/api/v1/checkout-sessions/${packageId}/cancel`,
      async (route) => {
        cancelAttempts.push({
          key: route.request().headers()["idempotency-key"],
          body: route.request().postData()!,
        })
        if (cancelAttempts.length === 1) {
          const response = await route.fetch()
          assert.equal(response.status(), 200, await response.text())
          await route.abort("failed")
        } else await route.continue()
      }
    )
    await page
      .getByRole("button", { name: oldCopy.cancelCheckout, exact: true })
      .click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: oldCopy.confirm, exact: true })
      .click()
    await page
      .getByRole("button", { name: oldCopy.retry, exact: true })
      .waitFor()
    await page.reload()
    await page
      .getByRole("button", { name: oldCopy.retry, exact: true })
      .waitFor()
    assert.equal(cancelAttempts.length, 1)
    await page.getByRole("button", { name: oldCopy.retry, exact: true }).click()
    await eventually(
      () => cancelAttempts.length === 2,
      "cancel retry reaches actual route"
    )
    await eventually(
      async () =>
        (await page!
          .getByRole("button", { name: oldCopy.retry, exact: true })
          .count()) === 0,
      "cancel retry completes"
    )
    await page.getByText(oldCopy.checkoutCancelled, { exact: true }).waitFor()
    assert.equal(cancelAttempts.length, 2)
    assert.deepEqual(cancelAttempts[0], cancelAttempts[1])
    assert.equal(
      (
        await mongo.db
          .collection("checkout_sessions")
          .findOne({ _id: packageId as never })
      )?.version,
      2
    )
    pass("actual-cancel-commit-lost-response-reload-same-key-and-body-recovery")
    await capture(page, "supplement-cancelled-en", "[data-managed-checkout]")
    await mongo.db.collection("services").updateOne(
      { _id: packages.snapshot.serviceId as never },
      {
        $set: {
          "content.title": "Replacement draft only",
          "content.packages.0.price.amount": "1",
        },
        $inc: { version: 1 },
      }
    )
    await goSelection(matrixPage, packages.snapshot.serviceId)
    assert.match(
      await matrixPage.locator("[data-checkout-subtotal]").innerText(),
      /1,000\.50/
    )
    assert.equal(
      await matrixPage
        .getByText("Replacement draft only", { exact: true })
        .count(),
      0
    )
    pass(
      "actual-replacement-draft-content-does-not-change-active-publication-selection"
    )
    // Real active revision replacement after review, before explicit create.
    await goSelection(matrixPage, sources[1].serviceId)
    const replacement = checkoutPublication({
      mode: "packages",
      count: 1,
      prefix: "p5e-c1",
      serviceId: sources[1].serviceId,
      publicationId: randomUUID(),
      revision: 2,
    })
    const { mapServicePublicationV2ToDocument } =
      await import("@/lib/db/repositories/service-publication-document")
    await mongo.db
      .collection<ReturnType<typeof mapServicePublicationV2ToDocument>>(
        "service_publications"
      )
      .insertOne(mapServicePublicationV2ToDocument(replacement))
    await mongo.db.collection("services").updateOne(
      { _id: replacement.serviceId as never },
      {
        $set: {
          activePublicationId: replacement.publicationId,
          lastPublicationRevision: 2,
        },
        $inc: { version: 1 },
      }
    )
    const beforeStale = await mongo.db
      .collection("checkout_sessions")
      .countDocuments()
    await matrixPage
      .getByRole("button", { name: copy.review, exact: true })
      .click()
    await matrixPage.getByText(copy.stale, { exact: true }).waitFor()
    assert.equal(
      await mongo.db.collection("checkout_sessions").countDocuments(),
      beforeStale
    )
    await matrixPage
      .getByRole("button", { name: copy.refresh, exact: true })
      .click()
    await eventually(
      () =>
        matrixPage
          .getByRole("button", { name: copy.review, exact: true })
          .isEnabled(),
      "refreshed source preparation"
    )
    pass(
      "actual-source-replacement-after-review-denies-stale-create-and-requires-current-selection"
    )
    disposePolicy()
    disposePolicy = seam.installCheckoutTestPolicy(mongo.client, {
      ...policy,
      checkoutLifetimeMs: 4000,
    })
    const expiringResponse = await post(
      buyer,
      origin,
      "/api/v1/checkout-sessions",
      checkoutRequest(fixed)
    )
    assert.equal(expiringResponse.status(), 201, await expiringResponse.text())
    const expiringId = (await expiringResponse.json()).data.sessionId
    await page.goto(`${origin}/ar/dashboard/services/checkout/${expiringId}`)
    await page.locator("[data-published-checkout-terms]").waitFor()
    await page
      .getByText(getManagedOfferCopy("ar").checkoutExpired, { exact: true })
      .waitFor({ timeout: 15000 })
    assert.equal(
      await page
        .getByRole("button", {
          name: getManagedOfferCopy("ar").cancelCheckout,
          exact: true,
        })
        .count(),
      0
    )
    await page.setViewportSize({ width: 390, height: 500 })
    await capture(
      page,
      "supplement-expired-ar-390x500",
      "[data-managed-checkout]"
    )
    disposePolicy()
    disposePolicy = undefined
    await matrixPage.goto(`${origin}/ar/services/${sources[2].serviceId}`, {
      waitUntil: "domcontentloaded",
    })
    await matrixPage
      .getByText(getServiceCheckoutCopy("ar").unavailable, { exact: true })
      .waitFor()
    assert.equal(
      await matrixPage
        .getByRole("button", {
          name: getServiceCheckoutCopy("ar").review,
          exact: true,
        })
        .isEnabled(),
      false
    )
    await capture(
      matrixPage,
      "supplement-policy-unavailable-ar",
      "[data-service-selection]"
    )
    pass(
      "actual-expiry-timer-reduced-height-mobile-and-policy-unavailable-states"
    )
    for (const name of [
      "payments",
      "payment_intents",
      "service_engagements",
      "refunds",
      "settlements",
      "ledger_entries",
      "shipping_orders",
      "provider_liabilities",
    ])
      assert.equal(await mongo.db.collection(name).countDocuments(), 0)
    assert.equal(await mongo.db.collection("offers").countDocuments(), 0)
    assert.equal(await mongo.db.collection("conversations").countDocuments(), 0)
    assert.equal(receipt.externalRequests.length, 0)
    assert.equal(
      receipt.consoleErrors.length,
      0,
      receipt.consoleErrors.join("\n")
    )
    pass(
      "zero-fabricated-offers-conversations-payment-activation-external-requests-or-browser-page-errors"
    )
  } catch (error) {
    if (page && !page.isClosed()) {
      const file = path.join(output, "failure.png")
      await page
        .screenshot({ path: file, fullPage: true })
        .catch(() => undefined)
      receipt.screenshots.push(file)
      save()
    }
    throw error
  } finally {
    await browser?.close()
    await server?.close()
    disposePolicy?.()
    disposeMongo?.()
    await mongo.client.close().catch(() => undefined)
    if (mongo.process.exitCode === null && mongo.process.signalCode === null) {
      mongo.process.kill("SIGTERM")
      await Promise.race([once(mongo.process, "exit"), delay(5000)])
    }
    if (mongo.process.exitCode === null && mongo.process.signalCode === null) {
      mongo.process.kill("SIGKILL")
      await Promise.race([once(mongo.process, "exit"), delay(5000)])
    }
    let childAlive = true
    try {
      process.kill(mongo.process.pid!, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") childAlive = false
      else throw error
    }
    receipt.cleanup =
      mongo.process.exitCode !== null ||
      mongo.process.signalCode !== null ||
      !childAlive
    save()
    process.stdout.write(
      `P5E browser receipt: ${path.join(output, "receipt.json")}\n`
    )
    assert(receipt.cleanup)
  }
}
try {
  await main()
  process.exit(0)
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.stack : String(error)}\n`
  )
  process.exit(1)
}
