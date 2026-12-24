import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import { once } from "node:events"
import path from "node:path"
import { chromium, type BrowserContext, type Page } from "playwright"
import type { DbOptions } from "mongodb"
createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
createRequire(import.meta.url)("next/dist/server/node-environment-baseline")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const { fulfillmentCheckout } =
  await import("../helpers/p5g-fulfillment-fixtures")
const { checkoutRequest, syntheticCheckoutPolicy } =
  await import("../helpers/general-checkout-fixtures")
const { requirementsPublication } =
  await import("../helpers/requirements-fixtures")
const {
  seedSyntheticManagedBeneficiary,
  syntheticManagedOfferPolicy,
  syntheticOfferTerms,
} = await import("../helpers/managed-offer-fixtures")
const { SERVICE_FULFILLMENT_MODES } =
  await import("@/lib/contracts/services/service-fulfillment-v1")
const { mapServiceGigHeadToDocument } =
  await import("@/lib/db/repositories/service-gig-document")
const { mapServicePublicationV2ToDocument } =
  await import("@/lib/db/repositories/service-publication-document")
const { createServiceGigHeadRecord, FIXED_TIME } =
  await import("../unit/db/service-gig-test-fixtures")
const { getServiceFulfillmentCopy } =
  await import("@/lib/i18n/service-fulfillment")
const { getServiceCheckoutCopy } = await import("@/lib/i18n/service-checkout")
const { ACTIVE_INDEX_MANIFEST, INDEX_MANIFEST } =
  await import("@/lib/db/index-manifest")
const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))
function ok<T>(
  result: { ok: true; value: T } | { ok: false; code: string }
): T {
  assert(result.ok, result.ok ? "" : result.code)
  return result.value
}
async function post(
  context: BrowserContext,
  origin: string,
  route: string,
  body: unknown
) {
  const csrf = await context.request.get(`${origin}/api/v1/security/csrf`, {
    timeout: 120000,
  })
  assert.equal(csrf.status(), 200)
  return context.request.post(origin + route, {
    timeout: 120000,
    headers: {
      Origin: origin,
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Mode": "cors",
      "X-JNBK-CSRF": (await csrf.json()).data.csrfToken,
      "Idempotency-Key": randomUUID(),
    },
    data: body,
  })
}

