// @vitest-environment node

import { randomUUID } from "node:crypto"

import { MongoClient, type Db } from "mongodb"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import { ConversationAuditRepository } from "@/lib/db/repositories/conversation-audit.repository"
import { ConversationRealtimeOutboxRepository } from "@/lib/db/repositories/conversation-realtime-outbox.repository"
import { CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION } from "@/lib/domain/conversations/realtime-delivery-policy"
import { ConversationCommandIdempotencyRepository } from "@/lib/db/repositories/conversation-command-idempotency.repository"
import { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import { mapServicePublicationV2ToDocument } from "@/lib/db/repositories/service-publication-document"
import { MessageRepository } from "@/lib/db/repositories/message.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { PublicServiceRepository } from "@/lib/db/repositories/public-service.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  buildConversationRealtimeOutboxDocument,
  parseConversationRealtimeOutboxDocument,
  type ConversationRealtimeOutboxDocument,
} from "@/lib/db/repositories/conversation-realtime-outbox-document"
import {
  advanceReadReceipt,
  getConversationDetail,
  listConversations,
  listMessages,
  sendMessage,
  startServiceInquiry,
  type ConversationApplicationDeps,
} from "@/lib/services/conversations/conversation-application"
import { readP5C1ADisposableMongoTarget } from "@/tests/integration/p5c1a-disposable-mongo-target"
import {
  BUYER_ID,
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  createServiceGigHeadRecord,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createCompleteProviderContent } from "@/tests/unit/domain/providers/test-fixtures"

const CLIENT_A = BUYER_ID
const PROVIDER_B = OWNER_ID
const ATTACKER_C = parseInternalUserId("66666666-6666-4666-8666-666666666666")
const THIRD_PARTY = parseInternalUserId("77777777-7777-4777-8777-777777777777")
type ProofDocument = Record<string, unknown> & { _id: string }
const target = readP5C1ADisposableMongoTarget()
const client = target ? new MongoClient(target.uri) : null
let deps: ConversationApplicationDeps

function contextFor(userId: InternalUserId): RepositoryContext {
  return Object.freeze({
    requestId: randomUUID(),
    correlationId: randomUUID(),
    actorUserId: userId,
    securityVersion: 1,
  })
}

function keyFingerprint(value: string): string {
  return fingerprintIdempotencyKey(value, {
    idempotency: { fingerprintKey: "p5c1a-disposable-proof-key" },
  } as never)
}

function expectOk<T>(result: { ok: true; value: T } | { ok: false }): T {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error("Expected successful conversation result")
  return result.value
}

async function bootstrapIndexes(db: Db): Promise<void> {
  const requiredCollections = new Set([
    "conversations",
    "conversation_participants",
    "messages",
    "unsafe_command_idempotency",
    "audit_events",
    "notifications",
  ])
  for (const entry of INDEX_MANIFEST) {
    if (!requiredCollections.has(entry.collection)) continue
    await db.collection(entry.collection).createIndex(entry.keys, {
      name: entry.name,
      ...(entry.unique === undefined ? {} : { unique: entry.unique }),
      ...(entry.sparse === undefined ? {} : { sparse: entry.sparse }),
      ...(entry.expireAfterSeconds === undefined
        ? {}
        : { expireAfterSeconds: entry.expireAfterSeconds }),
      ...(entry.partialFilterExpression === undefined
        ? {}
        : { partialFilterExpression: entry.partialFilterExpression }),
    })
  }
}

