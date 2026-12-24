import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { mkdirSync, writeFileSync } from "node:fs"
import { once } from "node:events"
import path from "node:path"
import type { Document, Filter, UpdateFilter } from "mongodb"
createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
const fixtures = await import("./p5c1b-inbox-browser-proof")
const { checkoutRequest, checkoutSelection } =
  await import("../helpers/general-checkout-fixtures")
const {
  seedSyntheticManagedBeneficiary,
  syntheticManagedOfferPolicy,
  syntheticOfferTerms,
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
    "tmp/p5e-general-checkout/transaction",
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
    disposePolicy: (() => void) | undefined,
    disposeLegacy: (() => void) | undefined
  try {
    disposeMongo = (
      await import("@/lib/db/browser-proof-client-seam")
    ).installBrowserProofMongoClient(mongo.client)
    await fixtures.seedDatabase(mongo.db)
    await seedSyntheticManagedBeneficiary(mongo.db, fixtures.PROVIDER_B_ID)
    const { sources, policy } = await (
      await import("./p5e-checkout-proof-fixtures")
    ).seedCheckoutSources(mongo.db)
    const fixed = sources[0].snapshot
    const { loadConfig } = await import("@/lib/config")
    const { parseInternalUserId } = await import("@/lib/db/object-id")
    const { createConversationApplication } =
      await import("@/lib/api/v1/conversation-route")
    const { startServiceInquiry } =
      await import("@/lib/services/conversations/conversation-application")
    const { ManagedServiceOfferRepository } =
      await import("@/lib/db/repositories/managed-service-offer.repository")
    const { ManagedServiceCheckoutRepository } =
      await import("@/lib/db/repositories/managed-service-checkout.repository")
    const { ManagedServiceAuthorityRepository } =
      await import("@/lib/db/repositories/managed-service-authority.repository")
    const app =
      await import("@/lib/services/checkout/managed-checkout-application")
    const oldApp =
      await import("@/lib/services/offers/managed-offer-application")
    const { digestCanonicalRequest } =
      await import("@/lib/api/v1/unsafe-command-idempotency")
    const seam =
      await import("@/lib/services/checkout/checkout-test-policy-seam")
    const legacySeam =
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
    const buyer = await context(fixtures.CLIENT_A_ID),
      provider = await context(fixtures.PROVIDER_B_ID),
      attacker = await context(fixtures.ATTACKER_C_ID)
    const offers = new ManagedServiceOfferRepository({ db: mongo.db }),
      authority = new ManagedServiceAuthorityRepository(mongo.db)
    const legacy: import("@/lib/services/offers/managed-offer-application").ManagedOfferDependencies =
      {
        client: mongo.client,
        offers,
        authority,
        conversations: { ...conversations, managedOffers: offers },
        environment: "test",
        ownedTestPolicy: true,
        policy: () => legacySeam.resolveManagedOfferTestPolicy(mongo.client),
        now: () => new Date(),
      }
    const deps: import("@/lib/services/checkout/managed-checkout-application").ManagedCheckoutDependencies =
      {
        client: mongo.client,
        checkouts: new ManagedServiceCheckoutRepository({ db: mongo.db }),
        authority,
        legacy,
        environment: "test",
        ownedTestPolicy: true,
        policy: () => seam.resolveCheckoutTestPolicy(mongo.client),
        now: () => new Date(),
      }
    const key = () => digestCanonicalRequest(randomUUID())
    const ok = <T>(
      result: { ok: true; value: T } | { ok: false; code: string }
    ): T => {
      assert(result.ok, JSON.stringify(result))
      return result.value
    }
    const direct = async (id: string, using = deps) => {
      const value = ok(await app.readServiceCheckout(buyer, id, using))
      assert("sourceKind" in value && value.sourceKind === "publication")
      return value
    }
    const collections = [
      "checkout_sessions",
      "audit_events",
      "unsafe_command_idempotency",
      "offers",
      "conversations",
      "messages",
      "notification_outbox",
    ]
    const counts = async () =>
      Object.fromEntries(
        await Promise.all(
          collections.map(async (name) => [
            name,
            await mongo.db.collection(name).countDocuments(),
          ])
        )
      )
    const initial = await counts(),
      prepareRefs = checkoutSelection(fixed)
    assert.equal(
      ok(await app.prepareManagedCheckout(buyer, prepareRefs, deps))
        .availability,
      "POLICY_UNAVAILABLE"
    )
    assert.deepEqual(
      await app.createManagedCheckout(
        buyer,
        checkoutRequest(fixed),
        key(),
        deps
      ),
      { ok: false, code: "POLICY_UNAVAILABLE" }
    )
    assert.deepEqual(await counts(), initial)
    disposePolicy = seam.installCheckoutTestPolicy(mongo.client, policy)
    const prepared = ok(
      await app.prepareManagedCheckout(buyer, prepareRefs, deps)
    )
    assert.equal(prepared.terms?.subtotal.amountMinor, "130125")
    assert.equal(prepared.terms?.delivery.estimatedWorkDays, 10)
    assert.deepEqual(await counts(), initial)
    pass(
      "preparation-and-missing-policy-produce-no-commercial-or-conversation-writes"
    )
    for (const source of sources)
      for (
        let i = 0;
        i < source.snapshot.snapshot.content.packages.length;
        i++
      ) {
        const request = checkoutRequest(source.snapshot, i),
          created = ok(
            await app.createManagedCheckout(buyer, request, key(), deps)
          )
        const read = await direct(created.sessionId)
        assert.equal(
          read.terms.kind,
          source.snapshot.snapshot.content.packageMode
        )
        assert.equal(read.terms.package.packageId, request.packageId)
        assert.deepEqual(
          read.terms.package.revisions,
          source.snapshot.snapshot.content.packages[i].revisions
        )
        assert.equal(read.paymentReadiness, "unavailable")
        assert.equal(read.payableTotal, null)
        assert.equal(read.state, "draft")
        assert(read.canCancel)
      }
    pass(
      "real-fixed-and-every-actual-one-two-three-package-create-and-owner-read"
    )
    const request = checkoutRequest(fixed),
      firstKey = key(),
      beforeRace = await counts()
    const racers = await Promise.all(
      [firstKey, firstKey, key(), key()].map((k) =>
        app.createManagedCheckout(buyer, request, k, deps)
      )
    )
    const created = ok(racers[0])
    racers.forEach((r) => assert.equal(ok(r).sessionId, created.sessionId))
    assert.equal(
      (await counts()).checkout_sessions,
      beforeRace.checkout_sessions + 1
    )
    assert.equal(
      (await counts()).unsafe_command_idempotency,
      beforeRace.unsafe_command_idempotency + 3
    )
    const frozen = await mongo.db
      .collection("checkout_sessions")
      .findOne({ _id: created.sessionId as never })
    assert(frozen)
    const replayed = ok(
      await app.createManagedCheckout(buyer, request, firstKey, deps)
    )
    assert(replayed.replayed)
    assert.equal(replayed.snapshotHash, created.snapshotHash)
    assert.deepEqual(
      await app.createManagedCheckout(
        buyer,
        { ...request, extraKeys: [] },
        firstKey,
        deps
      ),
      { ok: false, code: "IDEMPOTENCY_CONFLICT" }
    )
    assert.deepEqual(
      await app.createManagedCheckout(
        buyer,
        { ...request, extraKeys: [] },
        key(),
        deps
      ),
      { ok: false, code: "IDEMPOTENCY_CONFLICT" }
    )
    assert.notEqual(
      ok(
        await app.createManagedCheckout(
          buyer,
          { ...request, intentId: randomUUID() },
          key(),
          deps
        )
      ).sessionId,
      created.sessionId
    )
    assert.equal(
      ok(
        await app.createManagedCheckout(buyer, request, key(), {
          ...deps,
          policy: () => null,
        })
      ).sessionId,
      created.sessionId
    )
    pass(
      "same-key-and-cross-key-same-intent-races-converge-independent-intent-repeats-policy-drift-replays"
    )
    for (const actor of [provider, attacker]) {
      assert.deepEqual(
        await app.readServiceCheckout(actor, created.sessionId, deps),
        { ok: false, code: "RESOURCE_NOT_FOUND" }
      )
      assert.deepEqual(
        await app.cancelServiceCheckout(
          actor,
          created.sessionId,
          { expectedVersion: 1, snapshotHash: created.snapshotHash },
          key(),
          deps
        ),
        { ok: false, code: "RESOURCE_NOT_FOUND" }
      )
    }
    assert.equal(
      (
        await app.createManagedCheckout(
          provider,
          checkoutRequest(fixed),
          key(),
          deps
        )
      ).ok,
      false
    )
    assert.equal(
      (
        await app.createManagedCheckout(
          { ...buyer, securityVersion: 2 },
          checkoutRequest(fixed),
          key(),
          deps
        )
      ).ok,
      false
    )
    assert.equal(
      (
        await app.createManagedCheckout(
          { ...buyer, sessionRef: randomUUID() },
          checkoutRequest(fixed),
          key(),
          deps
        )
      ).ok,
      false
    )
    const projection = JSON.stringify(await direct(created.sessionId))
    for (const forbidden of [
      fixtures.PROVIDER_B_ID,
      fixtures.CLIENT_A_ID,
      "providerProfileId",
      "beneficiary",
      "iban",
      "acceptanceId",
      "capabilityCode",
      "retention",
      "requestId",
      "conversationId",
      "offerId",
      "requirementsAnswers",
    ])
      assert(!projection.includes(forbidden), forbidden)
    pass("owner-isolation-self-purchase-session-security-and-safe-projection")
    for (const invalid of [
      { ...checkoutRequest(fixed), sourceToken: `sha256:${"0".repeat(64)}` },
      {
        ...checkoutRequest(fixed),
        packageId: sources[1].snapshot.snapshot.content.packages[0].packageId,
      },
      {
        ...checkoutRequest(fixed),
        extraKeys: [sources[1].snapshot.snapshot.content.extras[0].extraKey],
      },
      {
        ...checkoutRequest(fixed),
        extraKeys: ["p5e-content-setup", "p5e-content-setup"],
      },
      { ...checkoutRequest(fixed), price: "0" },
      { ...checkoutRequest(fixed), providerUserId: fixtures.PROVIDER_B_ID },
      { ...checkoutRequest(fixed), terms: prepared.terms },
      { ...checkoutRequest(fixed), requirementsAnswers: { secret: "private" } },
    ]) {
      const before = await counts()
      assert.equal(
        (await app.createManagedCheckout(buyer, invalid, key(), deps)).ok,
        false
      )
      assert.deepEqual(await counts(), before)
    }
    pass(
      "stale-foreign-duplicate-and-forged-authority-payloads-have-zero-writes"
    )
    for (const stage of ["insert", "audit", "completeCommand"] as const) {
      const checkouts = new ManagedServiceCheckoutRepository({ db: mongo.db }),
        original = checkouts[stage].bind(checkouts)
      const before = await counts()
      Object.defineProperty(checkouts, stage, {
        value: async (...args: unknown[]) => {
          await (original as (...args: unknown[]) => Promise<unknown>)(...args)
          throw new Error(`Owned ${stage} failure after real write`)
        },
      })
      assert.equal(
        (
          await app.createManagedCheckout(
            buyer,
            checkoutRequest(fixed),
            key(),
            { ...deps, checkouts }
          )
        ).ok,
        false
      )
      assert.deepEqual(await counts(), before)
      pass(
        `real-${stage}-write-then-failure-rolls-back-entire-checkout-audit-idempotency`
      )
    }
    // The real driver commits, then this one task-owned session reports a lost
    // outcome to the application. Recovery must use the durable original command.
    const startSession = mongo.client.startSession.bind(mongo.client),
      uncertainRequest = checkoutRequest(fixed),
      uncertainKey = key()
    Object.defineProperty(mongo.client, "startSession", {
      configurable: true,
      value: (...args: Parameters<typeof startSession>) => {
        const session = startSession(...args),
          original = session.withTransaction.bind(session)
        Object.defineProperty(session, "withTransaction", {
          value: async (...txArgs: Parameters<typeof original>) => {
            await original(...txArgs)
            const error = new Error("Owned lost commit acknowledgement")
            Object.assign(error, {
              hasErrorLabel: (label: string) =>
                label === "UnknownTransactionCommitResult",
            })
            throw error
          },
        })
        return session
      },
    })
    try {
      assert.deepEqual(
        await app.createManagedCheckout(
          buyer,
          uncertainRequest,
          uncertainKey,
          deps
        ),
        { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
      )
    } finally {
      Object.defineProperty(mongo.client, "startSession", {
        configurable: true,
        value: startSession,
      })
    }
    const recovered = ok(
      await app.createManagedCheckout(
        buyer,
        uncertainRequest,
        uncertainKey,
        deps
      )
    )
    assert(recovered.replayed)
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ intentId: uncertainRequest.intentId }),
      1
    )
    pass("real-commit-lost-acknowledgement-retry-recovers-one-checkout")
    const mutationCases: {
      name: string
      collection: string
      filter: Filter<Document>
      update: UpdateFilter<Document>
    }[] = [
      {
        name: "service-paused",
        collection: "services",
        filter: { _id: fixtures.SERVICE_ID as never },
        update: { $set: { visibilityState: "PAUSED" }, $inc: { version: 1 } },
      },
      {
        name: "service-archived",
        collection: "services",
        filter: { _id: fixtures.SERVICE_ID as never },
        update: { $set: { visibilityState: "ARCHIVED" }, $inc: { version: 1 } },
      },
      {
        name: "active-publication-replaced",
        collection: "services",
        filter: { _id: fixtures.SERVICE_ID as never },
        update: {
          $set: { activePublicationId: randomUUID() },
          $inc: { version: 1 },
        },
      },
      {
        name: "publication-superseded",
        collection: "service_publications",
        filter: { _id: sources[0].publicationId as never },
        update: {
          $set: { dispositionState: "SUPERSEDED" },
          $inc: { dispositionVersion: 1 },
        },
      },
      {
        name: "provider-suspended",
        collection: "users",
        filter: { _id: fixtures.PROVIDER_B_ID as never },
        update: { $set: { accountState: "suspended" }, $inc: { version: 1 } },
      },
      {
        name: "buyer-security-revoked",
        collection: "users",
        filter: { _id: fixtures.CLIENT_A_ID as never },
        update: { $inc: { securityVersion: 1, version: 1 } },
      },
      {
        name: "buyer-session-revoked",
        collection: "sessions",
        filter: { _id: buyer.sessionRef as never },
        update: { $set: { status: "revoked" }, $inc: { version: 1 } },
      },
      {
        name: "provider-profile-inactive",
        collection: "provider_profiles",
        filter: { userId: fixtures.PROVIDER_B_ID },
        update: { $set: { state: "suspended" }, $inc: { version: 1 } },
      },
      {
        name: "provider-restriction",
        collection: "provider_restrictions",
        filter: { ownerUserId: fixtures.PROVIDER_B_ID },
        update: { $set: { publicationBlocked: true }, $inc: { version: 1 } },
      },
      {
        name: "publication-capability-revoked",
        collection: "capability_grants",
        filter: {
          userId: fixtures.PROVIDER_B_ID,
          capabilityCode: "service.publish",
        },
        update: { $set: { status: "revoked" }, $inc: { version: 1 } },
      },
      {
        name: "provider-capability-revoked",
        collection: "capability_grants",
        filter: {
          userId: fixtures.PROVIDER_B_ID,
          capabilityCode: "services.provider",
        },
        update: { $set: { status: "revoked" }, $inc: { version: 1 } },
      },
      {
        name: "phone-evidence-revoked",
        collection: "phone_verification_evidence",
        filter: { ownerUserId: fixtures.PROVIDER_B_ID, status: "CURRENT" },
        update: { $set: { status: "REVOKED" }, $inc: { version: 1 } },
      },
      {
        name: "beneficiary-revoked",
        collection: "seller_settlement_beneficiaries",
        filter: { ownerUserId: fixtures.PROVIDER_B_ID },
        update: { $set: { status: "REVOKED" }, $inc: { version: 1 } },
      },
    ]
    for (const change of mutationCases) {
      const collection = mongo.db.collection(change.collection),
        prior = await collection.findOne(change.filter, { promoteLongs: false })
      assert(prior, change.name)
      const raceAuthority = new ManagedServiceAuthorityRepository(mongo.db),
        resolve = raceAuthority.resolvePublication.bind(raceAuthority)
      let release!: () => void,
        reached!: () => void,
        first = true
      const barrier = new Promise<void>((r) => {
          reached = r
        }),
        resume = new Promise<void>((r) => {
          release = r
        })
      raceAuthority.resolvePublication = async (...args) => {
        const value = await resolve(...args)
        if (first) {
          first = false
          assert(value, change.name)
          reached()
          await resume
        }
        return value
      }
      const before = await counts(),
        attempt = app.createManagedCheckout(
          buyer,
          checkoutRequest(fixed),
          key(),
          { ...deps, authority: raceAuthority }
        )
      await Promise.race([
        barrier,
        attempt.then((result) => {
          if (first)
            throw new Error(
              `Attempt ended before authority barrier ${change.name}: ${JSON.stringify(result)}`
            )
        }),
        delay(10000).then(() => {
          throw new Error(`Barrier timeout ${change.name}`)
        }),
      ])
      try {
        assert.equal(
          (await collection.updateOne(change.filter, change.update))
            .modifiedCount,
          1
        )
        release()
        assert.equal((await attempt).ok, false, change.name)
        assert.deepEqual(await counts(), before)
      } finally {
        release()
        await collection.replaceOne({ _id: prior._id }, prior)
      }
      pass(
        `authority-race-${change.name}-before-fence-denies-with-zero-commercial-writes`
      )
    }
    const cancelBody = {
        expectedVersion: created.version,
        snapshotHash: created.snapshotHash,
      },
      cancelKey = key()
    const cancelled = ok(
      await app.cancelServiceCheckout(
        buyer,
        created.sessionId,
        cancelBody,
        cancelKey,
        deps
      )
    )
    assert.equal(cancelled.version, 2)
    assert.equal(
      ok(
        await app.cancelServiceCheckout(
          buyer,
          created.sessionId,
          cancelBody,
          cancelKey,
          deps
        )
      ).replayed,
      true
    )
    assert.equal(
      (
        await app.cancelServiceCheckout(
          buyer,
          created.sessionId,
          cancelBody,
          key(),
          deps
        )
      ).ok,
      false
    )
    assert.equal((await direct(created.sessionId)).state, "cancelled")
    assert.deepEqual(
      (
        await mongo.db
          .collection("checkout_sessions")
          .findOne({ _id: created.sessionId as never })
      )?.snapshot,
      frozen.snapshot
    )
    assert.equal(
      ok(await app.createManagedCheckout(buyer, request, firstKey, deps))
        .version,
      1
    )
    assert.equal(
      ok(await app.createManagedCheckout(buyer, request, key(), deps))
        .sessionId,
      created.sessionId
    )
    // Keep the synthetic owner session valid at the tested future instant. This
    // distinguishes checkout retention/expiry from an unrelated session denial.
    const sessionBeforeFuture = await mongo.db
      .collection("sessions")
      .findOne({ _id: buyer.sessionRef as never }, { promoteLongs: false })
    assert(sessionBeforeFuture)
    const futureSessionEnd = new Date(Date.now() + 100 * 86400000)
    await mongo.db
      .collection("sessions")
      .updateOne(
        { _id: buyer.sessionRef as never },
        {
          $set: {
            idleExpiresAt: futureSessionEnd,
            absoluteExpiresAt: futureSessionEnd,
            purgeAfter: futureSessionEnd,
          },
        }
      )
    const expiryRead = await direct(recovered.sessionId, {
      ...deps,
      now: () => new Date(Date.now() + policy.checkoutLifetimeMs + 1000),
    })
    assert.equal(expiryRead.state, "expired")
    assert.equal(expiryRead.canCancel, false)
    const future = {
      ...deps,
      now: () => new Date(Date.now() + policy.retention.checkoutMs + 1000),
    }
    assert.equal(
      (await app.readServiceCheckout(buyer, recovered.sessionId, future)).ok,
      false
    )
    await mongo.db
      .collection("checkout_sessions")
      .updateOne(
        { _id: recovered.sessionId as never },
        { $set: { "retention.legalHold": true } }
      )
    const held = await direct(recovered.sessionId, future)
    assert.equal(held.state, "expired")
    assert.equal(held.canCancel, false)
    assert.equal(
      (
        await app.createManagedCheckout(
          buyer,
          uncertainRequest,
          uncertainKey,
          future
        )
      ).ok,
      false
    )
    await mongo.db
      .collection("sessions")
      .replaceOne({ _id: sessionBeforeFuture._id }, sessionBeforeFuture)
    pass(
      "cancel-CAS-exact-replay-effective-expiry-and-legal-hold-preserve-immutable-terms-without-extending-action"
    )
    const shortDeps = {
      ...deps,
      policy: () => ({ ...policy, checkoutLifetimeMs: 1800 }),
    }
    const boundaryRequest = checkoutRequest(fixed),
      boundaryCreateKey = key()
    const boundary = ok(
      await app.createManagedCheckout(
        buyer,
        boundaryRequest,
        boundaryCreateKey,
        shortDeps
      )
    )
    const boundaryView = await direct(boundary.sessionId, shortDeps)
    const pausedCheckouts = new ManagedServiceCheckoutRepository({
        db: mongo.db,
      }),
      originalCancel = pausedCheckouts.cancel.bind(pausedCheckouts)
    let releaseCancel!: () => void, cancelReached!: () => void
    const cancelBarrier = new Promise<void>((r) => {
        cancelReached = r
      }),
      cancelRelease = new Promise<void>((r) => {
        releaseCancel = r
      })
    pausedCheckouts.cancel = async (...args) => {
      cancelReached()
      await cancelRelease
      return originalCancel(...args)
    }
    const boundaryBefore = await counts()
    const crossing = app.cancelServiceCheckout(
      buyer,
      boundary.sessionId,
      {
        expectedVersion: boundary.version,
        snapshotHash: boundary.snapshotHash,
      },
      key(),
      { ...shortDeps, checkouts: pausedCheckouts }
    )
    await cancelBarrier
    await delay(
      Math.max(0, Date.parse(boundaryView.expiresAt) - Date.now()) + 40
    )
    releaseCancel()
    assert.equal((await crossing).ok, false)
    assert.deepEqual(await counts(), boundaryBefore)
    assert.equal((await direct(boundary.sessionId, shortDeps)).state, "expired")
    assert.equal(
      ok(
        await app.createManagedCheckout(
          buyer,
          boundaryRequest,
          boundaryCreateKey,
          shortDeps
        )
      ).sessionId,
      boundary.sessionId
    )
    pass(
      "actual-cancellation-crossing-database-expiry-CAS-denies-while-original-create-replay-is-stable"
    )
    // P5D creates its original schema-1 record and unmodified accepted snapshot.
    disposeLegacy = legacySeam.installManagedOfferTestPolicy(
      mongo.client,
      syntheticManagedOfferPolicy(new Date(), [
        fixed.snapshot.content.categoryKey!,
      ])
    )
    const conversation = ok(
      await startServiceInquiry(
        buyer,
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
        provider,
        conversation.conversationId,
        { terms: syntheticOfferTerms(new Date()) },
        key(),
        legacy
      )
    )
    const sent = ok(
      await oldApp.commandManagedOffer(
        provider,
        offer.offerId,
        "send",
        { expectedVersion: offer.version, snapshotHash: offer.snapshotHash },
        key(),
        legacy
      )
    )
    const acceptBody = {
        expectedVersion: sent.version,
        snapshotHash: sent.snapshotHash,
      },
      acceptKey = key()
    const accepted = ok(
      await oldApp.commandManagedOffer(
        buyer,
        offer.offerId,
        "accept",
        acceptBody,
        acceptKey,
        legacy
      )
    )
    assert(accepted.checkoutSessionId)
    const legacyId = accepted.checkoutSessionId,
      originalDocument = await mongo.db
        .collection("checkout_sessions")
        .findOne({ _id: legacyId as never })
    assert(originalDocument)
    assert.equal(originalDocument.schemaVersion, 1)
    assert.equal(originalDocument.sourceKind, undefined)
    const originalDto = ok(
      await oldApp.readManagedCheckout(buyer, legacyId, legacy)
    )
    assert.deepEqual(
      ok(await app.readServiceCheckout(buyer, legacyId, deps, 1)),
      originalDto
    )
    assert.deepEqual(
      ok(await app.readServiceCheckout(buyer, legacyId, deps, 2)),
      { schemaVersion: 2, sourceKind: "custom_offer", checkout: originalDto }
    )
    assert.equal(
      ok(
        await oldApp.commandManagedOffer(
          buyer,
          offer.offerId,
          "accept",
          acceptBody,
          acceptKey,
          legacy
        )
      ).checkoutSessionId,
      legacyId
    )
    const legacyCancelKey = key(),
      legacyCancelBody = {
        expectedVersion: originalDto.version,
        snapshotHash: originalDto.snapshotHash,
      }
    ok(
      await app.cancelServiceCheckout(
        buyer,
        legacyId,
        legacyCancelBody,
        legacyCancelKey,
        deps
      )
    )
    assert(
      ok(
        await app.cancelServiceCheckout(
          buyer,
          legacyId,
          legacyCancelBody,
          legacyCancelKey,
          deps
        )
      ).replayed
    )
    const afterDocument = await mongo.db
      .collection("checkout_sessions")
      .findOne({ _id: legacyId as never })
    assert.deepEqual(afterDocument?.snapshot, originalDocument.snapshot)
    assert.equal(afterDocument?.snapshotHash, originalDocument.snapshotHash)
    assert.equal(
      await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ offerId: offer.offerId }),
      1
    )
    assert(
      (await mongo.db
        .collection("checkout_sessions")
        .countDocuments({ sourceKind: "publication" })) > 1
    )
    pass(
      "mixed-source-indexes-original-P5D-schema-hash-dto-acceptance-and-cancellation-replay-compatible"
    )
    for (const collection of [
      "payments",
      "payment_intents",
      "service_engagements",
      "refunds",
      "settlements",
      "ledger_entries",
      "shipping_orders",
      "provider_liabilities",
    ])
      assert.equal(await mongo.db.collection(collection).countDocuments(), 0)
    pass(
      "zero-payment-engagement-ledger-refund-settlement-shipping-or-liability-records"
    )
  } finally {
    disposeLegacy?.()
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
      `P5E transaction receipt: ${path.join(output, "receipt.json")}\n`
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
