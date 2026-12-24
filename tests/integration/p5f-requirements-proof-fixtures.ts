import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { once } from "node:events"
import type { DbOptions } from "mongodb"
createRequire(import.meta.url)("../../scripts/register-server-only.cjs")
createRequire(import.meta.url)("next/dist/server/node-environment-baseline")
export const fixtures = await import("./p5c1b-inbox-browser-proof")
const sourceFixtures = await import("../helpers/requirements-fixtures")
export const ok = <T>(
  result: { ok: true; value: T } | { ok: false; code: string }
): T => {
  assert(result.ok, result.ok ? "" : result.code)
  return result.value
}
export const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
export async function setupRequirementsProof(port: number) {
  fixtures.configureTestProcess(port)
  const original = await fixtures.startDisposableMongo(),
    databaseName = `p5f_${original.runId}`,
    originalDb = original.client.db.bind(original.client)
  // Configuration correctly pins APP_ENV=test to jnbk_v2_test. Only this owned
  // process maps that logical name to its random disposable physical database.
  const db = originalDb(databaseName)
  Object.defineProperty(original.client, "db", {
    configurable: true,
    value: (name?: string, options?: DbOptions) =>
      originalDb(
        name === undefined || name === "jnbk_v2_test" ? databaseName : name,
        options
      ),
  })
  const mongo = {
    ...original,
    db,
    databaseName,
    uri: original.uri.replace("/jnbk_v2_test?", `/${databaseName}?`),
  }
  assert.match(
    mongo.uri,
    /^mongodb:\/\/127\.0\.0\.1:\d+\/p5f_[a-f0-9]{32}\?replicaSet=rs0&directConnection=true$/u
  )
  const disposeMongo = (
    await import("@/lib/db/browser-proof-client-seam")
  ).installBrowserProofMongoClient(mongo.client)
  const sessions = await fixtures.seedDatabase(db)
  const {
    seedSyntheticManagedBeneficiary,
    syntheticManagedOfferPolicy,
    syntheticOfferTerms,
  } = await import("../helpers/managed-offer-fixtures")
  await seedSyntheticManagedBeneficiary(db, fixtures.PROVIDER_B_ID)
  const sources = (
    [
      "fixed",
      "packages",
      "optional",
      "none",
      "required-file",
      "prohibited",
    ] as const
  ).map((kind) => sourceFixtures.requirementsPublication(kind))
  const { createServiceGigHeadRecord, FIXED_TIME } =
    await import("../unit/db/service-gig-test-fixtures")
  const { mapServiceGigHeadToDocument } =
    await import("@/lib/db/repositories/service-gig-document")
  const { mapServicePublicationV2ToDocument } =
    await import("@/lib/db/repositories/service-publication-document")
  for (const source of sources) {
    const s = source.snapshot.snapshot,
      head = createServiceGigHeadRecord({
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
  const { ACTIVE_INDEX_MANIFEST, INDEX_MANIFEST } =
    await import("@/lib/db/index-manifest")
  const indexes = [
    ...ACTIVE_INDEX_MANIFEST,
    ...INDEX_MANIFEST.filter(
      (e) => e.name === "uq_client_briefs_managed_checkout_v2"
    ),
  ]
  for (const e of indexes)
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
  const policy = sourceFixtures.requirementsCheckoutPolicy(sources)
  const seam =
      await import("@/lib/services/checkout/checkout-test-policy-seam"),
    legacySeam =
      await import("@/lib/services/offers/managed-offer-test-policy-seam")
  const disposeCheckout = seam.installCheckoutTestPolicy(mongo.client, policy)
  const disposeLegacy = legacySeam.installManagedOfferTestPolicy(
    mongo.client,
    syntheticManagedOfferPolicy(new Date(), [
      sources[0].snapshot.snapshot.content.categoryKey!,
    ])
  )
  const config = (await import("@/lib/config")).loadConfig()
  const conversations = await (
    await import("@/lib/api/v1/conversation-route")
  ).createConversationApplication({ config })
  const { ManagedServiceOfferRepository } =
    await import("@/lib/db/repositories/managed-service-offer.repository")
  const { ManagedServiceCheckoutRepository } =
    await import("@/lib/db/repositories/managed-service-checkout.repository")
  const { ManagedServiceAuthorityRepository } =
    await import("@/lib/db/repositories/managed-service-authority.repository")
  const offers = new ManagedServiceOfferRepository({ db }),
    authority = new ManagedServiceAuthorityRepository(db)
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
  const checkout: import("@/lib/services/checkout/managed-checkout-application").ManagedCheckoutDependencies =
    {
      client: mongo.client,
      checkouts: new ManagedServiceCheckoutRepository({ db }),
      authority,
      legacy,
      environment: "test",
      ownedTestPolicy: true,
      policy: () => seam.resolveCheckoutTestPolicy(mongo.client),
      now: () => new Date(),
    }
  const app =
      await import("@/lib/services/requirements/requirements-application"),
    checkoutApp =
      await import("@/lib/services/checkout/managed-checkout-application")
  const deps = app.createRequirementsDependencies(checkout, db)
  const { parseInternalUserId } = await import("@/lib/db/object-id")
  const context = async (userId: string) => {
    const s = await db.collection("sessions").findOne({ userId })
    assert(s)
    return {
      requestId: randomUUID(),
      correlationId: randomUUID(),
      actorUserId: parseInternalUserId(userId),
      securityVersion: 1,
      sessionRef: String(s._id),
    }
  }
  const buyer = await context(fixtures.CLIENT_A_ID),
    provider = await context(fixtures.PROVIDER_B_ID),
    attacker = await context(fixtures.ATTACKER_C_ID)
  const { digestCanonicalRequest } =
      await import("@/lib/api/v1/unsafe-command-idempotency"),
    key = () => digestCanonicalRequest(randomUUID())
  const { checkoutRequest } =
    await import("../helpers/general-checkout-fixtures")
  const createCheckout = async (index = 0, using = checkout) =>
    ok(
      await checkoutApp.createManagedCheckout(
        buyer,
        checkoutRequest(sources[index].snapshot),
        key(),
        using
      )
    )
  const customCheckout = async () => {
    const c = ok(
      await (
        await import("@/lib/services/conversations/conversation-application")
      ).startServiceInquiry(
        buyer,
        {
          context: { type: "service", id: fixtures.SERVICE_ID },
          clientEventId: randomUUID(),
        },
        key(),
        conversations
      )
    )
    const oldApp =
      await import("@/lib/services/offers/managed-offer-application")
    const offer = ok(
      await oldApp.createManagedOffer(
        provider,
        c.conversationId,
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
    const accepted = ok(
      await oldApp.commandManagedOffer(
        buyer,
        offer.offerId,
        "accept",
        { expectedVersion: sent.version, snapshotHash: sent.snapshotHash },
        key(),
        legacy
      )
    )
    assert(accepted.checkoutSessionId)
    return { sessionId: accepted.checkoutSessionId, offerId: offer.offerId }
  }
  return {
    mongo,
    db,
    sessions,
    sources,
    indexes,
    policy,
    checkout,
    checkoutApp,
    app,
    deps,
    buyer,
    provider,
    attacker,
    key,
    createCheckout,
    customCheckout,
    cleanup: async () => {
      disposeLegacy()
      disposeCheckout()
      disposeMongo()
      await mongo.client.close()
      mongo.process.kill("SIGTERM")
      if (mongo.process.exitCode === null && mongo.process.signalCode === null)
        await Promise.race([once(mongo.process, "exit"), delay(5000)])
      if (
        mongo.process.exitCode === null &&
        mongo.process.signalCode === null
      ) {
        mongo.process.kill("SIGKILL")
        await Promise.race([once(mongo.process, "exit"), delay(5000)])
      }
      return (
        mongo.process.exitCode !== null || mongo.process.signalCode !== null
      )
    },
  }
}