async function seedEligiblePublishedService(db: Db): Promise<void> {
  const publication = createServicePublicationRecordV2()
  const snapshot = publication.snapshot.snapshot
  const head = createServiceGigHeadRecord({
    draftState: "SUBMITTED",
    readinessState: "READY",
    readiness: {
      sourceDraftVersion: 1,
      contentHash: `sha256:${"1".repeat(64)}`,
      dependencyHash: `sha256:${"2".repeat(64)}`,
      issues: [],
      checkedAt: FIXED_TIME,
    },
    moderationState: "APPROVED",
    visibilityState: "ACTIVE",
    activePublicationId: PUBLICATION_ID,
    lastPublicationRevision: 1,
    activeCategoryKey: snapshot.content.categoryKey,
    activeSkillIds: snapshot.content.selectedSkillIds,
    activeCurrencyCode: snapshot.startingPrice.currencyCode,
    activeStartingPriceMinor: BigInt(snapshot.startingPrice.amountMinor),
    activePublishedAt: FIXED_TIME,
  })
  await db
    .collection<ProofDocument>("services")
    .insertOne(mapServiceGigHeadToDocument(head))
  await db
    .collection<ProofDocument>("service_publications")
    .insertOne(mapServicePublicationV2ToDocument(publication))

  const agreementContent = {
    en: "P5C1A isolated proof provider agreement.",
    ar: "اتفاقية مزود لإثبات P5C1A المعزول.",
  }
  const agreementHash = hashProviderAgreementContent(agreementContent)
  const agreementVersion = "p5c1a-agreement-v1"
  const profileContent = createCompleteProviderContent()
  await db.collection<ProofDocument>("users").insertOne({
    _id: PROVIDER_B,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
    securityVersion: 1,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
  })
  await db.collection<ProofDocument>("provider_profiles").insertOne({
    _id: PROVIDER_ID,
    userId: PROVIDER_B,
    state: "active",
    publicHandle: "studio-one",
    publicVisibility: true,
    ...profileContent,
    publicTitle: "Studio One",
    reviewPriority: 0,
    submittedAt: FIXED_TIME,
    verificationTier: "standard",
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 3,
  })
  await db.collection<ProofDocument>("provider_restrictions").insertOne({
    _id: "13000000-0000-4000-8000-000000000001",
    ownerUserId: PROVIDER_B,
    providerProfileId: PROVIDER_ID,
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    sourceType: "p5c1a-disposable-proof",
    sourceId: "p5c1a-disposable-proof",
    reasonCode: null,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
  })
  await db.collection<ProofDocument>("capability_grants").insertMany(
    ["services.provider", "service.publish"].map((capabilityCode, index) => ({
      _id: `14000000-0000-4000-8000-00000000000${index + 1}`,
      userId: PROVIDER_B,
      capabilityCode,
      scopeType: "account",
      scopeId: null,
      status: "active",
      sourceType: "p5c1a-disposable-proof",
      sourceId: "p5c1a-disposable-proof",
      issuedBy: PROVIDER_B,
      issuedAt: FIXED_TIME,
      effectiveFrom: new Date(FIXED_TIME.getTime() - 60_000),
      effectiveUntil: null,
      revokedAt: null,
      revokedBy: null,
      revokeReasonCode: null,
      policyVersion: "provider-capability-evaluator-v1",
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }))
  )
  await db.collection<ProofDocument>("phone_verification_evidence").insertOne({
    _id: "17000000-0000-4000-8000-000000000001",
    evidenceId: "17000000-0000-4000-8000-000000000001",
    challengeId: "18000000-0000-4000-8000-000000000001",
    ownerUserId: PROVIDER_B,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: "1".repeat(64),
    phoneDigestVersion: 1,
    maskedPhone: "+9665****1234",
    source: "authentica",
    credentialBinding: { type: "WEB_SESSION", referenceDigest: "2".repeat(64) },
    status: "CURRENT",
    verifiedAt: new Date(FIXED_TIME.getTime() - 60_000),
    providerReferenceDigest: "3".repeat(64),
    evidenceVersion: 1,
    version: 1,
  })
  await db.collection<ProofDocument>("provider_agreement_versions").insertOne({
    _id: agreementVersion,
    agreementKey: "PROVIDER_AGREEMENT",
    version: agreementVersion,
    publicationState: "PUBLISHED",
    effectiveAt: new Date(FIXED_TIME.getTime() - 60_000),
    contentByLocale: agreementContent,
    contentHash: agreementHash,
    createdAt: new Date(FIXED_TIME.getTime() - 60_000),
  })
  await db
    .collection<ProofDocument>("provider_agreement_acceptances")
    .insertOne({
      _id: "15000000-0000-4000-8000-000000000001",
      schemaVersion: 1,
      acceptanceId: "15000000-0000-4000-8000-000000000001",
      ownerUserId: PROVIDER_B,
      providerCandidateId: PROVIDER_ID,
      agreementKey: "PROVIDER_AGREEMENT",
      agreementVersion,
      agreementContentHash: agreementHash,
      acceptedAt: new Date(FIXED_TIME.getTime() - 30_000),
      localePresented: "en",
      requestId: "p5c1a-disposable-proof",
      correlationId: "p5c1a-disposable-proof",
      networkDigest: null,
      createdAt: new Date(FIXED_TIME.getTime() - 30_000),
    })
}

function createDependencies(db: Db): ConversationApplicationDeps {
  if (!client) throw new Error("Disposable client unavailable")
  return Object.freeze({
    client,
    conversations: new ConversationRepository({ db }),
    participants: new ConversationParticipantRepository({ db }),
    messages: new MessageRepository({ db }),
    audit: new ConversationAuditRepository({ db, now: () => FIXED_TIME }),
    outbox: new ConversationRealtimeOutboxRepository({
      db,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
      now: () => FIXED_TIME,
    }),
    idempotency: new ConversationCommandIdempotencyRepository({
      db,
      now: () => FIXED_TIME,
    }),
    publicServices: new PublicServiceRepository({ db }),
    profiles: new ProfileRepository({ db }),
    now: () => FIXED_TIME,
    environment: "test",
  })
}

const proof = describe.runIf(target !== null)

async function durableSnapshot(db: Db) {
  return Object.fromEntries(
    await Promise.all(
      [
        "conversations",
        "conversation_participants",
        "messages",
        "audit_events",
        "unsafe_command_idempotency",
        "notifications",
      ].map(async (name) => [
        name,
        await db.collection(name).find({}).sort({ _id: 1 }).toArray(),
      ])
    )
  )
}

