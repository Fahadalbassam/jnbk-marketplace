import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { chromium, type BrowserContext, type Page } from "playwright"
import {
  setupRequirementsProof,
  fixtures,
  ok,
  delay,
} from "./p5f-requirements-proof-fixtures"
import { REQUIREMENTS_UI_COPY as COPY } from "@/lib/i18n/requirements"
async function eventually(
  test: () => Promise<boolean> | boolean,
  label: string
) {
  const end = Date.now() + 90000
  while (Date.now() < end) {
    if (await test()) return
    await delay(100)
  }
  throw new Error(`Timed out: ${label}`)
}
async function post(
  context: BrowserContext,
  origin: string,
  url: string,
  body: unknown,
  key = randomUUID()
) {
  const csrf = await context.request.get(`${origin}/api/v1/security/csrf`, {
    timeout: 120000,
  })
  assert.equal(csrf.status(), 200)
  return context.request.post(`${origin}${url}`, {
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
  const port = await fixtures.freePort(),
    f = await setupRequirementsProof(port),
    origin = `http://localhost:${port}`
  const output = path.resolve("tmp/p5f-requirements/browser", f.mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: f.mongo.runId,
    mongo: f.mongo.uri,
    mongoRoot: f.mongo.root,
    mongoPid: f.mongo.process.pid,
    origin,
    assertions: [] as string[],
    screenshots: [] as string[],
    cells: [] as {
      locale: string
      theme: string
      width: number
      height: number
      surfaces: string[]
    }[],
    externalRequests: [] as string[],
    pageErrors: [] as string[],
    cleanup: false,
    providerCalls: 0,
    atlasCalls: 0,
  }
  const save = () =>
      writeFileSync(
        path.join(output, "receipt.json"),
        JSON.stringify(receipt, null, 2)
      ),
    pass = (name: string) => {
      receipt.assertions.push(name)
      save()
      process.stdout.write(`PASS ${name}\n`)
    }
  let server:
      | Awaited<ReturnType<typeof import("../../server").startJnbkServer>>
      | undefined,
    browser: Awaited<ReturnType<typeof chromium.launch>> | undefined,
    page: Page | undefined,
    dispose: (() => void) | undefined
  const capture = async (p: Page, name: string) => {
    await p.evaluate(() => document.fonts.ready.then(() => undefined))
    assert.equal(await p.locator("[data-nextjs-dialog]").count(), 0)
    const selector = p
      .locator("[data-requirements-workspace], [data-published-checkout-terms]")
      .first()
    const internal =
      (await selector.count()) > 0 &&
      (await selector.evaluate((el) => {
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
      }))
    const file = path.join(output, `${name}.png`)
    await p.screenshot({
      path: file,
      fullPage: !internal,
      animations: "disabled",
      style: "nextjs-portal { visibility: hidden; }",
    })
    receipt.screenshots.push(file)
    if (internal)
      for (let frame = 2; frame <= 12; frame++) {
        const moved = await selector.evaluate((el) => {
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
        const file = path.join(output, `${name}-viewport-${frame}.png`)
        await p.screenshot({
          path: file,
          animations: "disabled",
          style: "nextjs-portal { visibility: hidden; }",
        })
        receipt.screenshots.push(file)
      }
    save()
  }
  try {
    server = await (
      await import("../../server")
    ).startJnbkServer({ dev: true, hostname: "localhost", port })
    browser = await chromium.launch({ headless: true })
    const buyer = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        f.sessions.clientACookie
      ),
      provider = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        f.sessions.providerBCookie
      ),
      attacker = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        f.sessions.attackerCCookie
      ),
      anonymous = await browser.newContext(),
      matrix = await fixtures.createAuthenticatedContext(
        browser,
        origin,
        f.sessions.clientACookie
      )
    for (const context of [buyer, provider, attacker, anonymous, matrix]) {
      await context.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) {
          receipt.externalRequests.push(new URL(route.request().url()).origin)
          return route.abort()
        }
        return route.continue()
      })
      context.on("page", (p) =>
        p.on("pageerror", (e) => receipt.pageErrors.push(e.message))
      )
    }
    page = await buyer.newPage()
    await page.setViewportSize({ width: 390, height: 844 })
    const checkout = await f.createCheckout(),
      id = checkout.sessionId,
      url = `${origin}/en/dashboard/services/checkout/${id}/requirements`,
      api = `/api/v1/checkout-sessions/${id}/requirements`
    await page.goto(url, { timeout: 120000 })
    await eventually(
      () => page!.getByText(COPY.en.policy, { exact: true }).isVisible(),
      "policy unavailable UI"
    )
    assert(await page.locator("[data-requirements-workspace]").isVisible())
    assert.equal(await page.locator("[data-nextjs-dialog]").count(), 0)
    await capture(page, "supplement-policy-off-en-mobile")
    pass("dev-server-real-page-loads-without-overlay-or-automatic-brief")
    assert.equal(await f.db.collection("client_briefs").countDocuments(), 0)
    assert.equal((await anonymous.request.get(`${origin}${api}`)).status(), 401)
    for (const actor of [provider, attacker])
      assert.equal((await actor.request.get(`${origin}${api}`)).status(), 404)
    const foreign = await buyer.request.post(`${origin}${api}/start`, {
      headers: {
        Origin: "https://foreign.invalid",
        "Idempotency-Key": randomUUID(),
      },
      data: { expectedCheckoutVersion: 1 },
    })
    assert([401, 403].includes(foreign.status()))
    const unavailable = await post(buyer, origin, `${api}/start`, {
      expectedCheckoutVersion: 1,
    })
    assert.equal(unavailable.status(), 503)
    assert.equal(await f.db.collection("client_briefs").countDocuments(), 0)
    dispose = (
      await import("@/lib/services/requirements/requirements-test-policy-seam")
    ).installRequirementsTestPolicy(f.mongo.client)
    await page.reload()
    await page
      .getByRole("button", { name: COPY.en.start, exact: true })
      .waitFor()
    await capture(page, "supplement-not-started-en-mobile")
    await page.getByRole("button", { name: COPY.en.start, exact: true }).click()
    await eventually(
      () =>
        page!
          .getByRole("button", { name: COPY.en.save, exact: true })
          .isVisible(),
      "explicit start"
    )
    let view = ok(
      await f.app.readRequirements(f.buyer, { kind: "checkout", id }, f.deps)
    )
    assert(view.briefId)
    const briefId = view.briefId
    const ownershipBefore = await f.db
      .collection("client_briefs")
      .findOne({ _id: briefId as never })
    for (const actor of [provider, attacker])
      for (const action of ["save", "submit", "amend", "withdraw"]) {
        const body =
          action === "save"
            ? { expectedVersion: 1, answers: [] }
            : action === "submit"
              ? {
                  expectedVersion: 1,
                  expectedNoticeVersion: view.copy.collectionNoticeVersion,
                  expectedDeclarationVersion:
                    view.copy.submissionDeclarationVersion,
                }
              : { expectedVersion: 1 }
        const denied = await post(
          actor,
          origin,
          `/api/v1/client-briefs/${briefId}/${action}`,
          body
        )
        assert.equal(denied.status(), 404)
        assert.match(denied.headers()["cache-control"], /private, no-store/u)
      }
    assert.deepEqual(
      await f.db.collection("client_briefs").findOne({ _id: briefId as never }),
      ownershipBefore
    )
    pass(
      "valid-CSRF-provider-and-foreign-client-POSTs-denied-private-no-store-no-head-mutation"
    )
    // Compile action routes through guarded invalid requests, without mutations.
    for (const action of ["save", "submit", "amend", "withdraw"])
      assert.equal(
        (
          await post(
            buyer,
            origin,
            `/api/v1/client-briefs/${briefId}/${action}`,
            { expectedVersion: 0 }
          )
        ).status(),
        400
      )
    await page
      .getByRole("button", { name: COPY.en.submit, exact: true })
      .click()
    await page.getByText(COPY.en.incomplete, { exact: true }).waitFor()
    await capture(page, "supplement-required-errors-en-mobile")
    await page
      .getByLabel("Project overview", { exact: false })
      .fill("password: synthetic-browser-only")
    await page.getByRole("button", { name: COPY.en.save, exact: true }).click()
    await page.getByText(COPY.en.secret, { exact: true }).waitFor()
    await capture(page, "supplement-secret-rejected-en-mobile")
    assert.equal(
      (await f.deps.briefs.findManagedByOwner(f.buyer, briefId))?.answers
        .length,
      0
    )
    const safeText =
      "Create an accessible bilingual public information page. Use OAuth login. Reference: https://example.test/project (reference only)."
    await page.getByLabel("Project overview", { exact: false }).fill(safeText)
    await page
      .getByLabel("Project goals", { exact: false })
      .fill("Explain the service clearly\nMake navigation easy")
    await page.getByRole("button", { name: COPY.en.save, exact: true }).click()
    await page.getByText(COPY.en.saved, { exact: true }).waitFor()
    await capture(page, "supplement-draft-en-mobile")
    await page
      .getByRole("button", { name: COPY.en.submit, exact: true })
      .click()
    await page
      .getByRole("button", { name: COPY.en.amend, exact: true })
      .waitFor()
    view = ok(
      await f.app.readRequirements(f.buyer, { kind: "checkout", id }, f.deps)
    )
    assert.equal(view.latestSubmission?.revision, 1)
    const first = await f.db
      .collection("client_brief_submissions")
      .findOne({ _id: view.latestSubmission!.submissionId as never })
    assert(first)
    for (const actor of [provider, attacker]) {
      const r = await actor.request.get(
        `${origin}/api/v1/client-briefs/${briefId}`
      )
      assert.equal(r.status(), 404)
      assert(!(await r.text()).includes(safeText))
    }
    pass(
      "real-UI-explicit-start-save-required-errors-secret-rejection-private-immutable-submission"
    )
    await page.getByRole("button", { name: COPY.en.amend, exact: true }).click()
    await page
      .getByRole("button", { name: COPY.en.save, exact: true })
      .waitFor()
    assert.equal(
      ok(
        await f.app.readRequirements(f.buyer, { kind: "checkout", id }, f.deps)
      ).readiness,
      "AMENDMENT_IN_PROGRESS"
    )
    await capture(page, "supplement-amendment-en-mobile")
    let droppedKey: string | null = null,
      submitCalls = 0
    await page.route(
      `**/api/v1/client-briefs/${briefId}/submit`,
      async (route) => {
        submitCalls++
        droppedKey = route.request().headers()["idempotency-key"]
        const r = await route.fetch()
        assert.equal(r.status(), 200)
        await route.abort("failed")
      }
    )
    await page
      .getByRole("button", { name: COPY.en.submit, exact: true })
      .click()
    await page.getByText(COPY.en.uncertain, { exact: true }).waitFor()
    assert.equal(submitCalls, 1)
    await capture(page, "supplement-lost-submit-response-en-mobile")
    await page.unroute(`**/api/v1/client-briefs/${briefId}/submit`)
    let recoveredKey: string | null = null
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        r.url().endsWith(`/client-briefs/${briefId}/submit`)
      ) {
        submitCalls++
        recoveredKey = r.headers()["idempotency-key"]
      }
    })
    await page.reload()
    await page
      .getByRole("button", { name: COPY.en.retry, exact: true })
      .waitFor()
    await delay(500)
    assert.equal(submitCalls, 1)
    await page.getByRole("button", { name: COPY.en.retry, exact: true }).click()
    await eventually(
      () =>
        page!.evaluate(
          () =>
            Object.keys(sessionStorage).filter((k) =>
              k.startsWith("jnbk.requirements")
            ).length === 0
        ),
      "explicit recovery"
    )
    assert.equal(recoveredKey, droppedKey)
    assert.equal(
      await f.db
        .collection("client_brief_submissions")
        .countDocuments({ briefId }),
      2
    )
    assert.deepEqual(
      await f.db
        .collection("client_brief_submissions")
        .findOne({ _id: first._id }),
      first
    )
    assert.equal(
      await page.evaluate(
        () =>
          Object.keys(sessionStorage).filter((k) =>
            k.startsWith("jnbk.requirements")
          ).length
      ),
      0
    )
    assert.equal(
      await page.evaluate(
        () =>
          Object.keys(localStorage).filter((k) => k.includes("requirements"))
            .length
      ),
      0
    )
    pass(
      "real-committed-lost-submit-response-reload-never-auto-submits-explicit-exact-key-recovery"
    )
    await page.evaluate(
      (id) =>
        sessionStorage.setItem(
          `jnbk.requirements.command.v2.${id}`,
          "invalid-pending-data"
        ),
      id
    )
    await page.reload()
    await page
      .getByRole("button", { name: COPY.en.discardPending, exact: true })
      .waitFor()
    assert(
      await page
        .getByRole("button", { name: COPY.en.amend, exact: true })
        .isDisabled()
    )
    await capture(page, "supplement-invalid-recovery-en-mobile")
    await page
      .getByRole("button", { name: COPY.en.discardPending, exact: true })
      .click()
    await eventually(
      () =>
        page!
          .getByRole("button", { name: COPY.en.amend, exact: true })
          .isEnabled(),
      "explicit invalid recovery review"
    )
    pass("malformed-pending-data-blocks-new-command-until-explicit-review")
    await page
      .getByRole("button", { name: COPY.en.withdraw, exact: true })
      .click()
    await page.getByRole("alertdialog").waitFor()
    await capture(page, "supplement-withdraw-dialog-en-mobile")
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: COPY.en.withdraw, exact: true })
      .click()
    await page.getByText(COPY.en.withdrawn, { exact: true }).waitFor()
    await page.getByRole("button", { name: COPY.en.amend, exact: true }).click()
    await page
      .getByRole("button", { name: COPY.en.save, exact: true })
      .waitFor()
    await page
      .getByRole("button", { name: COPY.en.submit, exact: true })
      .click()
    await page
      .getByRole("button", { name: COPY.en.amend, exact: true })
      .waitFor()
    pass("real-withdraw-confirmation-and-reopen-new-revision")
    // All primary form/submitted/checkout combinations use actual owned data.
    const matrixCheckout = await f.createCheckout(),
      matrixId = matrixCheckout.sessionId
    let m = ok(
      await f.app.executeRequirementsCommand(
        f.buyer,
        "start",
        matrixId,
        { expectedCheckoutVersion: 1 },
        f.key(),
        f.deps
      )
    )
    m = ok(
      await f.app.executeRequirementsCommand(
        f.buyer,
        "save",
        m.briefId,
        {
          expectedVersion: m.version,
          answers: [
            {
              definitionKey: "overview",
              value: {
                kind: "text",
                value:
                  "موقع معلومات عام بالعربية والإنجليزية. A clear bilingual information page.",
              },
            },
            {
              definitionKey: "goals",
              value: {
                kind: "text",
                value: "شرح الخدمة بوضوح\nتسهيل الوصول للمعلومات",
              },
            },
          ],
        },
        f.key(),
        f.deps
      )
    )
    const mp = await matrix.newPage()
    for (const locale of ["en", "ar"] as const)
      for (const theme of ["light", "dark"] as const)
        for (const [width, height] of [
          [390, 844],
          [768, 1024],
          [1440, 900],
        ]) {
          await mp.setViewportSize({ width, height })
          await mp.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" })
          await mp.addInitScript((theme) => {
            localStorage.setItem("jnbk-theme", theme)
            document.cookie = `jnbk-theme=${theme}; Path=/; SameSite=Lax`
          }, theme)
          const prefix = `${locale}-${theme}-${width}x${height}`,
            surfaces: string[] = []
          await mp.goto(
            `${origin}/${locale}/dashboard/services/checkout/${matrixId}/requirements`,
            { timeout: 120000 }
          )
          await mp
            .getByRole("button", { name: COPY[locale].save, exact: true })
            .waitFor()
          await eventually(
            () =>
              mp
                .locator("html")
                .evaluate((el, theme) => el.classList.contains(theme), theme),
            "actual selected theme"
          )
          assert.equal(
            await mp
              .locator("[data-requirements-workspace]")
              .getAttribute("dir"),
            locale === "ar" ? "rtl" : "ltr"
          )
          assert(
            await mp.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1
            )
          )
          assert.equal(await mp.locator("input[type=file]").count(), 0)
          await capture(mp, `${prefix}-draft`)
          surfaces.push("draft")
          m = ok(
            await f.app.executeRequirementsCommand(
              f.buyer,
              "submit",
              m.briefId,
              {
                expectedVersion: m.version,
                expectedNoticeVersion: "p5f-collection-notice-v1",
                expectedDeclarationVersion: "p5f-submission-declaration-v1",
              },
              f.key(),
              f.deps
            )
          )
          await mp.reload()
          await mp
            .getByRole("button", { name: COPY[locale].amend, exact: true })
            .waitFor()
          await capture(mp, `${prefix}-submitted`)
          surfaces.push("submitted")
          await mp.goto(
            `${origin}/${locale}/dashboard/services/checkout/${matrixId}`,
            { timeout: 120000 }
          )
          await mp.getByText(COPY[locale].ready, { exact: true }).waitFor()
          assert(
            await mp.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1
            )
          )
          await capture(mp, `${prefix}-checkout-ready`)
          surfaces.push("checkout-ready")
          receipt.cells.push({ locale, theme, width, height, surfaces })
          save()
          m = ok(
            await f.app.executeRequirementsCommand(
              f.buyer,
              "amend",
              m.briefId,
              { expectedVersion: m.version },
              f.key(),
              f.deps
            )
          )
        }
    pass(
      "twelve-EN-AR-light-dark-viewport-cells-primary-form-submitted-checkout-36-images-no-overflow"
    )
    const packageCheckout = await f.createCheckout(1),
      custom = await f.customCheckout()
    for (const [name, sessionId] of [
      ["package", packageCheckout.sessionId],
      ["custom-offer", custom.sessionId],
    ]) {
      await page.goto(
        `${origin}/ar/dashboard/services/checkout/${sessionId}/requirements`,
        { timeout: 120000 }
      )
      await page
        .getByRole("button", { name: COPY.ar.start, exact: true })
        .waitFor()
      await page
        .getByRole("button", { name: COPY.ar.start, exact: true })
        .click()
      await page
        .getByRole("button", { name: COPY.ar.save, exact: true })
        .waitFor()
      await capture(page, `supplement-${name}-ar-mobile`)
    }
    for (const [name, index] of [
      ["optional-only", 2],
      ["no-requirements", 3],
      ["required-file", 4],
    ] as const) {
      const c = await f.createCheckout(index),
        before = await f.db.collection("client_briefs").countDocuments()
      await page.goto(
        `${origin}/ar/dashboard/services/checkout/${c.sessionId}/requirements`,
        { timeout: 120000 }
      )
      await eventually(
        () =>
          page!
            .locator('[data-requirements-state="loading"]')
            .count()
            .then((n) => n === 0),
        name
      )
      assert.equal(
        await f.db.collection("client_briefs").countDocuments(),
        before
      )
      if (index === 4) {
        await page
          .getByRole("button", { name: COPY.ar.start, exact: true })
          .click()
        await page
          .getByRole("button", { name: COPY.ar.save, exact: true })
          .waitFor()
        assert(
          await page
            .getByRole("button", { name: COPY.ar.submit, exact: true })
            .isDisabled()
        )
      } else
        await page.getByText(COPY.ar.notRequiredHelp, { exact: true }).waitFor()
      await capture(page, `supplement-${name}-ar-mobile`)
    }
    pass(
      "real-package-custom-offer-optional-empty-and-required-file-unavailable-routes"
    )
    ok(
      await f.checkoutApp.cancelServiceCheckout(
        f.buyer,
        id,
        {
          expectedVersion: checkout.version,
          snapshotHash: checkout.snapshotHash,
        },
        f.key(),
        f.checkout
      )
    )
    await page.goto(url)
    await page.getByText(COPY.en.checkoutUnavailable, { exact: true }).waitFor()
    await capture(page, "supplement-cancelled-en-mobile")
    const cv = ok(
      await f.app.readRequirements(f.buyer, { kind: "checkout", id }, f.deps)
    )
    assert.equal(
      (
        await post(buyer, origin, `/api/v1/client-briefs/${briefId}/submit`, {
          expectedVersion: cv.version,
          expectedNoticeVersion: cv.copy.collectionNoticeVersion,
          expectedDeclarationVersion: cv.copy.submissionDeclarationVersion,
        })
      ).status(),
      409
    )
    await page.setViewportSize({ width: 390, height: 480 })
    await capture(page, "supplement-reduced-height-en")
    pass("cancel-denies-later-submission-and-reduced-height-supplement")
    assert.equal(receipt.externalRequests.length, 0)
    assert.equal(receipt.pageErrors.length, 0, receipt.pageErrors.join("\n"))
    for (const name of [
      "payments",
      "payment_intents",
      "service_engagements",
      "refunds",
      "settlements",
      "ledger_entries",
      "shipping_orders",
    ])
      assert.equal(await f.db.collection(name).countDocuments(), 0)
    pass(
      "zero-external-fetches-page-errors-payments-engagements-or-provider-disclosure"
    )
  } catch (error) {
    if (page && !page.isClosed())
      await capture(page, "failure").catch(() => undefined)
    throw error
  } finally {
    await browser?.close()
    await server?.close()
    dispose?.()
    receipt.cleanup = await f.cleanup()
    save()
    process.stdout.write(
      `P5F browser receipt: ${path.join(output, "receipt.json")}\n`
    )
  }
}
try {
  await main()
  process.exit(0)
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.stack : "Browser proof failed"}\n`
  )
  process.exit(1)
}