async function main() {
  const port = await fixtures.freePort()
  fixtures.configureTestProcess(port)
  const mongo = await fixtures.startDisposableMongo(),
    physicalName = `p5g_${mongo.runId}`
  const originalDb = mongo.client.db.bind(mongo.client),
    db = originalDb(physicalName)
  Object.defineProperty(mongo.client, "db", {
    configurable: true,
    value: (name?: string, options?: DbOptions) =>
      originalDb(
        !name || name === "jnbk_v2_test" ? physicalName : name,
        options
      ),
  })
  assert.match(
    mongo.uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/jnbk_v2_test\?replicaSet=rs0&directConnection=true$/u
  )
  const origin = `http://localhost:${port}`,
    output = path.resolve("tmp/p5g-fulfillment/runtime", mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    origin,
    mongoRoot: mongo.root,
    mongoPid: mongo.process.pid,
    database: physicalName,
    assertions: [] as string[],
    screenshots: [] as string[],
    pageErrors: [] as string[],
    externalRequests: [] as string[],
    routeFailures: [] as {
      path: string
      status: number
      reason: string | null
    }[],
    providerCalls: 0,
    atlasCalls: 0,
    otoCalls: 0,
    zoomCalls: 0,
    paymentAttempts: 0,
    capturedPayments: 0,
    engagementsCreated: 0,
    cleanup: false,
  }
  const save = () =>
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
  const pass = (name: string) => {
    receipt.assertions.push(name)
    save()
    process.stdout.write(`PASS ${name}\n`)
  }
  let server:
    | Awaited<ReturnType<typeof import("../../server").startJnbkServer>>
    | undefined
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  const disposers: (() => void)[] = []
  async function capture(page: Page, name: string) {
    assert.equal(
      await page
        .locator("nextjs-portal")
        .evaluateAll((nodes) =>
          nodes.some((n) =>
            n.shadowRoot?.querySelector("[data-nextjs-dialog-overlay]")
          )
        ),
      false
    )
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1
      ),
      "horizontal overflow"
    )
    const file = path.join(output, `${name}.png`)
    await page.screenshot({
      path: file,
      fullPage: true,
      animations: "disabled",
      style: "nextjs-portal { visibility: hidden; }",
    })
    receipt.screenshots.push(file)
    save()
  }
  try {
    disposers.push(
      (
        await import("@/lib/db/browser-proof-client-seam")
      ).installBrowserProofMongoClient(mongo.client)
    )
    const sessions = await fixtures.seedDatabase(db)
    await seedSyntheticManagedBeneficiary(db, fixtures.PROVIDER_B_ID)
    const modes = SERVICE_FULFILLMENT_MODES.map((mode) =>
      fulfillmentCheckout(mode, false, {
        serviceId: randomUUID(),
        publicationId: randomUUID(),
      })
    )
    const requiredSource = requirementsPublication("fixed")
    for (const source of [
      ...modes.map((m) => m.sourceRecord),
      requiredSource,
    ]) {
      const s = source.snapshot.snapshot
      const head = createServiceGigHeadRecord({
        serviceId: source.serviceId,
        content: s.content,
        createIdempotencyKeyDigest: source.serviceId
          .replaceAll("-", "")
          .repeat(2),
        draftState: "SUBMITTED",
        readinessState: "READY",
        moderationState: "APPROVED",
        visibilityState: "ACTIVE",
        readiness: {
          sourceDraftVersion: 1,
          contentHash: `sha256:${"1".repeat(64)}`,
          dependencyHash: `sha256:${"2".repeat(64)}`,
          issues: [],
          checkedAt: FIXED_TIME,
        },
        activePublicationId: source.publicationId,
        lastPublicationRevision: source.revision,
        activeCategoryKey: s.content.categoryKey,
        activeSkillIds: s.content.selectedSkillIds,
        activeCurrencyCode: s.startingPrice.currencyCode,
        activeStartingPriceMinor: BigInt(s.startingPrice.amountMinor),
        activePublishedAt: FIXED_TIME,
      })
      await db
        .collection("services")
        .insertOne(mapServiceGigHeadToDocument(head) as never)
      await db
        .collection("service_publications")
        .insertOne(mapServicePublicationV2ToDocument(source) as never)
    }
    for (const e of [
      ...ACTIVE_INDEX_MANIFEST,
      ...INDEX_MANIFEST.filter(
        (e) => e.name === "uq_client_briefs_managed_checkout_v2"
      ),
    ])
      await db.collection(e.collection).createIndex(e.keys, {
        name: e.name,
        ...(e.unique === undefined ? {} : { unique: e.unique }),
        ...(e.sparse === undefined ? {} : { sparse: e.sparse }),
        ...(e.partialFilterExpression
          ? { partialFilterExpression: e.partialFilterExpression }
          : {}),
        ...(e.expireAfterSeconds === undefined
          ? {}
          : { expireAfterSeconds: e.expireAfterSeconds }),
      })
    const policy = syntheticCheckoutPolicy(requiredSource.snapshot)
    policy.rules.push(
      ...modes.map((m) => syntheticCheckoutPolicy(m.publication).rules[0])
    )
    disposers.push(
      (
        await import("@/lib/services/checkout/checkout-test-policy-seam")
      ).installCheckoutTestPolicy(mongo.client, policy)
    )
    const offerPolicy = syntheticManagedOfferPolicy(new Date(), [
      modes[0].publication.snapshot.content.categoryKey!,
    ])
    disposers.push(
      (
        await import("@/lib/services/offers/managed-offer-test-policy-seam")
      ).installManagedOfferTestPolicy(mongo.client, offerPolicy)
    )
    const config = (await import("@/lib/config")).loadConfig()
    const conversations = await (
      await import("@/lib/api/v1/conversation-route")
    ).createConversationApplication({ config })
    const { ManagedServiceOfferRepository } =
      await import("@/lib/db/repositories/managed-service-offer.repository")
    const { ManagedServiceAuthorityRepository } =
      await import("@/lib/db/repositories/managed-service-authority.repository")
    const { ManagedServiceCheckoutRepository } =
      await import("@/lib/db/repositories/managed-service-checkout.repository")
    const offers = new ManagedServiceOfferRepository({ db }),
      authority = new ManagedServiceAuthorityRepository(db)
    const legacyDeps = {
      client: mongo.client,
      offers,
      authority,
      conversations: { ...conversations, managedOffers: offers },
      environment: "test" as const,
      ownedTestPolicy: true,
      policy: () => offerPolicy,
      now: () => new Date(),
    }
    const deps = {
      client: mongo.client,
      authority,
      legacy: legacyDeps,
      checkouts: new ManagedServiceCheckoutRepository({ db }),
      policy: () => policy,
      ownedTestPolicy: true,
      environment: "test" as const,
      now: () => new Date(),
    }
    const context = async (userId: string) => {
      const s = await db.collection("sessions").findOne({ userId })
      assert(s)
      return {
        requestId: randomUUID(),
        correlationId: randomUUID(),
        actorUserId: (await import("@/lib/db/object-id")).parseInternalUserId(
          userId
        ),
        securityVersion: 1,
        sessionRef: String(s._id),
      }
    }
    const buyerContext = await context(fixtures.CLIENT_A_ID),
      providerContext = await context(fixtures.PROVIDER_B_ID)
    const key = () => randomUUID().replaceAll("-", "").repeat(2)
    const app =
      await import("@/lib/services/checkout/managed-checkout-application")
    const oldApp =
      await import("@/lib/services/offers/managed-offer-application")
    const conversation = ok(
      await (
        await import("@/lib/services/conversations/conversation-application")
      ).startServiceInquiry(
        buyerContext,
        {
          context: { type: "service", id: fixtures.SERVICE_ID },
          clientEventId: randomUUID(),
        },
        key(),
        conversations
      )
    )
    const offer = ok(
      await oldApp.createManagedOffer(
        providerContext,
        conversation.conversationId,
        { terms: syntheticOfferTerms(new Date()) },
        key(),
        legacyDeps
      )
    )
    const sent = ok(
      await oldApp.commandManagedOffer(
        providerContext,
        offer.offerId,
        "send",
        { expectedVersion: offer.version, snapshotHash: offer.snapshotHash },
        key(),
        legacyDeps
      )
    )
    const accepted = ok(
      await oldApp.commandManagedOffer(
        buyerContext,
        offer.offerId,
        "accept",
        { expectedVersion: sent.version, snapshotHash: sent.snapshotHash },
        key(),
        legacyDeps
      )
    )
    assert(accepted.checkoutSessionId)
    const oldRead = ok(
      await app.readServiceCheckout(
        buyerContext,
        accepted.checkoutSessionId,
        deps,
        1
      )
    )
    assert.equal("sourceKind" in oldRead, false)
    const oldDirect = fulfillmentCheckout("DIGITAL", true).record
    await db.collection("checkout_sessions").insertOne({
      _id: oldDirect.sessionId as never,
      commerceDomain: "services_managed",
      schemaVersion: 2,
      ...oldDirect,
    })
    const oldDirectRead = ok(
      await app.readServiceCheckout(buyerContext, oldDirect.sessionId, deps)
    )
    assert(
      "snapshotHash" in oldDirectRead &&
        oldDirectRead.snapshotHash === oldDirect.snapshotHash
    )
    const created = ok(
      await app.createManagedCheckout(
        buyerContext,
        checkoutRequest(modes[0].publication),
        key(),
        deps
      )
    )
    const newRead = ok(
      await app.readServiceCheckout(buyerContext, created.sessionId, deps)
    )
    assert("schemaVersion" in newRead && newRead.schemaVersion === 3)
    const nonDigitalIds: string[] = []
    for (const m of modes.slice(1)) {
      const before = await db.collection("checkout_sessions").countDocuments()
      const blocked = await app.createManagedCheckout(
        buyerContext,
        checkoutRequest(m.publication),
        key(),
        deps
      )
      assert.deepEqual(blocked, { ok: false, code: "FULFILLMENT_UNAVAILABLE" })
      assert.equal(
        await db.collection("checkout_sessions").countDocuments(),
        before
      )
      // Read-compatibility fixture only. Production commands cannot insert this state.
      const record = {
        ...m.record,
        sessionId: randomUUID(),
        intentId: randomUUID(),
      }
      await db.collection("checkout_sessions").insertOne({
        _id: record.sessionId as never,
        commerceDomain: "services_managed",
        schemaVersion: 2,
        ...record,
      })
      const read = ok(
        await app.readServiceCheckout(buyerContext, record.sessionId, deps)
      )
      assert(
        "fulfillment" in read &&
          read.fulfillment.mode === m.record.snapshot.terms.fulfillmentMode
      )
      assert.notEqual(read.fulfillment.readiness, "READY")
      nonDigitalIds.push(record.sessionId)
    }
    pass(
      "P5D-v1-P5E-v2-new-DIGITAL-v3-and-four-gated-v3-records-coexist-with-exact-hashes"
    )
    const beforeFailure = await db
      .collection("checkout_sessions")
      .countDocuments()
    const broken = new Proxy(deps.checkouts, {
      get(target, property) {
        if (property === "insert")
          return async (...args: Parameters<typeof target.insert>) => {
            await target.insert(...args)
            throw new Error("P5G rollback proof")
          }
        const value = Reflect.get(target, property)
        return typeof value === "function" ? value.bind(target) : value
      },
    })
    assert.equal(
      (
        await app.createManagedCheckout(
          buyerContext,
          checkoutRequest(modes[0].publication),
          key(),
          { ...deps, checkouts: broken }
        )
      ).ok,
      false
    )
    assert.equal(
      await db.collection("checkout_sessions").countDocuments(),
      beforeFailure
    )
    assert.deepEqual(
      await app.createManagedCheckout(
        buyerContext,
        {
          ...checkoutRequest(modes[0].publication),
          sourceToken: `sha256:${"0".repeat(64)}`,
        },
        key(),
        deps
      ),
      { ok: false, code: "VERSION_CONFLICT" }
    )
    pass(
      "actual-transaction-rolls-back-after-insert-and-rejects-stale-source-before-write"
    )
    disposers.push(
      (
        await import("@/lib/services/requirements/requirements-test-policy-seam")
      ).installRequirementsTestPolicy(mongo.client)
    )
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
      )
    for (const c of [buyer, provider]) {
      await c.route("**/*", (route) => {
        if (new URL(route.request().url()).origin !== origin) {
          receipt.externalRequests.push(new URL(route.request().url()).origin)
          return route.abort()
        }
        return route.continue()
      })
      c.on("page", (page) =>
        page.on("pageerror", (error) => receipt.pageErrors.push(error.message))
      )
      c.on("response", (response) => {
        if (response.status() >= 400)
          receipt.routeFailures.push({
            path: new URL(response.url()).pathname,
            status: response.status(),
            reason: response.headers()["x-jnbk-requirements-reason"] ?? null,
          })
      })
    }
    // Warm read-only dev compilation before the product's bounded 15-second fetch.
    const warm = await buyer.request.get(
      `${origin}/api/v1/checkout-sessions/${created.sessionId}?representation=2`,
      { timeout: 120000 }
    )
    assert.equal(warm.status(), 200, await warm.text())
    ;(
      await import("@/lib/contracts/services/managed-checkout-v2")
    ).managedCheckoutV2Schema.parse((await warm.json()).data)
    pass("actual-HTTP-new-checkout-read-passes-strict-browser-schema")
    const page = await buyer.newPage()
    page.setDefaultTimeout(120000)
    await page.setViewportSize({ width: 1440, height: 1000 })
    const digital = modes[0].sourceRecord.serviceId,
      remote = modes[1].sourceRecord.serviceId
    await page.goto(`${origin}/en/services/${digital}`, { timeout: 120000 })
    await page
      .locator("[data-service-fulfillment]")
      .getByText(/Digital delivery/)
      .waitFor()
    pass("public-DIGITAL-mode-rendered")
    const review = page.getByRole("button", {
      name: getServiceCheckoutCopy("en").review,
      exact: true,
    })
    await review.waitFor()
    const digitalRequirements = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith("/requirements")
    )
    await review.click()
    await page.waitForURL(/\/dashboard\/services\/checkout\//, {
      timeout: 120000,
    })
    pass("DIGITAL-checkout-command-navigated")
    const digitalCheckoutId = new URL(page.url()).pathname.split("/").at(-1)!
    assert.equal((await digitalRequirements).status(), 503)
    await page.locator("[data-service-fulfillment]").waitFor()
    await capture(page, "desktop-en-digital-checkout")
    await page.goto(`${origin}/en/services/${remote}`, { timeout: 120000 })
    await page
      .locator("[data-service-fulfillment]")
      .getByText(getServiceFulfillmentCopy("en").descriptions.REMOTE_SESSION, {
        exact: true,
      })
      .waitFor()
    assert.equal(
      await page
        .getByRole("button", {
          name: getServiceCheckoutCopy("en").review,
          exact: true,
        })
        .count(),
      0
    )
    await page
      .getByText(getServiceCheckoutCopy("en").unavailable, { exact: true })
      .waitFor()
    await capture(page, "desktop-en-remote-unavailable-detail")
    const providerPage = await provider.newPage()
    providerPage.setDefaultTimeout(120000)
    await providerPage.setViewportSize({ width: 1440, height: 1000 })
    const draftResponse = await post(
      provider,
      origin,
      "/api/v1/account/services",
      {
        content: {
          contentLocale: "en",
          title: "",
          description: "",
          categoryKey: null,
          selectedSkillIds: [],
          serviceType: null,
          metadataValues: {},
          packageMode: "fixed",
          packages: [],
          extras: [],
          buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
        },
      }
    )
    assert.equal(draftResponse.status(), 201, await draftResponse.text())
    const draft = (await draftResponse.json()).data
    assert.equal(draft.content.fulfillmentIntent.mode, "DIGITAL")
    await providerPage.goto(
      `${origin}/en/dashboard/services/provider/gigs/${draft.serviceId}`,
      { timeout: 120000 }
    )
    const select = providerPage.locator("#service-fulfillment-mode")
    await select.click()
    await providerPage
      .getByRole("option", { name: "Remote session", exact: true })
      .click()
    await providerPage
      .getByText(getServiceFulfillmentCopy("en").draft, { exact: false })
      .waitFor()
    await capture(providerPage, "desktop-en-wizard-remote")
    // Save the bounded choice through the actual owner command with current CAS.
    const patchCsrf = await provider.request.get(
      `${origin}/api/v1/security/csrf`
    )
    const patched = await provider.request.patch(
      `${origin}/api/v1/account/services/${draft.serviceId}`,
      {
        headers: {
          Origin: origin,
          "Sec-Fetch-Site": "same-origin",
          "X-JNBK-CSRF": (await patchCsrf.json()).data.csrfToken,
          "Idempotency-Key": randomUUID(),
        },
        data: {
          expectedVersion: draft.version,
          patch: {
            fulfillmentIntent: { schemaVersion: 1, mode: "REMOTE_SESSION" },
          },
        },
      }
    )
    assert.equal(patched.status(), 200, await patched.text())
    await providerPage.reload({ timeout: 120000 })
    await select.getByText("Remote session", { exact: true }).waitFor()
    pass(
      "real-owner-create-mode-selection-CAS-save-reload-and-DIGITAL-checkout-navigation"
    )
    for (const [width, height, locale, name] of [
      [390, 844, "ar", "mobile-ar"],
      [768, 1024, "en", "tablet-en"],
    ] as const) {
      await page.setViewportSize({ width, height })
      await page.goto(`${origin}/${locale}/services/${remote}`, {
        timeout: 120000,
      })
      await page
        .locator("[data-service-fulfillment]")
        .getByText(
          getServiceFulfillmentCopy(locale).descriptions.REMOTE_SESSION,
          { exact: true }
        )
        .waitFor()
      assert.equal(
        await page.locator("html").getAttribute("dir"),
        locale === "ar" ? "rtl" : "ltr"
      )
      await page
        .getByText(getServiceCheckoutCopy(locale).unavailable, { exact: true })
        .waitFor()
      await capture(page, `${name}-remote-detail`)
      if (locale === "ar") {
        const remoteRequirements = page.waitForResponse((response) =>
          new URL(response.url()).pathname.endsWith("/requirements")
        )
        await page.goto(
          `${origin}/ar/dashboard/services/checkout/${nonDigitalIds[0]}`,
          { timeout: 120000 }
        )
        assert.equal((await remoteRequirements).status(), 503)
        await page.locator("[data-service-fulfillment]").waitFor()
        await capture(page, "mobile-ar-remote-checkout")
        await providerPage.setViewportSize({ width, height })
        await providerPage.goto(
          `${origin}/ar/dashboard/services/provider/gigs/${draft.serviceId}`,
          { timeout: 120000 }
        )
        await providerPage
          .locator("#service-fulfillment-mode")
          .getByText(getServiceFulfillmentCopy("ar").modes.REMOTE_SESSION, {
            exact: true,
          })
          .waitFor()
        await capture(providerPage, "mobile-ar-wizard")
      }
    }
    const required = ok(
      await app.createManagedCheckout(
        buyerContext,
        checkoutRequest(requiredSource.snapshot),
        key(),
        deps
      )
    )
    await page.goto(
      `${origin}/en/dashboard/services/checkout/${required.sessionId}/requirements`,
      { timeout: 120000 }
    )
    const requirementsCopy = (await import("@/lib/i18n/requirements"))
      .REQUIREMENTS_UI_COPY.en
    await page
      .getByRole("button", { name: requirementsCopy.start, exact: true })
      .click()
    await page
      .getByRole("button", { name: requirementsCopy.save, exact: true })
      .waitFor()
    await capture(page, "tablet-en-P5F-requirements")
    pass("real-EN-desktop-AR-RTL-mobile-tablet-and-P5F-start-flow")
    for (const collection of [
      "payment_attempts",
      "payments",
      "service_engagements",
      "physical_fulfillments",
    ])
      assert.equal(await db.collection(collection).countDocuments(), 0)
    assert.deepEqual(receipt.pageErrors, [])
    assert.deepEqual(receipt.externalRequests, [])
    // These two synthetic sources intentionally have no retained P5F brief artifact.
    // Assert the exact fail-closed dependency responses, not an arbitrary HTTP failure.
    assert.deepEqual(
      receipt.routeFailures,
      [digitalCheckoutId, nonDigitalIds[0]].map((id) => ({
        path: `/api/v1/checkout-sessions/${id}/requirements`,
        status: 503,
        reason: "POLICY_UNAVAILABLE",
      }))
    )
    pass(
      "exact-synthetic-brief-artifact-unavailable-responses-and-no-unexpected-route-failures"
    )
    pass(
      "no-payment-engagement-physical-runtime-or-external-provider-side-effects"
    )
  } catch (error) {
    if (browser)
      for (const [i, page] of browser
        .contexts()
        .flatMap((c) => c.pages())
        .entries()) {
        writeFileSync(
          path.join(output, `failure-${i}.txt`),
          `${page.url()}\n${await page
            .locator("body")
            .innerText()
            .catch(() => "unavailable")}`
        )
        await page
          .screenshot({
            path: path.join(output, `failure-${i}.png`),
            fullPage: true,
          })
          .catch(() => undefined)
      }
    throw error
  } finally {
    await browser?.close()
    await server?.close()
    for (const dispose of disposers.reverse()) dispose()
    await mongo.client.close()
    mongo.process.kill("SIGTERM")
    if (mongo.process.exitCode === null && mongo.process.signalCode === null)
      await Promise.race([once(mongo.process, "exit"), delay(5000)])
    if (mongo.process.exitCode === null && mongo.process.signalCode === null) {
      mongo.process.kill("SIGKILL")
      await Promise.race([once(mongo.process, "exit"), delay(5000)])
    }
    receipt.cleanup =
      mongo.process.exitCode !== null || mongo.process.signalCode !== null
    save()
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
