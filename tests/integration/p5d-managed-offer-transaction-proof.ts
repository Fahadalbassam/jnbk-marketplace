import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import { once } from "node:events"
import path from "node:path"
createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const {
  syntheticManagedOfferPolicy,
  syntheticOfferTerms,
  seedSyntheticManagedBeneficiary,
} = await import("../helpers/managed-offer-fixtures")
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function main() {
  fixtures.configureTestProcess(await fixtures.freePort())
  const mongo = await fixtures.startDisposableMongo()
  assert.match(
    mongo.uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/jnbk_v2_test\?replicaSet=rs0&directConnection=true$/u
  )
  const output = path.resolve(
    "tmp/p5d-managed-offer-transaction-proof",
    mongo.runId
  )
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: mongo.runId,
    mongo: mongo.uri,
    mongoPid: mongo.process.pid,
    mongoRoot: mongo.root,
    assertions: [] as string[],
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
  let disposeMongo: (() => void) | undefined,
    disposePolicy: (() => void) | undefined
  try {
    disposeMongo = (
      await import("@/lib/db/browser-proof-client-seam")
    ).installBrowserProofMongoClient(mongo.client)
    await fixtures.seedDatabase(mongo.db)
    await seedSyntheticManagedBeneficiary(mongo.db, fixtures.PROVIDER_B_ID)
    const { INDEX_MANIFEST } = await import("@/lib/db/index-manifest")
    for (const entry of INDEX_MANIFEST.filter((row) =>
      [
        "offers",
        "checkout_sessions",
        "seller_settlement_beneficiaries",
        "notifications",
      ].includes(row.collection)
    ))
      await mongo.db.collection(entry.collection).createIndex(entry.keys, {
        name: entry.name,
        ...(entry.unique === undefined ? {} : { unique: entry.unique }),
        ...(entry.partialFilterExpression
          ? { partialFilterExpression: entry.partialFilterExpression }
          : {}),
        ...(entry.expireAfterSeconds === undefined
          ? {}
          : { expireAfterSeconds: entry.expireAfterSeconds }),
      })
    const { loadConfig } = await import("@/lib/config")
    const { parseInternalUserId } = await import("@/lib/db/object-id")
    const { createConversationApplication } =
      await import("@/lib/api/v1/conversation-route")
    const { startServiceInquiry } =
      await import("@/lib/services/conversations/conversation-application")
    const { ManagedServiceOfferRepository } =
      await import("@/lib/db/repositories/managed-service-offer.repository")
    const { ManagedServiceAuthorityRepository } =
      await import("@/lib/db/repositories/managed-service-authority.repository")
    const app = await import("@/lib/services/offers/managed-offer-application")
    const { digestCanonicalRequest } =
      await import("@/lib/api/v1/unsafe-command-idempotency")
    const seam =
      await import("@/lib/services/offers/managed-offer-test-policy-seam")
    const config = loadConfig(),
      conversations = await createConversationApplication({ config })
    const context = async (userId: string) => {
      const session = await mongo.db.collection("sessions").findOne({ userId })
      assert(session)
      return {
        requestId: randomUUID(),
        correlationId: randomUUID(),
        actorUserId: parseInternalUserId(userId),
        securityVersion: 1,
        sessionRef: String(session._id),
      }
    }
    const client = await context(fixtures.CLIENT_A_ID),
      provider = await context(fixtures.PROVIDER_B_ID),
      attacker = await context(fixtures.ATTACKER_C_ID)
    const start = await startServiceInquiry(
      client,
      {
        context: { type: "service", id: fixtures.SERVICE_ID },
        clientEventId: randomUUID(),
      },
      digestCanonicalRequest(randomUUID()),
      conversations
    )
    assert(start.ok, JSON.stringify(start))
    const conversationId = start.value.conversationId
    const head = await mongo.db
      .collection("services")
      .findOne({ _id: fixtures.SERVICE_ID as never })
    assert(head && typeof head.activeCategoryKey === "string")
    const policy = syntheticManagedOfferPolicy(new Date(), [
      head.activeCategoryKey,
    ])
    const offers = new ManagedServiceOfferRepository({ db: mongo.db })
    const deps: import("@/lib/services/offers/managed-offer-application").ManagedOfferDependencies =
      {
        client: mongo.client,
        offers,
        authority: new ManagedServiceAuthorityRepository(mongo.db),
        conversations: { ...conversations, managedOffers: offers },
        policy: () => seam.resolveManagedOfferTestPolicy(mongo.client),
        ownedTestPolicy: true,
        environment: "test",
        now: () => new Date(),
      }
    const key = () => digestCanonicalRequest(randomUUID())
    const create = (terms = syntheticOfferTerms(new Date())) =>
      app.createManagedOffer(provider, conversationId, { terms }, key(), deps)
    const ok = <T>(
      result: import("@/lib/services/offers/managed-offer-application").ManagedOfferResult<T>
    ): T => {
      assert(result.ok, JSON.stringify(result))
      return result.value
    }
    const get = async (id: string, actor = provider) =>
      ok(await app.readManagedOffer(actor, id, deps))
    const command = async (
      id: string,
      action: import("@/lib/contracts/services/managed-offer-v1").ManagedOfferAction,
      actor = provider,
      commandKey = key()
    ) => {
      const current = await get(id, actor)
      return app.commandManagedOffer(
        actor,
        id,
        action,
        {
          expectedVersion: current.version,
          snapshotHash: current.snapshotHash,
        },
        commandKey,
        deps
      )
    }
    assert.deepEqual(await create(), { ok: false, code: "POLICY_UNAVAILABLE" })
    assert.equal(await mongo.db.collection("offers").countDocuments(), 0)
    assert.equal(seam.resolveManagedOfferTestPolicy(mongo.client), null)
    disposePolicy = seam.installManagedOfferTestPolicy(mongo.client, policy)
    pass("missing-policy-and-env-alone-deny-before-commercial-writes")
    const created = ok(await create())
    assert.equal(
      (await app.readManagedOffer(client, created.offerId, deps)).ok,
      false
    )
    assert.equal(
      (await app.readManagedOffer(attacker, created.offerId, deps)).ok,
      false
    )
    assert.equal(
      ok(await app.listManagedOffers(client, conversationId, null, deps)).items
        .length,
      0
    )
    const draft = await get(created.offerId)
    ok(
      await app.commandManagedOffer(
        provider,
        draft.offerId,
        "edit",
        {
          expectedVersion: draft.version,
          terms: syntheticOfferTerms(new Date(), {
            title: "Approved custom scope",
          }),
        },
        key(),
        deps
      )
    )
    const sent = ok(await command(draft.offerId, "send"))
    const visible = await get(sent.offerId, client)
    assert.equal(visible.terms.title, "Approved custom scope")
    assert.equal(visible.terms.subtotal.amountMinor, "125050")
    assert(!JSON.stringify(visible).includes(fixtures.PROVIDER_B_ID))
    pass("provider-draft-private-edit-send-immutable-client-projection")
    const acceptBody = {
        expectedVersion: visible.version,
        snapshotHash: visible.snapshotHash,
      },
      acceptKey = key()
    const [acceptA, acceptB, acceptSameKey] = await Promise.all([
      app.commandManagedOffer(
        client,
        visible.offerId,
        "accept",
        acceptBody,
        acceptKey,
        deps
      ),
      app.commandManagedOffer(
        client,
        visible.offerId,
        "accept",
        acceptBody,
        key(),
        deps
      ),
      app.commandManagedOffer(
        client,
        visible.offerId,
        "accept",
        acceptBody,
        acceptKey,
        deps
      ),
    ])
    const accepted = ok(acceptA),
      duplicate = ok(acceptB)
    assert.equal(accepted.checkoutSessionId, duplicate.checkoutSessionId)
    assert.equal(
      accepted.checkoutSessionId,
      ok(acceptSameKey).checkoutSessionId
    )
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ offerId: visible.offerId }),
      1
    )
    assert.equal(
      ok(
        await app.commandManagedOffer(
          client,
          visible.offerId,
          "accept",
          acceptBody,
          acceptKey,
          deps
        )
      ).checkoutSessionId,
      accepted.checkoutSessionId
    )
    assert.equal(
      (
        await app.commandManagedOffer(
          client,
          visible.offerId,
          "accept",
          { ...acceptBody, snapshotHash: `sha256:${"f".repeat(64)}` },
          acceptKey,
          deps
        )
      ).ok,
      false
    )
    assert(accepted.checkoutSessionId)
    const checkout = ok(
      await app.readManagedCheckout(client, accepted.checkoutSessionId, deps)
    )
    assert.equal(checkout.state, "draft")
    assert.equal(checkout.payableTotal, null)
    assert.equal(checkout.paymentReadiness, "unavailable")
    assert.equal(
      (await app.readManagedCheckout(attacker, checkout.sessionId, deps)).ok,
      false
    )
    assert.equal(
      (await app.readManagedCheckout(provider, checkout.sessionId, deps)).ok,
      false
    )
    pass(
      "simultaneous-acceptance-one-checkout-same-and-different-key-convergence"
    )
    ok(
      await app.cancelManagedCheckout(
        client,
        checkout.sessionId,
        {
          expectedVersion: checkout.version,
          snapshotHash: checkout.snapshotHash,
        },
        key(),
        deps
      )
    )
    assert.equal(
      ok(await app.readManagedCheckout(client, checkout.sessionId, deps)).state,
      "cancelled"
    )
    assert.equal(
      ok(
        await app.commandManagedOffer(
          client,
          visible.offerId,
          "accept",
          acceptBody,
          acceptKey,
          deps
        )
      ).checkoutSessionId,
      checkout.sessionId
    )
    assert.equal((await command(visible.offerId, "revise")).ok, false)
    pass(
      "checkout-cancellation-terminal-accepted-snapshot-replay-no-reactivation"
    )
    const retainedOffer = await mongo.db.collection("offers").findOne({
      _id: visible.offerId as never,
    })
    const retainedCheckout = await mongo.db
      .collection("checkout_sessions")
      .findOne({
        _id: checkout.sessionId as never,
      })
    assert(retainedOffer && retainedCheckout)
    const completedCommands = await mongo.db
      .collection("unsafe_command_idempotency")
      .find({
        commerceDomain: "services_managed",
        "safeResponseRef.offerId": visible.offerId,
      })
      .toArray()
    assert(completedCommands.length >= 6)
    for (const row of completedCommands) {
      assert(row.retention.purgeAfter <= retainedOffer.retention.purgeAfter)
      if (row.safeResponseRef.checkoutSessionId)
        assert(
          row.retention.purgeAfter <= retainedCheckout.retention.purgeAfter
        )
    }
    for (const action of ["offer.accept", "checkout.cancel"] as const) {
      const audit = await mongo.db.collection("audit_events").findOne({
        actionCode: `managed.service.${action}`,
        offerId: visible.offerId,
      })
      assert(audit)
      assert.equal(
        audit.targetType,
        action === "offer.accept" ? "managed_service_offer" : "checkout_session"
      )
      assert.equal(
        audit.targetId,
        action === "offer.accept" ? visible.offerId : checkout.sessionId
      )
    }
    pass(
      "late-command-retention-capped-to-real-offer-checkout-horizons-and-audit-targets"
    )
    for (const opposing of ["withdraw", "decline"] as const) {
      const row = ok(await create())
      ok(await command(row.offerId, "send"))
      const current = await get(row.offerId, client)
      const body = {
        expectedVersion: current.version,
        snapshotHash: current.snapshotHash,
      }
      const results = await Promise.all([
        app.commandManagedOffer(
          client,
          row.offerId,
          "accept",
          body,
          key(),
          deps
        ),
        app.commandManagedOffer(
          opposing === "decline" ? client : provider,
          row.offerId,
          opposing,
          body,
          key(),
          deps
        ),
      ])
      assert.equal(results.filter((r) => r.ok).length, 1)
      const final = await get(row.offerId, client)
      assert.equal(
        await mongo.db
          .collection("checkout_sessions")
          .countDocuments({ offerId: row.offerId }),
        final.state === "accepted" ? 1 : 0
      )
      pass(`accept-versus-${opposing}-one-compatible-winner`)
    }
    const old = ok(await create())
    ok(await command(old.offerId, "send"))
    const revised = ok(await command(old.offerId, "revise"))
    assert.equal((await get(old.offerId, client)).state, "sent")
    assert.equal(
      (await app.readManagedOffer(client, revised.offerId, deps)).ok,
      false
    )
    ok(await command(revised.offerId, "send"))
    assert.equal((await get(old.offerId, client)).state, "superseded")
    assert.equal((await command(old.offerId, "accept", client)).ok, false)
    pass("private-revision-does-not-supersede-until-atomic-replacement-send")
    const counts = async () => {
      const result: Record<string, number> = {}
      for (const name of [
        "offers",
        "checkout_sessions",
        "audit_events",
        "messages",
        "notifications",
        "unsafe_command_idempotency",
      ])
        result[name] = await mongo.db.collection(name).countDocuments()
      return result
    }
    const capture = await counts()
    for (const unavailable of [
      null,
      { ...policy, validUntil: new Date(Date.now() - 1000).toISOString() },
    ]) {
      const result = await app.createManagedOffer(
        provider,
        conversationId,
        { terms: syntheticOfferTerms(new Date()) },
        key(),
        { ...deps, policy: () => unavailable }
      )
      assert.deepEqual(result, { ok: false, code: "POLICY_UNAVAILABLE" })
      assert.deepEqual(await counts(), capture)
    }
    assert.deepEqual(
      await app.createManagedOffer(
        provider,
        conversationId,
        { terms: syntheticOfferTerms(new Date()) },
        key(),
        { ...deps, environment: "production", policy: () => policy }
      ),
      { ok: false, code: "POLICY_UNAVAILABLE" }
    )
    assert.deepEqual(await counts(), capture)
    pass(
      "missing-expired-synthetic-as-production-policy-denied-with-zero-commercial-writes"
    )
    // Failure injection replaces only the task-owned repository instance. Each
    // operation first performs its real Mongo write before the injected failure.
    for (const stage of ["checkout", "audit", "activity", "outbox"] as const) {
      const row = ok(await create())
      ok(await command(row.offerId, "send"))
      const current = await get(row.offerId, client),
        before = await counts()
      const beforeRaw = await mongo.db
        .collection("offers")
        .findOne({ _id: row.offerId as never })
      const faultyOffers = new ManagedServiceOfferRepository({ db: mongo.db })
      const faultyConversation = await createConversationApplication({ config })
      const target =
        stage === "checkout" || stage === "audit"
          ? faultyOffers
          : stage === "activity"
            ? faultyConversation.messages
            : faultyConversation.outbox
      const method =
        stage === "checkout"
          ? "insertCheckout"
          : stage === "audit"
            ? "audit"
            : stage === "activity"
              ? "insert"
              : "insertIntent"
      const instance = target as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >
      const original = instance[method]!.bind(target)
      Object.defineProperty(target, method, {
        value: async (...args: unknown[]) => {
          await original(...args)
          throw new Error(`Synthetic ${stage} rollback fault`)
        },
      })
      const result = await app.commandManagedOffer(
        client,
        row.offerId,
        "accept",
        {
          expectedVersion: current.version,
          snapshotHash: current.snapshotHash,
        },
        key(),
        {
          ...deps,
          offers: faultyOffers,
          conversations: { ...faultyConversation, managedOffers: faultyOffers },
        }
      )
      assert.equal(result.ok, false)
      assert.deepEqual(await counts(), before)
      assert.deepEqual(
        await mongo.db
          .collection("offers")
          .findOne({ _id: row.offerId as never }),
        beforeRaw
      )
      pass(
        `forced-${stage}-failure-rolls-back-all-commercial-and-message-writes`
      )
    }
    const raceOld = ok(await create())
    ok(await command(raceOld.offerId, "send"))
    const replacement = ok(await command(raceOld.offerId, "revise")),
      oldView = await get(raceOld.offerId, client),
      nextView = await get(replacement.offerId)
    const race = await Promise.all([
      app.commandManagedOffer(
        client,
        raceOld.offerId,
        "accept",
        {
          expectedVersion: oldView.version,
          snapshotHash: oldView.snapshotHash,
        },
        key(),
        deps
      ),
      app.commandManagedOffer(
        provider,
        replacement.offerId,
        "send",
        { expectedVersion: nextView.version, snapshotHash: null },
        key(),
        deps
      ),
    ])
    assert.equal(race.filter((result) => result.ok).length, 1)
    const priorAfter = await get(raceOld.offerId, client),
      nextAfter = await get(replacement.offerId)
    assert(
      priorAfter.state === "accepted"
        ? nextAfter.state === "draft"
        : priorAfter.state === "superseded" && nextAfter.state === "sent"
    )
    pass("accept-versus-replacement-one-compatible-winner")
    const expiring = ok(
      await create(
        syntheticOfferTerms(new Date(), {
          expiresAt: new Date(Date.now() + 1500).toISOString(),
        })
      )
    )
    ok(await command(expiring.offerId, "send"))
    const expiringView = await get(expiring.offerId, client)
    let resolveBarrier!: () => void, releaseBarrier!: () => void
    const reached = new Promise<void>((resolve) => {
        resolveBarrier = resolve
      }),
      released = new Promise<void>((resolve) => {
        releaseBarrier = resolve
      })
    const pausedAuthority = new ManagedServiceAuthorityRepository(mongo.db),
      originalResolve = pausedAuthority.resolve.bind(pausedAuthority)
    Object.defineProperty(pausedAuthority, "resolve", {
      value: async (...args: Parameters<typeof originalResolve>) => {
        const authority = await originalResolve(...args)
        resolveBarrier()
        await released
        return authority
      },
    })
    const expiryAttempt = app.commandManagedOffer(
      client,
      expiring.offerId,
      "accept",
      {
        expectedVersion: expiringView.version,
        snapshotHash: expiringView.snapshotHash,
      },
      key(),
      { ...deps, authority: pausedAuthority }
    )
    await reached
    await delay(
      Math.max(0, Date.parse(expiringView.terms.expiresAt) - Date.now()) + 30
    )
    releaseBarrier()
    assert.equal((await expiryAttempt).ok, false)
    assert.equal((await get(expiring.offerId, client)).state, "expired")
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ offerId: expiring.offerId }),
      0
    )
    pass("accept-crossing-server-expiry-after-eligibility-read-is-rejected")
    const suspendedOffer = ok(await create())
    ok(await command(suspendedOffer.offerId, "send"))
    const suspensionView = await get(suspendedOffer.offerId, client)
    let sawAuthority!: () => void,
      releaseAuthority!: () => void,
      firstRead = true
    const authorityRead = new Promise<void>((resolve) => {
        sawAuthority = resolve
      }),
      authorityRelease = new Promise<void>((resolve) => {
        releaseAuthority = resolve
      })
    const raceAuthority = new ManagedServiceAuthorityRepository(mongo.db),
      raceResolve = raceAuthority.resolve.bind(raceAuthority)
    Object.defineProperty(raceAuthority, "resolve", {
      value: async (...args: Parameters<typeof raceResolve>) => {
        const result = await raceResolve(...args)
        if (firstRead) {
          firstRead = false
          sawAuthority()
          await authorityRelease
        }
        return result
      },
    })
    const suspensionAttempt = app.commandManagedOffer(
      client,
      suspendedOffer.offerId,
      "accept",
      {
        expectedVersion: suspensionView.version,
        snapshotHash: suspensionView.snapshotHash,
      },
      key(),
      { ...deps, authority: raceAuthority }
    )
    await authorityRead
    await mongo.db
      .collection("users")
      .updateOne(
        { _id: fixtures.PROVIDER_B_ID as never },
        { $set: { accountState: "suspended" }, $inc: { version: 1 } }
      )
    releaseAuthority()
    assert.equal((await suspensionAttempt).ok, false)
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ offerId: suspendedOffer.offerId }),
      0
    )
    assert.equal(
      (await get(suspendedOffer.offerId, client)).capabilities.includes(
        "accept"
      ),
      false
    )
    await mongo.db
      .collection("users")
      .updateOne(
        { _id: fixtures.PROVIDER_B_ID as never },
        { $set: { accountState: "enabled" }, $inc: { version: 1 } }
      )
    pass(
      "provider-suspension-between-read-and-fence-conflicts-and-retries-fail-closed"
    )
    await mongo.db
      .collection("services")
      .updateOne(
        { _id: fixtures.SERVICE_ID as never },
        { $set: { visibilityState: "PAUSED" }, $inc: { version: 1 } }
      )
    assert.deepEqual(await create(), {
      ok: false,
      code: "COMMERCE_UNAVAILABLE",
    })
    assert.equal(
      (await get(suspendedOffer.offerId, client)).capabilities.includes(
        "accept"
      ),
      false
    )
    await mongo.db
      .collection("services")
      .updateOne(
        { _id: fixtures.SERVICE_ID as never },
        { $set: { visibilityState: "ACTIVE" }, $inc: { version: 1 } }
      )
    pass("paused-source-remains-readable-but-denies-new-commercial-actions")
    const messages = await mongo.db
      .collection("messages")
      .find({ conversationId, structuredReference: { $exists: true } })
      .toArray()
    assert(messages.length > 0)
    for (const message of messages) {
      const offer = await mongo.db
        .collection("offers")
        .findOne({ _id: message.structuredReference.offerId })
      assert.equal(
        offer?.snapshotHash,
        message.structuredReference.snapshotHash
      )
      assert(["New offer", "Offer updated"].includes(message.body))
    }
    for (const collection of [
      "payments",
      "payment_intents",
      "service_engagements",
      "refunds",
      "settlements",
      "ledger_entries",
    ])
      assert.equal(await mongo.db.collection(collection).countDocuments(), 0)
    pass(
      "structured-message-references-committed-offer-no-payment-or-active-engagement"
    )
  } finally {
    disposePolicy?.()
    disposeMongo?.()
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
    process.stdout.write(
      `P5D transaction receipt: ${path.join(output, "receipt.json")}\n`
    )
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