function withFailingOutbox(
  dependencies: ConversationApplicationDeps
): ConversationApplicationDeps {
  return {
    ...dependencies,
    outbox: new Proxy(dependencies.outbox, {
      get(object, property) {
        if (property === "insertIntent")
          return async (...args: Parameters<typeof object.insertIntent>) => {
            // Fail after the actual insert so the proof covers rollback of the new row too.
            const inserted = await object.insertIntent(...args)
            expect(inserted.ok).toBe(true)
            return repositoryFailure(
              "UNAVAILABLE",
              "Injected outbox persistence failure"
            )
          }
        const value = Reflect.get(object, property, object) as unknown
        return typeof value === "function" ? value.bind(object) : value
      },
    }),
  }
}

async function assertOutbox(db: Db, expectedCount: number) {
  const rows = await db
    .collection<ConversationRealtimeOutboxDocument>("notifications")
    .find({
      consumerCode: "conversation_realtime_v1",
    })
    .sort({ "event.payload.sequence": 1 })
    .toArray()
  expect(rows).toHaveLength(expectedCount)
  for (const row of rows) {
    const audit = await db
      .collection<ProofDocument>("audit_events")
      .findOne({ _id: row.sourceEventId })
    expect(audit).not.toBeNull()
    expect(row.event.eventId).toBe(row.sourceEventId)
    expect(row.event.name).toBe(audit!.actionCode)
    expect(row.event.aggregate.version).toBe(audit!.version)
    expect(row.event.occurredAt).toBe((audit!.createdAt as Date).toISOString())
    expect(row.createdAt).toEqual(audit!.createdAt)
    expect(row.retentionPolicyVersion).toBe("conversation-realtime-delivery-v1")
    expect(row.purgeAfter!.getTime() - row.createdAt.getTime()).toBe(
      2_592_000_000
    )
    expect(row.recipientKey).toBe(row.event.payload.conversationId)
    expect(row).not.toHaveProperty("recipientUserId")
    expect(row).not.toHaveProperty("state")
    expect(JSON.stringify(row)).not.toMatch(
      /body|whatsapp|phone|uploadId|filename|r2|cookie|ticket|rawIdempotency/i
    )
  }
  return rows
}

