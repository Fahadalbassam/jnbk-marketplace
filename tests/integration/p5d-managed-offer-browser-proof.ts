import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import { once } from "node:events"
import path from "node:path"
import { chromium, type BrowserContext, type Page } from "playwright"
import { io, type Socket } from "socket.io-client"
import type {
  ManagedOfferV1,
  ManagedOfferCommandResultV1,
} from "@/lib/contracts/services/managed-offer-v1"
createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const {
  syntheticManagedOfferPolicy,
  syntheticOfferTerms,
  seedSyntheticManagedBeneficiary,
} = await import("../helpers/managed-offer-fixtures")
const { getManagedOfferCopy } = await import("@/lib/i18n/managed-offers")
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function eventually(
  test: () => boolean | Promise<boolean>,
  label: string,
  timeout = 30000
) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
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
  const csrf = await context.request.get(`${origin}/api/v1/security/csrf`)
  assert.equal(csrf.status(), 200)
  return context.request.post(`${origin}${route}`, {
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
  const focusedVisual = process.argv.includes("--focused-visual")
  const port = await fixtures.freePort()
  fixtures.configureTestProcess(port)
  const origin = `http://localhost:${port}`,
    mongo = await fixtures.startDisposableMongo()
  assert.match(
    mongo.uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/jnbk_v2_test\?replicaSet=rs0&directConnection=true$/u
  )
  const output = path.resolve(
    "tmp/p5d-managed-offer-browser-proof",
    mongo.runId
  )
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    mongo: mongo.uri,
    mongoPid: mongo.process.pid,
    mongoRoot: mongo.root,
    port,
    rootPid: process.pid,
    assertions: [] as string[],
    screenshots: [] as string[],
    externalRequests: [] as string[],
    consoleErrors: [] as string[],
    cleanup: false,
    automaticDispatch: true,
    visualMode: focusedVisual ? "en-desktop-ar-mobile" : "full-matrix",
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
    | undefined
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined,
    socket: Socket | undefined
  let disposeMongo: (() => void) | undefined,
    disposePolicy: (() => void) | undefined
  let providerPage: Page | undefined, clientPage: Page | undefined
  try {
    disposeMongo = (
      await import("@/lib/db/browser-proof-client-seam")
    ).installBrowserProofMongoClient(mongo.client)
    const sessions = await fixtures.seedDatabase(mongo.db)
    await seedSyntheticManagedBeneficiary(mongo.db, fixtures.PROVIDER_B_ID)
    const { INDEX_MANIFEST } = await import("@/lib/db/index-manifest")
    for (const row of INDEX_MANIFEST.filter((entry) =>
      [
        "offers",
        "checkout_sessions",
        "seller_settlement_beneficiaries",
        "notifications",
        "rate_limit_state",
      ].includes(entry.collection)
    ))
      await mongo.db.collection(row.collection).createIndex(row.keys, {
        name: row.name,
        ...(row.unique === undefined ? {} : { unique: row.unique }),
        ...(row.partialFilterExpression
          ? { partialFilterExpression: row.partialFilterExpression }
          : {}),
        ...(row.expireAfterSeconds === undefined
          ? {}
          : { expireAfterSeconds: row.expireAfterSeconds }),
      })
    const head = await mongo.db
      .collection("services")
      .findOne({ _id: fixtures.SERVICE_ID as never })
    assert(head)
    const policy = syntheticManagedOfferPolicy(new Date(), [
      head.activeCategoryKey,
    ])
    const seam =
      await import("@/lib/services/offers/managed-offer-test-policy-seam")
    server = await (
      await import("../../server")
    ).startJnbkServer({ dev: true, hostname: "localhost", port })
    browser = await chromium.launch({ headless: true })
    const provider = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.providerBCookie
    )
    const client = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.clientACookie
    )
    const attacker = await fixtures.createAuthenticatedContext(
      browser,
      origin,
      sessions.attackerCCookie
    )
    for (const context of [provider, client, attacker]) {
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
    const start = await post(client, origin, "/api/v1/conversations", {
      context: { type: "service", id: fixtures.SERVICE_ID },
      clientEventId: randomUUID(),
    })
    assert.equal(start.status(), 201, await start.text())
    const conversationId = (await start.json()).data.conversationId as string
    const createPath = `/api/v1/conversations/${conversationId}/offers`,
      terms = syntheticOfferTerms(new Date())
    const missing = await post(provider, origin, createPath, { terms })
    assert.equal(missing.status(), 503, await missing.text())
    assert.equal(await mongo.db.collection("offers").countDocuments(), 0)
    assert.equal(seam.resolveManagedOfferTestPolicy(mongo.client), null)
    disposePolicy = seam.installManagedOfferTestPolicy(mongo.client, policy)
    pass(
      "real-route-missing-policy-and-test-environment-alone-deny-before-writes"
    )
    const forbidden = await provider.request.post(`${origin}${createPath}`, {
      data: { terms },
      headers: {
        Origin: "https://foreign.invalid",
        "Idempotency-Key": randomUUID(),
      },
    })
    assert([401, 403].includes(forbidden.status()), await forbidden.text())
    const noCsrf = await provider.request.post(`${origin}${createPath}`, {
      data: { terms },
      headers: {
        Origin: origin,
        "Sec-Fetch-Site": "same-origin",
        "Idempotency-Key": randomUUID(),
      },
    })
    assert.equal(noCsrf.status(), 403)
    for (const forged of [
      { terms, providerUserId: fixtures.PROVIDER_B_ID },
      { terms: { ...terms, recipientId: fixtures.CLIENT_A_ID } },
      { terms, source: { serviceId: randomUUID() } },
    ])
      assert.equal(
        (await post(provider, origin, createPath, forged)).status(),
        400
      )
    assert.equal(
      (await post(client, origin, createPath, { terms })).status(),
      404
    )
    pass("real-route-origin-csrf-role-and-strict-commercial-input-rejections")
    // Next dev compiles route modules on first access. Compile via non-mutating
    // unsupported GETs before measuring the browser's bounded mutation deadline.
    // Production build serves precompiled routes; these are not mocked responses.
    for (const action of [
      "edit",
      "send",
      "accept",
      "decline",
      "withdraw",
      "revise",
    ])
      assert.equal(
        (
          await provider.request.get(
            `${origin}/api/v1/service-offers/${randomUUID()}/${action}`,
            { timeout: 120000 }
          )
        ).status(),
        405
      )
    providerPage = await provider.newPage()
    clientPage = await client.newPage()
    const pageP = providerPage,
      pageC = clientPage
    await pageP.goto(
      `${origin}/en/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded", timeout: 120000 }
    )
    await pageP
      .getByRole("button", { name: "Create offer", exact: true })
      .waitFor({ timeout: 120000 })
    await pageC.goto(
      `${origin}/en/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded", timeout: 120000 }
    )
    await pageC
      .getByRole("button", { name: "Offer history", exact: true })
      .waitFor({ timeout: 120000 })
    const minted = await post(client, origin, "/api/v1/socket-ticket", {})
    assert.equal(minted.status(), 200)
    socket = io(`${origin}/v1`, {
      path: "/socket.io",
      transports: ["websocket"],
      reconnection: false,
      forceNew: true,
      autoConnect: false,
      auth: { ticket: (await minted.json()).data.ticket },
      extraHeaders: { Origin: origin },
    })
    await new Promise<void>((resolve, reject) => {
      socket!.once("connect", resolve)
      socket!.once("connect_error", reject)
      socket!.connect()
    })
    const join = await new Promise<{ status: string }>((resolve, reject) =>
      socket!.timeout(5000).emit(
        "room.join.v1",
        {
          resourceType: "conversation",
          resourceId: conversationId,
          clientEventId: randomUUID(),
        },
        (error: Error | null, ack: { status: string }) =>
          error ? reject(error) : resolve(ack)
      )
    )
    assert.equal(join.status, "accepted")
    const events: unknown[] = []
    socket.on("message.created.v1", (event) => events.push(event))
    await pageP
      .getByRole("button", { name: "Create offer", exact: true })
      .click()
    const form = pageP.locator("[data-managed-offer-form]")
    await form.locator('[name="title"]').fill("Website design — تصميم الموقع")
    await form
      .locator('[name="scope"]')
      .fill(
        "Design and build the agreed pages. تصميم وتنفيذ الصفحات المتفق عليها."
      )
    await form
      .locator('[name="deliverables"]')
      .fill("Responsive website\nSource files")
    await form.locator('[name="exclusions"]').fill("Hosting costs")
    await form
      .locator('[name="requirements"]')
      .fill("Approved brand guidelines")
    await form.locator('[name="includedRevisions"]').fill("2")
    await form.locator('[name="estimatedWorkDays"]').fill("7")
    await form.locator('[name="amount"]').fill("1250.50")
    await form
      .locator('[name="expiresAt"]')
      .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16))
    await pageP.getByRole("button", { name: "Close", exact: true }).click()
    await pageP
      .getByRole("button", { name: "Create offer", exact: true })
      .click()
    assert.equal(
      await form.locator('[name="title"]').inputValue(),
      "Website design — تصميم الموقع"
    )
    const createdResponse = pageP.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === createPath &&
        res.request().method() === "POST"
    )
    await form.getByRole("button", { name: "Save draft", exact: true }).click()
    const created = await createdResponse
    assert.equal(created.status(), 201, await created.text())
    const draftResult = (await created.json())
      .data as ManagedOfferCommandResultV1
    const getOffer = async (id: string, context = provider) => {
      const res = await context.request.get(
        `${origin}/api/v1/service-offers/${id}`
      )
      assert.equal(res.status(), 200, await res.text())
      assert.match(res.headers()["cache-control"], /no-store/u)
      return (await res.json()).data as ManagedOfferV1
    }
    const draft = await getOffer(draftResult.offerId)
    for (const context of [client, attacker]) {
      const hidden = await context.request.get(
        `${origin}/api/v1/service-offers/${draft.offerId}`
      )
      const absent = await context.request.get(
        `${origin}/api/v1/service-offers/${randomUUID()}`
      )
      assert.equal(hidden.status(), 404)
      assert.equal(absent.status(), 404)
      assert.deepEqual(
        (await hidden.json()).error.code,
        (await absent.json()).error.code
      )
    }
    pass(
      "actual-provider-form-preserves-private-draft-and-client-attacker-cannot-read"
    )
    await pageP
      .getByRole("button", { name: "Edit draft", exact: true })
      .waitFor()
    await pageP.getByRole("button", { name: "Edit draft", exact: true }).click()
    await form
      .locator('[name="scope"]')
      .fill(
        "Design and build the agreed pages, including accessible navigation. تصميم وتنفيذ صفحات متجاوبة."
      )
    const editedResponse = pageP.waitForResponse(
      (res) =>
        res.url().endsWith(`/service-offers/${draft.offerId}/edit`) &&
        res.request().method() === "POST"
    )
    await form.getByRole("button", { name: "Save draft", exact: true }).click()
    assert.equal((await editedResponse).status(), 200)
    await pageP
      .getByRole("button", { name: "Send offer", exact: true })
      .waitFor()
    await pageP.getByRole("button", { name: "Send offer", exact: true }).click()
    const alert = pageP.getByRole("alertdialog")
    await alert
      .getByText("Send these terms to the client?", { exact: true })
      .waitFor()
    const sentResponse = pageP.waitForResponse(
      (res) =>
        res.url().endsWith(`/service-offers/${draft.offerId}/send`) &&
        res.request().method() === "POST"
    )
    await alert.getByRole("button", { name: "Confirm", exact: true }).click()
    assert.equal((await sentResponse).status(), 200)
    await eventually(
      () => events.length > 0,
      "automatic structured message dispatch"
    )
    const card = pageC.locator(`[data-managed-offer-id="${draft.offerId}"]`)
    await card.waitFor({ timeout: 45000 })
    const sent = await getOffer(draft.offerId, client)
    assert.equal(sent.state, "sent")
    assert(sent.snapshotHash)
    const message = await mongo.db
      .collection("messages")
      .findOne({ "structuredReference.offerId": sent.offerId })
    assert(message)
    assert.equal(message.structuredReference.snapshotHash, sent.snapshotHash)
    assert(!JSON.stringify(events).includes(fixtures.CLIENT_A_ID))
    pass(
      "actual-provider-edit-send-and-automatic-client-immutable-structured-card"
    )
    const actionBody = {
      expectedVersion: sent.version,
      snapshotHash: sent.snapshotHash,
    }
    const forgedAccept = await post(
      client,
      origin,
      `/api/v1/service-offers/${sent.offerId}/accept`,
      { ...actionBody, price: "1.00" }
    )
    assert.equal(forgedAccept.status(), 400)
    await card.getByRole("button", { name: "View offer", exact: true }).click()
    await pageC
      .getByRole("button", { name: "Accept offer", exact: true })
      .waitFor()
    await pageC
      .getByRole("button", { name: "Accept offer", exact: true })
      .click()
    let dropped = false
    const attempts: { key: string | undefined; body: string | null }[] = []
    await pageC.route(
      `**/api/v1/service-offers/${sent.offerId}/accept`,
      async (route) => {
        attempts.push({
          key: route.request().headers()["idempotency-key"],
          body: route.request().postData(),
        })
        if (!dropped) {
          dropped = true
          const result = await route.fetch()
          assert.equal(result.status(), 200)
          await route.abort("failed")
          return
        }
        await route.continue()
      }
    )
    await pageC
      .getByRole("alertdialog")
      .getByRole("button", { name: "Confirm", exact: true })
      .click()
    await pageC
      .getByRole("alertdialog")
      .getByRole("button", { name: "Retry same request", exact: true })
      .waitFor({ timeout: 25000 })
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ offerId: sent.offerId }),
      1
    )
    await pageC
      .getByRole("alertdialog")
      .getByRole("button", { name: "Retry same request", exact: true })
      .click()
    await pageC.waitForURL(/\/dashboard\/services\/checkout\//u, {
      timeout: 90000,
    })
    await pageC
      .locator("[data-managed-checkout]")
      .getByText(
        "Payment is currently unavailable. No payment has been collected and no work has started.",
        { exact: true }
      )
      .waitFor({ timeout: 90000 })
    assert.equal(attempts.length, 2)
    assert.deepEqual(attempts[0], attempts[1])
    const accepted = await getOffer(sent.offerId, client)
    assert(accepted.checkoutSessionId)
    const checkoutId = accepted.checkoutSessionId
    const duplicate = await post(
      client,
      origin,
      `/api/v1/service-offers/${sent.offerId}/accept`,
      actionBody
    )
    assert.equal(duplicate.status(), 200)
    assert.equal((await duplicate.json()).data.checkoutSessionId, checkoutId)
    for (const context of [provider, attacker]) {
      assert.equal(
        (
          await context.request.get(
            `${origin}/api/v1/checkout-sessions/${checkoutId}`
          )
        ).status(),
        404
      )
      assert.equal(
        (
          await context.request.get(
            `${origin}/api/v1/checkout-sessions/${randomUUID()}`
          )
        ).status(),
        404
      )
    }
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ offerId: sent.offerId }),
      1
    )
    pass(
      "actual-accept-commit-lost-response-same-immutable-request-retry-one-unpaid-checkout"
    )
    const screenshot = async (page: Page, name: string) => {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1
        ),
        `overflow ${name}`
      )
      assert.equal(await page.locator('input[type="file"]').count(), 0)
      const file = path.join(output, `${name}.png`)
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await page.screenshot({
        path: file,
        fullPage: true,
        animations: "disabled",
      })
      receipt.screenshots.push(file)
      save()
    }
    await screenshot(pageC, "checkout-en-desktop")
    // Security/lifecycle assertions always run. Framework stabilization can use
    // EN light desktop + AR dark mobile without repeating the full UI matrix.
    for (const locale of ["en", "ar"] as const)
      for (const theme of ["light", "dark"] as const)
        for (const viewport of [
          { width: 390, height: 844 },
          { width: 768, height: 1024 },
          { width: 1440, height: 900 },
        ]) {
          if (
            focusedVisual &&
            !(
              locale === "en" &&
              theme === "light" &&
              viewport.width === 1440
            ) &&
            !(locale === "ar" && theme === "dark" && viewport.width === 390)
          )
            continue
          await pageC.setViewportSize(viewport)
          await pageC.evaluate((value) => {
            localStorage.setItem("jnbk-theme", value)
            document.cookie = `jnbk-theme=${value}; Path=/; SameSite=Lax`
          }, theme)
          await pageC.goto(
            `${origin}/${locale}/dashboard/messages?conversation=${conversationId}`,
            { waitUntil: "domcontentloaded", timeout: 90000 }
          )
          const copy = getManagedOfferCopy(locale)
          const matrixCard = pageC
            .locator(`[data-managed-offer-id="${sent.offerId}"]`)
            .first()
          await matrixCard
            .getByRole("button", { name: copy.inspect, exact: true })
            .waitFor({ timeout: 90000 })
          await matrixCard
            .getByRole("button", { name: copy.inspect, exact: true })
            .click()
          await pageC
            .getByRole("dialog")
            .getByText(copy.acceptedNotice, { exact: true })
            .waitFor()
          assert(
            await pageC.evaluate(() =>
              Boolean(document.activeElement?.closest('[role="dialog"]'))
            ),
            "focus enters dialog"
          )
          assert.equal(
            await pageC.locator("html").getAttribute("dir"),
            locale === "ar" ? "rtl" : "ltr"
          )
          assert(
            await pageC
              .locator("html")
              .evaluate(
                (html, expected) => html.classList.contains(expected),
                theme
              )
          )
          assert(
            await pageC.evaluate(
              () => matchMedia("(prefers-reduced-motion: reduce)").matches
            )
          )
          await screenshot(
            pageC,
            `offer-${locale}-${theme}-${viewport.width}x${viewport.height}`
          )
          await pageC.keyboard.press("Escape")
          await eventually(
            () =>
              pageC
                .getByRole("dialog")
                .count()
                .then((n) => n === 0),
            "escape closes detail"
          )
          assert(
            await pageC.evaluate(
              () => document.activeElement instanceof HTMLButtonElement
            ),
            "focus returns to invoking button"
          )
          await pageC
            .getByRole("textbox", {
              name: locale === "ar" ? "اكتب رسالة" : "Write a message",
              exact: true,
            })
            .focus()
          assert(await pageC.locator("textarea").last().isVisible())
          if (viewport.width === 390) {
            // Emulate the reduced visual space of a software keyboard; this is
            // a browser viewport check, not a physical mobile-device claim.
            await pageC.setViewportSize({ width: 390, height: 500 })
            const composer = pageC.getByRole("textbox", {
              name: locale === "ar" ? "اكتب رسالة" : "Write a message",
              exact: true,
            })
            await composer.scrollIntoViewIfNeeded()
            await composer.focus()
            const bounds = await composer.boundingBox()
            assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 501)
            await screenshot(pageC, `composer-${locale}-${theme}-390x500`)
          }
        }
    pass(
      focusedVisual
        ? "actual-en-desktop-ar-mobile-offer-ui-no-overflow-no-upload-reduced-motion"
        : "actual-en-ar-light-dark-12-viewports-offer-ui-no-overflow-no-upload-reduced-motion"
    )
    const createSent = async (title: string, expiresAt?: string) => {
      const response = await post(provider, origin, createPath, {
        terms: syntheticOfferTerms(new Date(), {
          title,
          ...(expiresAt ? { expiresAt } : {}),
        }),
      })
      assert.equal(response.status(), 201, await response.text())
      const created = (await response.json())
        .data as ManagedOfferCommandResultV1
      const current = await getOffer(created.offerId)
      const send = await post(
        provider,
        origin,
        `/api/v1/service-offers/${current.offerId}/send`,
        { expectedVersion: current.version, snapshotHash: null }
      )
      assert.equal(send.status(), 200, await send.text())
      return getOffer(current.offerId, client)
    }
    // Each scenario starts from actual route-created terms. No response projections are mocked.
    const declined = await createSent("Decline lifecycle proof")
    const withdrawn = await createSent("Withdrawal lifecycle proof")
    const replaced = await createSent("Original revision proof")
    const uiAction = async (
      page: Page,
      offer: ManagedOfferV1,
      action: "decline" | "withdraw" | "revise" | "send"
    ) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(
        `${origin}/en/dashboard/messages?conversation=${conversationId}`,
        { waitUntil: "domcontentloaded" }
      )
      await page
        .getByRole("button", { name: "Offer history", exact: true })
        .click()
      await page
        .getByRole("dialog")
        .locator(`[data-managed-offer-id="${offer.offerId}"]`)
        .getByRole("button", { name: "View offer", exact: true })
        .click()
      await page
        .getByRole("dialog")
        .getByRole("button", {
          name: getManagedOfferCopy("en")[action],
          exact: true,
        })
        .click()
      const response = page.waitForResponse(
        (res) =>
          res.url().endsWith(`/service-offers/${offer.offerId}/${action}`) &&
          res.request().method() === "POST"
      )
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm", exact: true })
        .click()
      const completed = await response
      assert.equal(completed.status(), 200, await completed.text())
      return (await completed.json()).data as ManagedOfferCommandResultV1
    }
    await uiAction(pageC, declined, "decline")
    await uiAction(pageP, withdrawn, "withdraw")
    const revised = await uiAction(pageP, replaced, "revise")
    const newDraft = await getOffer(revised.offerId)
    assert.equal((await getOffer(replaced.offerId, client)).state, "sent")
    assert.equal(
      (
        await client.request.get(
          `${origin}/api/v1/service-offers/${newDraft.offerId}`
        )
      ).status(),
      404
    )
    await uiAction(pageP, newDraft, "send")
    assert.equal((await getOffer(replaced.offerId, client)).state, "superseded")
    const expired = await createSent(
      "Expiry lifecycle proof",
      new Date(Date.now() + 6000).toISOString()
    )
    await eventually(
      async () => (await getOffer(expired.offerId, client)).state === "expired",
      "server expiry",
      15000
    )
    for (const old of [declined, withdrawn, replaced, expired])
      assert.equal(
        (
          await post(
            client,
            origin,
            `/api/v1/service-offers/${old.offerId}/accept`,
            { expectedVersion: old.version, snapshotHash: old.snapshotHash }
          )
        ).status(),
        409
      )
    await pageC.setViewportSize({ width: 390, height: 844 })
    await pageC.goto(
      `${origin}/ar/dashboard/messages?conversation=${conversationId}`,
      { waitUntil: "domcontentloaded" }
    )
    await pageC.getByRole("button", { name: "سجل العروض", exact: true }).click()
    for (const [offer, state] of [
      [declined, "declined"],
      [withdrawn, "withdrawn"],
      [replaced, "superseded"],
      [expired, "expired"],
    ] as const)
      await pageC
        .getByRole("dialog")
        .locator(`[data-managed-offer-id="${offer.offerId}"]`)
        .getByText(getManagedOfferCopy("ar").states[state], { exact: true })
        .waitFor()
    await screenshot(pageC, "offer-ar-mobile-lifecycle-history")
    pass(
      "real-routes-and-browser-declined-withdrawn-expired-replaced-revisions"
    )
    const checkoutRaw = await mongo.db
      .collection("checkout_sessions")
      .findOne({ _id: checkoutId as never })
    assert(checkoutRaw)
    assert.equal(checkoutRaw.snapshotHash, sent.snapshotHash)
    assert.deepEqual(checkoutRaw.snapshot.terms, sent.terms)
    for (const collection of [
      "payments",
      "payment_intents",
      "refunds",
      "settlements",
      "service_engagements",
      "ledger_entries",
    ])
      assert.equal(
        await mongo.db.collection(collection).countDocuments(),
        0,
        collection
      )
    assert.equal(receipt.screenshots.length, focusedVisual ? 5 : 18)
    assert.equal(receipt.externalRequests.length, 0)
    assert.equal(
      receipt.consoleErrors.length,
      0,
      JSON.stringify(receipt.consoleErrors)
    )
    pass(
      "immutable-accepted-snapshot-no-payments-engagements-or-external-provider-requests"
    )
  } catch (error) {
    for (const [page, name] of [
      [providerPage, "provider-failure"],
      [clientPage, "client-failure"],
    ] as const)
      if (page && !page.isClosed()) {
        const file = path.join(output, `${name}.png`)
        await page
          .screenshot({ path: file, fullPage: true })
          .catch(() => undefined)
        receipt.screenshots.push(file)
      }
    throw error
  } finally {
    socket?.removeAllListeners()
    socket?.disconnect()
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
    receipt.cleanup =
      mongo.process.exitCode !== null || mongo.process.signalCode !== null
    save()
    process.stdout.write(
      `P5D browser receipt: ${path.join(output, "receipt.json")}\n`
    )
    assert(receipt.cleanup, "Owned Mongo process must exit")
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