proof("P5C1A disposable Mongo physical proof", () => {
  beforeAll(async () => {
    if (!client || !target)
      throw new Error("Disposable Mongo target unavailable")
    await client.connect()
    await bootstrapIndexes(client.db(target.databaseName))
  })

  afterAll(async () => {
    await client?.close()
  })

  beforeEach(async () => {
    if (!client || !target)
      throw new Error("Disposable Mongo target unavailable")
    const db = client.db(target.databaseName)
    await db.dropDatabase()
    await bootstrapIndexes(db)
    await seedEligiblePublishedService(db)
    deps = createDependencies(db)
  })

  it("proves create/retry, messaging/read state, IDOR denial, and frozen continuity", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const createInput = {
      context: { type: "service" as const, id: SERVICE_ID },
      initialMessage: "Hello, I am interested in your service.",
      clientEventId: "client-create-event-00000001",
    }
    const createKey = keyFingerprint("client-create-command-00000001")
    const created = expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        createInput,
        createKey,
        deps
      )
    )
    const conversationId = created.conversationId
    expect(await db.collection("conversations").countDocuments({})).toBe(1)
    expect(
      await db.collection("conversation_participants").countDocuments({})
    ).toBe(2)
    expect(await db.collection("messages").countDocuments({})).toBe(1)

    const replay = expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        createInput,
        createKey,
        deps
      )
    )
    expect(replay.conversationId).toBe(conversationId)

    const parallelCreates = await Promise.all(
      ["parallel-create-command-0001", "parallel-create-command-0002"].map(
        (key, index) =>
          startServiceInquiry(
            contextFor(CLIENT_A),
            {
              ...createInput,
              clientEventId: `parallel-create-event-000${index + 1}`,
            },
            keyFingerprint(key),
            deps
          )
      )
    )
    expect(parallelCreates.every((result) => result.ok)).toBe(true)
    expect(
      parallelCreates.map((result) =>
        result.ok ? result.value.conversationId : null
      )
    ).toEqual([conversationId, conversationId])
    expect(await db.collection("conversations").countDocuments({})).toBe(1)

    const providerInbox = expectOk(
      await listConversations(
        contextFor(PROVIDER_B),
        { cursor: null, limit: 20 },
        deps
      )
    )
    expect(providerInbox.items[0]?.conversationId).toBe(conversationId)
    const providerDetail = expectOk(
      await getConversationDetail(contextFor(PROVIDER_B), conversationId, deps)
    )
    expect(providerDetail.context.title).toBe(created.context.title)
    const providerMessages = expectOk(
      await listMessages(
        contextFor(PROVIDER_B),
        { conversationId, cursor: null, limit: 20 },
        deps
      )
    )
    expect(providerMessages.items.map((message) => message.sequence)).toEqual([
      1,
    ])
    expect(JSON.stringify(providerMessages)).not.toContain(String(CLIENT_A))

    const replyInput = {
      conversationId,
      clientEventId: "provider-reply-event-000001",
      expectedConversationVersion: 2,
      body: "Thanks. You can reach me on WhatsApp for project scoping.",
    }
    const replyKey = keyFingerprint("provider-reply-command-000001")
    const reply = expectOk(
      await sendMessage(contextFor(PROVIDER_B), replyInput, replyKey, deps)
    )
    expect(reply.version).toBe(3)
    const replyReplay = expectOk(
      await sendMessage(contextFor(PROVIDER_B), replyInput, replyKey, deps)
    )
    expect(replyReplay).toMatchObject({
      messageId: reply.messageId,
      replayed: true,
    })
    const changedPayload = await sendMessage(
      contextFor(PROVIDER_B),
      { ...replyInput, body: "Different payload" },
      replyKey,
      deps
    )
    expect(changedPayload).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })

    const clientInbox = expectOk(
      await listConversations(
        contextFor(CLIENT_A),
        { cursor: null, limit: 20 },
        deps
      )
    )
    expect(clientInbox.items[0]?.unreadCount).toBe(1)
    expect(clientInbox.items[0]?.lastMessagePreview).toBe("New message")

    const readInput = {
      conversationId,
      throughMessageId: reply.messageId,
      clientEventId: "client-read-event-00000001",
    }
    const readKey = keyFingerprint("client-read-command-00000001")
    const read = expectOk(
      await advanceReadReceipt(contextFor(CLIENT_A), readInput, readKey, deps)
    )
    expect(read.unreadCount).toBe(0)
    const readReplay = expectOk(
      await advanceReadReceipt(contextFor(CLIENT_A), readInput, readKey, deps)
    )
    expect(readReplay).toEqual({ ...read, replayed: true })

    const foreignDetail = await getConversationDetail(
      contextFor(ATTACKER_C),
      conversationId,
      deps
    )
    const missingDetail = await getConversationDetail(
      contextFor(ATTACKER_C),
      randomUUID(),
      deps
    )
    expect(foreignDetail).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })
    expect(missingDetail).toEqual(foreignDetail)
    expect(
      await listMessages(
        contextFor(ATTACKER_C),
        { conversationId, cursor: null, limit: 20 },
        deps
      )
    ).toEqual(foreignDetail)
    expect(
      await sendMessage(
        contextFor(ATTACKER_C),
        {
          conversationId,
          clientEventId: "attacker-send-event-000001",
          expectedConversationVersion: 3,
          body: "intrusion",
        },
        keyFingerprint("attacker-send-command-000001"),
        deps
      )
    ).toEqual(foreignDetail)
    expect(
      await advanceReadReceipt(
        contextFor(ATTACKER_C),
        {
          conversationId,
          throughMessageId: reply.messageId,
          clientEventId: "attacker-read-event-000001",
        },
        keyFingerprint("attacker-read-command-000001"),
        deps
      )
    ).toEqual(foreignDetail)

    await db.collection<ProofDocument>("services").updateOne(
      { _id: SERVICE_ID },
      {
        $set: {
          visibilityState: "PAUSED",
          "content.title": "Private replacement",
        },
      }
    )
    const blockedNewInquiry = await startServiceInquiry(
      contextFor(THIRD_PARTY),
      {
        context: { type: "service", id: SERVICE_ID },
        clientEventId: "third-party-create-event-001",
      },
      keyFingerprint("third-party-create-command-001"),
      deps
    )
    expect(blockedNewInquiry).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    const existingAfterPause = expectOk(
      await getConversationDetail(contextFor(CLIENT_A), conversationId, deps)
    )
    expect(existingAfterPause.context).toEqual(created.context)
    expect(
      await listMessages(
        contextFor(PROVIDER_B),
        { conversationId, cursor: null, limit: 20 },
        deps
      )
    ).toMatchObject({ ok: true })

    const audits = await db
      .collection<ProofDocument>("audit_events")
      .find({ conversationId })
      .toArray()
    expect(audits.map((row) => row.actionCode)).toEqual(
      expect.arrayContaining([
        "conversation.created",
        "message.created",
        "message.read",
      ])
    )
    expect(
      audits.every((row) => row.sourceSystem === "jnbk_conversations_v1")
    ).toBe(true)
    expect(JSON.stringify(audits)).not.toMatch(/whatsapp|project scoping/i)
    const deliveryRows = await assertOutbox(db, 3)
    expect(
      deliveryRows.filter((row) => row.event.name === "message.read")[0]?.event
        .aggregate.type
    ).toBe("conversation_participant")
    const noOp = expectOk(
      await advanceReadReceipt(
        contextFor(CLIENT_A),
        {
          ...readInput,
          clientEventId: "noop-read-event-0000001",
        },
        keyFingerprint("noop-read-command-0000001"),
        deps
      )
    )
    expect(noOp.version).toBe(read.version)
    await assertOutbox(db, 3)
    // Mixed collection: machine rows cannot satisfy the canonical user Inbox predicate.
    await db.collection<ProofDocument>("notifications").insertOne({
      _id: randomUUID(),
      recipientUserId: CLIENT_A,
      state: "unread",
      createdAt: FIXED_TIME,
      sourceEventId: randomUUID(),
      consumerCode: "proof_user_inbox",
      recipientKey: CLIENT_A,
      channel: "in_app",
    })
    expect(
      await db
        .collection("notifications")
        .countDocuments({ recipientUserId: CLIENT_A, state: "unread" })
    ).toBe(1)
    expect(
      await db
        .collection("notifications")
        .countDocuments({ recipientUserId: PROVIDER_B })
    ).toBe(0)
  })

  it("proves concurrent inquiry/message uniqueness and stale version rejection", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const starts = await Promise.all(
      ["concurrent-start-command-01", "concurrent-start-command-02"].map(
        (key, index) =>
          startServiceInquiry(
            contextFor(CLIENT_A),
            {
              context: { type: "service", id: SERVICE_ID },
              clientEventId: `concurrent-start-event-00${index + 1}`,
            },
            keyFingerprint(key),
            deps
          )
      )
    )
    expect(starts.every((result) => result.ok)).toBe(true)
    const ids = starts.map((result) =>
      result.ok ? result.value.conversationId : null
    )
    expect(new Set(ids).size).toBe(1)
    expect(await db.collection("conversations").countDocuments({})).toBe(1)
    expect(
      await db.collection("conversation_participants").countDocuments({})
    ).toBe(2)
    const conversationId = ids[0]!

    const sends = await Promise.all(
      ["parallel-message-command-01", "parallel-message-command-02"].map(
        (key, index) =>
          sendMessage(
            contextFor(CLIENT_A),
            {
              conversationId,
              clientEventId: `parallel-message-event-00${index + 1}`,
              expectedConversationVersion: 1,
              body: `Concurrent message ${index + 1}`,
            },
            keyFingerprint(key),
            deps
          )
      )
    )
    expect(sends.filter((result) => result.ok)).toHaveLength(1)
    expect(
      sends
        .filter((result) => !result.ok)
        .map((result) => (result.ok ? null : result.code))
    ).toEqual(["VERSION_CONFLICT"])
    const rows = await db
      .collection<ProofDocument>("messages")
      .find({ conversationId })
      .sort({ sequence: 1 })
      .toArray()
    expect(rows.map((row) => row.sequence)).toEqual([1])
    expect(new Set(rows.map((row) => row.sequence)).size).toBe(rows.length)

    const firstMessageId = rows[0]!._id
    const race = await Promise.all([
      advanceReadReceipt(
        contextFor(PROVIDER_B),
        {
          conversationId,
          throughMessageId: firstMessageId,
          clientEventId: "provider-race-read-event-001",
        },
        keyFingerprint("provider-race-read-command-001"),
        deps
      ),
      sendMessage(
        contextFor(CLIENT_A),
        {
          conversationId,
          clientEventId: "client-race-send-event-0001",
          expectedConversationVersion: 2,
          body: "Concurrent message after the read watermark.",
        },
        keyFingerprint("client-race-send-command-0001"),
        deps
      ),
    ])
    expect(race.every((result) => result.ok)).toBe(true)
    const provider = await db
      .collection<ProofDocument>("conversation_participants")
      .findOne({ conversationId, userId: PROVIDER_B })
    expect(provider).toMatchObject({ lastReadSequence: 1, unreadCount: 1 })
    expect(
      await db.collection("messages").distinct("sequence", { conversationId })
    ).toEqual([1, 2])
    await assertOutbox(db, 3)
  })

  it("rolls back message, unread, audit, and idempotency when audit persistence fails", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const created = expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        {
          context: { type: "service", id: SERVICE_ID },
          clientEventId: "rollback-create-event-0001",
        },
        keyFingerprint("rollback-create-command-0001"),
        deps
      )
    )
    const failingDeps: ConversationApplicationDeps = Object.freeze({
      ...deps,
      audit: new ConversationAuditRepository({
        db,
        collectionName: "system.p5c1a_forbidden_audit",
        now: () => FIXED_TIME,
      }),
    })
    const beforeConversation = await db
      .collection<ProofDocument>("conversations")
      .findOne({ _id: created.conversationId })
    const beforeParticipants = await db
      .collection("conversation_participants")
      .find({ conversationId: created.conversationId })
      .sort({ _id: 1 })
      .toArray()
    const failedKey = keyFingerprint("rollback-message-command-0001")
    const failed = await sendMessage(
      contextFor(CLIENT_A),
      {
        conversationId: created.conversationId,
        clientEventId: "rollback-message-event-0001",
        expectedConversationVersion: 1,
        body: "This transaction must roll back.",
      },
      failedKey,
      failingDeps
    )
    expect(failed).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(await db.collection("messages").countDocuments({})).toBe(0)
    expect(
      await db
        .collection<ProofDocument>("conversations")
        .findOne({ _id: created.conversationId })
    ).toEqual(beforeConversation)
    expect(
      await db
        .collection("conversation_participants")
        .find({ conversationId: created.conversationId })
        .sort({ _id: 1 })
        .toArray()
    ).toEqual(beforeParticipants)
    expect(
      await db.collection("unsafe_command_idempotency").countDocuments({
        keyFingerprint: failedKey,
      })
    ).toBe(0)
    expect(await db.collection("notifications").countDocuments({})).toBe(0)
  })

  it("rolls back an initial message and every command record when the inserted outbox fails", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const before = await durableSnapshot(db)
    const failed = await startServiceInquiry(
      contextFor(CLIENT_A),
      {
        context: { type: "service", id: SERVICE_ID },
        initialMessage: "Initial atomic message",
        clientEventId: "outbox-initial-event-0001",
      },
      keyFingerprint("outbox-initial-command-0001"),
      withFailingOutbox(deps)
    )
    expect(failed).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(await durableSnapshot(db)).toEqual(before)
  })

  it("rolls back send and read mutations, including the inserted audit, idempotency and outbox", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const created = expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        {
          context: { type: "service", id: SERVICE_ID },
          clientEventId: "outbox-create-event-0001",
        },
        keyFingerprint("outbox-create-command-0001"),
        deps
      )
    )
    const sendInput = {
      conversationId: created.conversationId,
      clientEventId: "outbox-send-event-0001",
      expectedConversationVersion: 1,
      body: "Atomic private message",
    }
    const beforeSend = await durableSnapshot(db)
    expect(
      await sendMessage(
        contextFor(CLIENT_A),
        sendInput,
        keyFingerprint("outbox-send-command-0001"),
        withFailingOutbox(deps)
      )
    ).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(await durableSnapshot(db)).toEqual(beforeSend)
    const sent = expectOk(
      await sendMessage(
        contextFor(CLIENT_A),
        sendInput,
        keyFingerprint("outbox-send-command-0001"),
        deps
      )
    )
    const beforeRead = await durableSnapshot(db)
    const readInput = {
      conversationId: created.conversationId,
      throughMessageId: sent.messageId,
      clientEventId: "outbox-read-event-0001",
    }
    expect(
      await advanceReadReceipt(
        contextFor(PROVIDER_B),
        readInput,
        keyFingerprint("outbox-read-command-0001"),
        withFailingOutbox(deps)
      )
    ).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(await durableSnapshot(db)).toEqual(beforeRead)
    expectOk(
      await advanceReadReceipt(
        contextFor(PROVIDER_B),
        readInput,
        keyFingerprint("outbox-read-command-0001"),
        deps
      )
    )
    await assertOutbox(db, 2)
  })

  it("converges concurrent identical send and monotonic read commands to one event each", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const created = expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        {
          context: { type: "service", id: SERVICE_ID },
          clientEventId: "duplicate-create-event-001",
        },
        keyFingerprint("duplicate-create-command-001"),
        deps
      )
    )
    const input = {
      conversationId: created.conversationId,
      clientEventId: "duplicate-send-event-001",
      expectedConversationVersion: 1,
      body: "Concurrent duplicate",
    }
    const key = keyFingerprint("duplicate-send-command-001")
    const results = await Promise.all([
      sendMessage(contextFor(CLIENT_A), input, key, deps),
      sendMessage(contextFor(CLIENT_A), input, key, deps),
    ])
    expect(results.some((result) => result.ok)).toBe(true)
    const sent = expectOk(
      await sendMessage(contextFor(CLIENT_A), input, key, deps)
    )
    expect(
      results
        .filter((result) => result.ok)
        .every((result) => result.ok && result.value.eventId === sent.eventId)
    ).toBe(true)
    await assertOutbox(db, 1)
    const reads = await Promise.all(
      [1, 2].map((index) =>
        advanceReadReceipt(
          contextFor(PROVIDER_B),
          {
            conversationId: created.conversationId,
            throughMessageId: sent.messageId,
            clientEventId: `duplicate-read-event-00${index}`,
          },
          keyFingerprint(`duplicate-read-command-00${index}`),
          deps
        )
      )
    )
    expect(reads.every((result) => result.ok)).toBe(true)
    expect(
      await db
        .collection("audit_events")
        .countDocuments({ actionCode: "message.read" })
    ).toBe(1)
    await assertOutbox(db, 2)
  })

  it("converges the same canonical source tuple and rejects changed event contents", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        {
          context: { type: "service", id: SERVICE_ID },
          initialMessage: "Source identity fixture",
          clientEventId: "source-identity-event-001",
        },
        keyFingerprint("source-identity-command-001"),
        deps
      )
    )
    const row = (await assertOutbox(db, 1))[0]!
    const session = client.startSession()
    try {
      await session.withTransaction(async () => {
        const ctx = {
          ...contextFor(CLIENT_A),
          requestId: row.event.requestId,
          correlationId: row.event.correlationId,
          session,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        }
        const input = {
          sourceEventId: row.sourceEventId,
          eventName: row.event.name,
          conversationId: row.recipientKey,
          messageId: row.event.payload.messageId,
          sequence: row.event.payload.sequence,
          aggregate: row.event.aggregate,
          actorUserId: CLIENT_A,
          requestId: row.event.requestId,
          correlationId: row.event.correlationId,
          createdAt: row.createdAt,
          retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
        }
        const replay = expectOk(await deps.outbox.insertIntent(ctx, input))
        expect(replay._id).toBe(row._id)
        expect(
          await deps.outbox.insertIntent(ctx, {
            ...input,
            sequence: input.sequence + 1,
          })
        ).toMatchObject({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
      })
    } finally {
      await session.endSession()
    }
    expect(await assertOutbox(db, 1)).toEqual([row])
  })

  it("claims with version/lease CAS, rejects stale owners, bounds retry and expires without TTL", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    await startServiceInquiry(
      contextFor(CLIENT_A),
      {
        context: { type: "service", id: SERVICE_ID },
        initialMessage: "CAS fixture",
        clientEventId: "claim-create-event-0001",
      },
      keyFingerprint("claim-create-command-0001"),
      deps
    )
    let time = new Date(FIXED_TIME)
    const outbox = new ConversationRealtimeOutboxRepository({
      db,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
      now: () => time,
    })
    const claims = await Promise.all([
      outbox.claimDue("worker-a"),
      outbox.claimDue("worker-b"),
    ])
    expect(claims.filter(Boolean)).toHaveLength(1)
    const first = claims.find(Boolean)!
    expect(first.attemptCount).toBe(1)
    expect(first.claimExpiresAt!.getTime()).toBe(time.getTime() + 30_000)
    expect(
      await outbox.markSent(first.claimOwner!, {
        ...first,
        claimToken: randomUUID(),
      })
    ).toBe(false)
    expect(await outbox.markSent("wrong-worker", first)).toBe(false)
    expect(await outbox.recordFailure("wrong-worker", first)).toBe(false)
    expect(await outbox.isClaimCurrent("wrong-worker", first)).toBe(false)
    time = new Date(time.getTime() + 30_000)
    const second = (await outbox.claimDue("worker-c"))!
    expect(second.attemptCount).toBe(2)
    expect(second.version).toBe(first.version + 1)
    expect(await outbox.markSent(first.claimOwner!, first)).toBe(false)
    expect(await outbox.recordFailure(first.claimOwner!, first)).toBe(false)
    let current = second
    while (current.attemptCount < 8) {
      expect(await outbox.recordFailure(current.claimOwner!, current)).toBe(
        true
      )
      const retry = (await db
        .collection<ConversationRealtimeOutboxDocument>("notifications")
        .findOne({ _id: current._id }))!
      expect(retry.deliveryState).toBe("retry")
      expect(retry.nextAttemptAt.getTime() - time.getTime()).toBe(
        Math.min(60_000, 1000 * 2 ** (current.attemptCount - 1))
      )
      expect(await outbox.claimDue("early-worker")).toBeNull()
      time = retry.nextAttemptAt
      current = (await outbox.claimDue("retry-worker"))!
    }
    expect(await outbox.recordFailure(current.claimOwner!, current)).toBe(true)
    expect(await outbox.claimDue("ninth-worker")).toBeNull()
    expect(
      await db
        .collection<ConversationRealtimeOutboxDocument>("notifications")
        .findOne({ _id: current._id })
    ).toMatchObject({ deliveryState: "failed", attemptCount: 8 })
    // Direct hold suppression does not prolong dispatch eligibility or modify source truth.
    const sources = await db.collection("messages").find({}).toArray()
    await db
      .collection<ConversationRealtimeOutboxDocument>("notifications")
      .updateOne(
        { _id: current._id },
        {
          $set: {
            deliveryState: "pending",
            attemptCount: 0,
            failureClass: null,
            resultCorrelationId: null,
            purgeAfter: null,
            nextAttemptAt: FIXED_TIME,
          },
        }
      )
    time = new Date(FIXED_TIME.getTime() + 2_592_000_000)
    expect(await outbox.claimDue("expired-worker")).toBeNull()
    expect(
      await db
        .collection<ConversationRealtimeOutboxDocument>("notifications")
        .findOne({ _id: current._id })
    ).toMatchObject({
      deliveryState: "failed",
      failureClass: "RETENTION_EXPIRED",
      purgeAfter: null,
    })
    expect(await db.collection("messages").find({}).toArray()).toEqual(sources)
    time = new Date(FIXED_TIME)
    const next = expectOk(
      await sendMessage(
        contextFor(CLIENT_A),
        {
          conversationId: current.recipientKey,
          clientEventId: "claim-success-event-001",
          expectedConversationVersion: 2,
          body: "Successful delivery fixture",
        },
        keyFingerprint("claim-success-command-001"),
        deps
      )
    )
    const successful = (await outbox.claimDue("success-worker"))!
    expect(successful.sourceEventId).toBe(next.eventId)
    expect(await outbox.isClaimCurrent("success-worker", successful)).toBe(true)
    expect(await outbox.markSent("success-worker", successful)).toBe(true)
    expect(await outbox.markSent("success-worker", successful)).toBe(false)
    expect(await outbox.isClaimCurrent("success-worker", successful)).toBe(
      false
    )
    expect(
      await db
        .collection<ConversationRealtimeOutboxDocument>("notifications")
        .findOne({ _id: successful._id })
    ).toMatchObject({
      deliveryState: "sent",
      deliveredAt: time,
      attemptCount: 1,
      resultCorrelationId: successful.claimToken,
    })
    // Worker crash at the final permitted attempt must not permit attempt nine.
    await db
      .collection<ConversationRealtimeOutboxDocument>("notifications")
      .updateOne(
        { _id: successful._id },
        {
          $set: {
            deliveryState: "retry",
            attemptCount: 7,
            deliveredAt: null,
            failureClass: "DELIVERY_UNAVAILABLE",
          },
        }
      )
    const last = (await outbox.claimDue("last-worker"))!
    expect(last.attemptCount).toBe(8)
    time = new Date(time.getTime() + 30_000)
    expect(await outbox.claimDue("crash-recovery-worker")).toBeNull()
    expect(await outbox.markSent("last-worker", last)).toBe(false)
    expect(
      await db
        .collection<ConversationRealtimeOutboxDocument>("notifications")
        .findOne({ _id: last._id })
    ).toMatchObject({
      deliveryState: "failed",
      failureClass: "ATTEMPTS_EXHAUSTED",
      attemptCount: 8,
    })
  })

  it("terminalizes selectable malformed lease/outcome states without dispatching them", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    const conversationId = randomUUID()
    const base = () =>
      buildConversationRealtimeOutboxDocument({
        sourceEventId: randomUUID(),
        eventName: "message.created",
        conversationId,
        messageId: randomUUID(),
        sequence: 1,
        aggregate: { type: "conversation", id: conversationId, version: 2 },
        actorUserId: CLIENT_A,
        requestId: randomUUID(),
        correlationId: randomUUID(),
        createdAt: FIXED_TIME,
        retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
      })
    const malformed = [
      {
        ...base(),
        claimOwner: "stray-worker",
        claimToken: randomUUID(),
        claimExpiresAt: new Date(FIXED_TIME.getTime() + 30_000),
      },
      { ...base(), deliveryState: "claimed", attemptCount: 1 },
      { ...base(), deliveredAt: FIXED_TIME },
      {
        ...base(),
        deliveryState: "retry",
        attemptCount: 8,
        failureClass: "ATTEMPTS_EXHAUSTED",
        resultCorrelationId: randomUUID(),
      },
    ]
    await db.collection<ProofDocument>("notifications").insertMany(malformed)
    for (const ignored of malformed) {
      expect(ignored.sourceEventId).toBeTruthy()
      expect(await deps.outbox.claimDue("repair-worker")).toBeNull()
    }
    for (const row of await db.collection("notifications").find({}).toArray()) {
      expect(row).toMatchObject({
        deliveryState: "failed",
        failureClass: "INVALID_SOURCE",
        deliveredAt: null,
        claimOwner: null,
        claimToken: null,
        claimExpiresAt: null,
      })
      expect(() => parseConversationRealtimeOutboxDocument(row)).not.toThrow()
    }
  })

  it("stops a current lease exactly at retention expiry before TTL or lease recovery", async () => {
    if (!client || !target) return
    const db = client.db(target.databaseName)
    expectOk(
      await startServiceInquiry(
        contextFor(CLIENT_A),
        {
          context: { type: "service", id: SERVICE_ID },
          initialMessage: "Retention boundary",
          clientEventId: "retention-boundary-event-001",
        },
        keyFingerprint("retention-boundary-command-001"),
        deps
      )
    )
    let time = new Date(FIXED_TIME.getTime() + 2_592_000_000 - 1000)
    const outbox = new ConversationRealtimeOutboxRepository({
      db,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
      now: () => time,
    })
    const claim = (await outbox.claimDue("boundary-worker"))!
    expect(await outbox.isClaimCurrent("boundary-worker", claim)).toBe(true)
    time = new Date(time.getTime() + 1000)
    expect(claim.claimExpiresAt!.getTime()).toBeGreaterThan(time.getTime())
    expect(await outbox.isClaimCurrent("boundary-worker", claim)).toBe(false)
    expect(await outbox.markSent("boundary-worker", claim)).toBe(false)
    expect(await outbox.recordFailure("boundary-worker", claim)).toBe(false)
    time = claim.claimExpiresAt!
    expect(await outbox.claimDue("boundary-recovery")).toBeNull()
    expect(
      await db
        .collection<ConversationRealtimeOutboxDocument>("notifications")
        .findOne({ _id: claim._id })
    ).toMatchObject({
      deliveryState: "failed",
      failureClass: "RETENTION_EXPIRED",
    })
  })
})
