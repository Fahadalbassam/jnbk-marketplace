// @vitest-environment node

import { createHash, randomUUID } from "node:crypto"

import { MongoClient, type Db } from "mongodb"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

const runtimeMocks = vi.hoisted(() => ({
  uploadServerNow: vi.fn<() => Date>(),
  resolveUploadScanDirective: vi.fn(),
  resolveUploadDecisionDirective: vi.fn(),
  resolveUploadFinalization: vi.fn(),
  resolveUploadHoldDirective: vi.fn(),
}))

vi.mock("@/lib/uploads/runtime-boundary", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/uploads/runtime-boundary")>()
  return {
    ...actual,
    uploadServerNow: runtimeMocks.uploadServerNow,
    resolveUploadScanDirective: runtimeMocks.resolveUploadScanDirective,
    resolveUploadDecisionDirective: runtimeMocks.resolveUploadDecisionDirective,
    resolveUploadFinalization: runtimeMocks.resolveUploadFinalization,
    resolveUploadHoldDirective: runtimeMocks.resolveUploadHoldDirective,
  }
})

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { deliverMessageAttachmentHandler } from "@/lib/api/v1/message-attachment-route"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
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
  repositoryFailure,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { hashProviderAgreementContent } from "@/lib/domain/providers/provider-agreement"
import type { MessageCreateRequestV1 } from "@/lib/contracts/conversations/conversation-v1"
import {
  listMessages,
  sendMessage,
  startServiceInquiry,
  type ConversationApplicationDeps,
} from "@/lib/services/conversations/conversation-application"
import { inspectMessageAttachmentBytes } from "@/lib/uploads/message-attachment-integrity"
import { runLocalMessageAttachmentMalwareProof } from "@/lib/uploads/message-attachment-local-malware-proof"
import {
  completeMessageAttachmentUpload,
  createMessageAttachmentUploadIntent,
  loadMessageAttachmentUploadRuntime,
  parseCreateMessageAttachmentIntentBody,
  type MessageAttachmentUploadAuthContext,
  type MessageAttachmentUploadRuntime,
} from "@/lib/uploads/message-attachment-authority"
import {
  MESSAGE_ATTACHMENT_INTEGRITY_POLICY_ID,
  MESSAGE_ATTACHMENT_MALWARE_POLICY_ID,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"
import {
  installMessageAttachmentObjectReadSeam,
  type MessageAttachmentObjectReadTestController,
} from "@/lib/uploads/message-attachment-object-read-seam"
import { createMessageAttachmentTestAuthority } from "@/lib/uploads/message-attachment-test-authority"
import {
  createUploadTargetObjectManifest,
  createUploadTargetSet,
} from "@/lib/uploads/manifest"
import { storeFakeUploadBytes } from "@/lib/uploads/transfer"
import type {
  UploadDecisionCandidate,
  UploadRecord,
} from "@/lib/uploads/contracts"
import type {
  UploadDecisionDirective,
  UploadFinalizationResult,
} from "@/lib/uploads/runtime-boundary"
import type { RequiredTransactionOutcome } from "@/lib/db/run-with-transaction"
import { readP5C1A2DisposableMongoTarget } from "@/tests/integration/p5c1a2-disposable-mongo-target"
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
const PROOF_TIME = new Date("2026-09-10T14:00:00.000Z")
const target = readP5C1A2DisposableMongoTarget()
const client = target ? new MongoClient(target.uri) : null
type ProofDocument = Record<string, unknown> & { _id: string }

let db: Db
let runtime: MessageAttachmentUploadRuntime
let deps: ConversationApplicationDeps
let objectController: MessageAttachmentObjectReadTestController
const bytesByUploadId = new Map<string, Buffer>()

function contextFor(
  userId: InternalUserId,
  suffix = randomUUID()
): RepositoryContext {
  return Object.freeze({
    requestId: `p5c1a2-${suffix}`,
    correlationId: `p5c1a2-${suffix}`,
    actorUserId: userId,
    securityVersion: 1,
  })
}

function authFor(userId: InternalUserId): MessageAttachmentUploadAuthContext {
  return Object.freeze({
    principal: Object.freeze({ userId }),
    repositoryContext: contextFor(userId),
    config: Object.freeze({
      mongodb: Object.freeze({ dbName: target!.databaseName }),
    }),
  })
}

function routeAuthFor(userId: InternalUserId): AuthenticatedAccountApiContext {
  return {
    ok: true,
    principal: { userId },
    repositoryContext: contextFor(userId),
    config: { mongodb: { dbName: target!.databaseName } },
  } as AuthenticatedAccountApiContext
}

function keyFingerprint(value: string): string {
  return fingerprintIdempotencyKey(value, {
    idempotency: { fingerprintKey: "p5c1a2-disposable-proof-key" },
  } as never)
}

function resultValue<T>(
  result: { ok: true; value: T } | { ok: false; code?: string }
): T {
  expect(
    result.ok,
    result.ok ? undefined : `Failure code: ${result.code ?? "UNKNOWN"}`
  ).toBe(true)
  if (!result.ok)
    throw new Error(
      `Expected successful result; received ${result.code ?? "UNKNOWN"}`
    )
  return result.value
}

function transactionValue<T>(result: RequiredTransactionOutcome<T>): T {
  expect(
    result.ok,
    result.ok
      ? undefined
      : `Transaction failure: ${result.code}${result.failure?.message ? ` (${result.failure.message})` : ""}`
  ).toBe(true)
  if (!result.ok) throw new Error(result.failure?.message ?? result.code)
  return result.value
}

async function bootstrapIndexes(database: Db): Promise<void> {
  const requiredCollections = new Set([
    "conversations",
    "conversation_participants",
    "messages",
    "unsafe_command_idempotency",
    "audit_events",
    "notifications",
    "uploads",
    "upload_decisions",
    "upload_references",
    "upload_holds",
  ])
  for (const entry of INDEX_MANIFEST) {
    if (!requiredCollections.has(entry.collection)) continue
    await database.collection(entry.collection).createIndex(entry.keys, {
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

async function seedEligiblePublishedService(database: Db): Promise<void> {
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
  await database
    .collection<ProofDocument>("services")
    .insertOne(mapServiceGigHeadToDocument(head))
  await database
    .collection<ProofDocument>("service_publications")
    .insertOne(mapServicePublicationV2ToDocument(publication))

  const agreementContent = {
    en: "P5C1A2 isolated proof provider agreement.",
    ar: "اتفاقية مزود لإثبات P5C1A2 المعزول.",
  }
  const agreementHash = hashProviderAgreementContent(agreementContent)
  const agreementVersion = "p5c1a2-agreement-v1"
  await database.collection<ProofDocument>("users").insertOne({
    _id: PROVIDER_B,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
    securityVersion: 1,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
  })
  await database.collection<ProofDocument>("provider_profiles").insertOne({
    _id: PROVIDER_ID,
    userId: PROVIDER_B,
    state: "active",
    publicHandle: "studio-one",
    publicVisibility: true,
    ...createCompleteProviderContent(),
    publicTitle: "Studio One",
    reviewPriority: 0,
    submittedAt: FIXED_TIME,
    verificationTier: "standard",
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 3,
  })
  await database.collection<ProofDocument>("provider_restrictions").insertOne({
    _id: "13000000-0000-4000-8000-000000000001",
    ownerUserId: PROVIDER_B,
    providerProfileId: PROVIDER_ID,
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    sourceType: "p5c1a2-disposable-proof",
    sourceId: "p5c1a2-disposable-proof",
    reasonCode: null,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
  })
  await database.collection<ProofDocument>("capability_grants").insertMany(
    ["services.provider", "service.publish"].map((capabilityCode, index) => ({
      _id: `14000000-0000-4000-8000-00000000000${index + 1}`,
      userId: PROVIDER_B,
      capabilityCode,
      scopeType: "account",
      scopeId: null,
      status: "active",
      sourceType: "p5c1a2-disposable-proof",
      sourceId: "p5c1a2-disposable-proof",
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
  await database
    .collection<ProofDocument>("phone_verification_evidence")
    .insertOne({
      _id: "17000000-0000-4000-8000-000000000001",
      evidenceId: "17000000-0000-4000-8000-000000000001",
      challengeId: "18000000-0000-4000-8000-000000000001",
      ownerUserId: PROVIDER_B,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      canonicalPhoneDigest: "1".repeat(64),
      phoneDigestVersion: 1,
      maskedPhone: "+9665****1234",
      source: "authentica",
      credentialBinding: {
        type: "WEB_SESSION",
        referenceDigest: "2".repeat(64),
      },
      status: "CURRENT",
      verifiedAt: new Date(FIXED_TIME.getTime() - 60_000),
      providerReferenceDigest: "3".repeat(64),
      evidenceVersion: 1,
      version: 1,
    })
  await database
    .collection<ProofDocument>("provider_agreement_versions")
    .insertOne({
      _id: agreementVersion,
      agreementKey: "PROVIDER_AGREEMENT",
      version: agreementVersion,
      publicationState: "PUBLISHED",
      effectiveAt: new Date(FIXED_TIME.getTime() - 60_000),
      contentByLocale: agreementContent,
      contentHash: agreementHash,
      createdAt: new Date(FIXED_TIME.getTime() - 60_000),
    })
  await database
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
      requestId: "p5c1a2-disposable-proof",
      correlationId: "p5c1a2-disposable-proof",
      networkDigest: null,
      createdAt: new Date(FIXED_TIME.getTime() - 30_000),
    })
}

function createDependencies(
  database: Db,
  uploads = runtime.uploads,
  audit = new ConversationAuditRepository({
    db: database,
    now: () => PROOF_TIME,
  })
): ConversationApplicationDeps {
  if (!client) throw new Error("Disposable client unavailable")
  return Object.freeze({
    client,
    conversations: new ConversationRepository({ db: database }),
    participants: new ConversationParticipantRepository({ db: database }),
    messages: new MessageRepository({ db: database }),
    audit,
    outbox: new ConversationRealtimeOutboxRepository({
      db: database,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
      now: () => PROOF_TIME,
    }),
    idempotency: new ConversationCommandIdempotencyRepository({
      db: database,
      now: () => PROOF_TIME,
    }),
    publicServices: new PublicServiceRepository({ db: database }),
    profiles: new ProfileRepository({ db: database }),
    uploads,
    now: () => PROOF_TIME,
    environment: "test",
  })
}

async function startInquiry(): Promise<string> {
  return resultValue(
    await startServiceInquiry(
      contextFor(CLIENT_A),
      {
        context: { type: "service", id: SERVICE_ID },
        clientEventId: `create-${randomUUID()}`,
      },
      keyFingerprint(`create-${randomUUID()}`),
      deps
    )
  ).conversationId
}

function pdfBytes(label: string): Buffer {
  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\n`,
  ]
  let document = `%PDF-1.4\n% ${label}\n`
  const offsets: number[] = []
  for (const object of objects) {
    offsets.push(Buffer.byteLength(document, "latin1"))
    document += object
  }
  const xrefOffset = Buffer.byteLength(document, "latin1")
  document += `xref\n0 4\n0000000000 65535 f \n`
  document += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("")
  document += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(document, "latin1")
}

async function createFinalizedAttachment(
  owner: InternalUserId,
  conversationId: string,
  suffix: string,
  bytes = pdfBytes(suffix),
  filename = `${suffix}.pdf`,
  declaredMimeType = "application/pdf",
  finalize = true
): Promise<string> {
  const auth = authFor(owner)
  const body = {
    parent: { type: "conversation_message" as const, id: conversationId },
    purpose: "message_attachment" as const,
    filename,
    declaredMimeType,
    declaredSizeBytes: bytes.length,
    declaredSha256: createHash("sha256").update(bytes).digest("hex"),
  }
  const intent = resultValue(
    await createMessageAttachmentUploadIntent({
      auth,
      runtime,
      body,
      idempotencyKey: `intent-${suffix}-12345678`,
    })
  )
  const capability = [...runtime.transferStore.entries()].find(
    ([, entry]) => entry.uploadId === intent.uploadId
  )
  if (!capability) throw new Error("Transfer capability missing")
  bytesByUploadId.set(intent.uploadId, Buffer.from(bytes))
  storeFakeUploadBytes(runtime.transferStore, capability[0], bytes, new Date())
  resultValue(
    await completeMessageAttachmentUpload({
      auth,
      runtime,
      uploadId: intent.uploadId,
      body: { expectedUploadVersion: 1 },
      idempotencyKey: `complete-${suffix}-12345678`,
    })
  )
  transactionValue(
    await runtime.coordinator.quarantineUpload(auth.repositoryContext, {
      uploadId: intent.uploadId,
      expectedUploadVersion: 2,
    })
  )
  transactionValue(
    await runtime.coordinator.queueUploadScan(auth.repositoryContext, {
      uploadId: intent.uploadId,
      expectedUploadVersion: 3,
    })
  )
  const scanning = transactionValue(
    await runtime.coordinator.startUploadScan(auth.repositoryContext, {
      uploadId: intent.uploadId,
      expectedUploadVersion: 4,
    })
  )
  const malwareProof = await runLocalMessageAttachmentMalwareProof(bytes)
  expect(malwareProof.ok).toBe(true)
  if (!malwareProof.ok) throw new Error("Local malware proof failed")
  transactionValue(
    await runtime.coordinator.acceptUploadDecision(auth.repositoryContext, {
      uploadId: intent.uploadId,
      expectedUploadVersion: 5,
      decisionType: "MALWARE_SCAN",
      result: "SAFE",
      reasonCode: "TEST_SCAN_SAFE",
      providerEventDigest: createHash("sha256")
        .update(`scan-${suffix}`)
        .digest("hex"),
      attemptId: scanning.attemptId,
      leaseId: scanning.leaseId,
      idempotencyKey: `scan-${suffix}-12345678`,
    })
  )
  if (!finalize) return intent.uploadId
  transactionValue(
    await runtime.coordinator.acceptUploadDecision(auth.repositoryContext, {
      uploadId: intent.uploadId,
      expectedUploadVersion: 6,
      decisionType: "MEDIA_INTEGRITY",
      result: "SAFE",
      reasonCode: "TEST_INTEGRITY_SAFE",
      providerEventDigest: createHash("sha256")
        .update(`integrity-${suffix}`)
        .digest("hex"),
      idempotencyKey: `integrity-${suffix}-12345678`,
    })
  )
  transactionValue(
    await runtime.coordinator.evaluateUploadForApproval(
      auth.repositoryContext,
      {
        uploadId: intent.uploadId,
        expectedUploadVersion: 7,
      }
    )
  )
  transactionValue(
    await runtime.coordinator.finalizeUploadTargets(auth.repositoryContext, {
      uploadId: intent.uploadId,
      expectedUploadVersion: 8,
      finalizationOperationId: randomUUID(),
    })
  )
  return intent.uploadId
}

async function send(
  actor: InternalUserId,
  input: MessageCreateRequestV1,
  key: string,
  customDeps = deps
) {
  return sendMessage(contextFor(actor), input, keyFingerprint(key), customDeps)
}

async function attachmentResponse(
  actor: InternalUserId,
  conversationId: string,
  messageId: string,
  attachmentRef: string
): Promise<Response> {
  return deliverMessageAttachmentHandler(
    new Request("http://localhost/attachment"),
    { params: Promise.resolve({ conversationId, messageId, attachmentRef }) },
    routeAuthFor(actor),
    { testDb: db }
  )
}

const proof = describe.runIf(target !== null)

proof("P5C1A2 disposable Mongo/object physical proof", () => {
  beforeAll(async () => {
    if (!client || !target) throw new Error("Disposable target unavailable")
    await client.connect()
  })

  afterAll(async () => {
    await client?.close()
  })

  beforeEach(async () => {
    if (!client || !target) throw new Error("Disposable target unavailable")
    db = client.db(target.databaseName)
    await db.dropDatabase()
    await bootstrapIndexes(db)
    await seedEligiblePublishedService(db)
    bytesByUploadId.clear()
    objectController = installMessageAttachmentObjectReadSeam()
    runtimeMocks.uploadServerNow.mockImplementation(() => new Date(PROOF_TIME))
    runtimeMocks.resolveUploadScanDirective.mockResolvedValue({
      scanPolicyId: MESSAGE_ATTACHMENT_MALWARE_POLICY_ID,
      scanPolicyVersion: "v1",
      providerCode: "LOCAL_WINDOWS_DEFENDER",
      maximumLeaseMs: 30_000,
    })
    runtimeMocks.resolveUploadDecisionDirective.mockImplementation(
      async (
        _upload: UploadRecord,
        candidate: UploadDecisionCandidate
      ): Promise<UploadDecisionDirective | null> => {
        if (candidate.decisionType === "MALWARE_SCAN") {
          return Object.freeze({
            source: "SCANNER",
            providerCode: "LOCAL_WINDOWS_DEFENDER",
            policyId: MESSAGE_ATTACHMENT_MALWARE_POLICY_ID,
            policyVersion: "v1",
            publicReasonCode: "UPLOAD_PENDING",
            internalReasonCode: "TEST_SCAN_SAFE",
            evidenceRef: "test.scan.evidence",
          })
        }
        if (candidate.decisionType === "MEDIA_INTEGRITY") {
          return Object.freeze({
            source: "GOVERNANCE",
            providerCode: "TEST_LOCAL_ATTACHMENT_INTEGRITY",
            policyId: MESSAGE_ATTACHMENT_INTEGRITY_POLICY_ID,
            policyVersion: "v1",
            publicReasonCode: "UPLOAD_PENDING",
            internalReasonCode: "TEST_INTEGRITY_SAFE",
            evidenceRef: "test.integrity.evidence",
          })
        }
        return null
      }
    )
    runtimeMocks.resolveUploadFinalization.mockImplementation(
      async (
        upload: UploadRecord,
        operationId: string
      ): Promise<UploadFinalizationResult | null> => {
        const bytes = bytesByUploadId.get(upload.uploadId)
        const source = upload.sourceManifest
        if (!bytes || !source) return null
        const inspected = await inspectMessageAttachmentBytes(
          bytes,
          upload.clientMetadata.declaredMimeType
        )
        if (!inspected.ok) return null
        const targetManifest = resultValue(
          createUploadTargetObjectManifest({
            role: "PRIVATE_FINAL",
            variant: "PRIMARY",
            storageProvider: "TEST_FAKE",
            bucketCode: "private_finalized",
            objectKey: `private/message-attachment/${upload.uploadId}`,
            objectVersion: "test-v1",
            checksumDigest: source.checksumDigest,
            actualSizeBytes: inspected.sizeBytes,
            detectedMimeType: inspected.detectedMimeType,
            sourceManifestDigest: source.manifestDigest,
            relationshipType: "IDENTITY_PRIVATE",
            transformPolicyId: "message-attachment-finalize-v1",
            transformPolicyVersion: "v1",
            transformParametersDigest: null,
            bindingPolicyId: "message-attachment-bind-v1",
            bindingPolicyVersion: "v1",
            boundAt: PROOF_TIME,
          })
        )
        const targetSet = resultValue(
          createUploadTargetSet(
            source,
            [targetManifest],
            createMessageAttachmentTestAuthority().purposePolicy
          )
        )
        objectController.put(
          {
            storageProvider: targetManifest.storageProvider,
            objectKey: targetManifest.objectKey,
            objectVersion: targetManifest.objectVersion,
            checksumDigest: targetManifest.checksumDigest,
          },
          { body: bytes, contentType: inspected.detectedMimeType }
        )
        return Object.freeze({ operationId, targetSet })
      }
    )
    runtimeMocks.resolveUploadHoldDirective.mockImplementation(
      async (
        _upload: UploadRecord,
        candidate: { holdId: string; holdType: "LEGAL"; reasonCode: string }
      ) =>
        Object.freeze({
          ...candidate,
          sourceType: "SYSTEM" as const,
          sourceIdentity: "p5c1a2-test-hold",
          blocksDelivery: true,
          blocksDeletion: true as const,
        })
    )
    runtime = await loadMessageAttachmentUploadRuntime(authFor(CLIENT_A), {
      client,
      db,
      testOnlyEnabled: true,
      transferStore: new Map(),
    })
    expect(
      runtime.enabled,
      `runtime disabled for NODE_ENV=${process.env.NODE_ENV ?? "unset"}, APP_ENV=${process.env.APP_ENV ?? "unset"}`
    ).toBe(true)
    deps = createDependencies(db)
  })

  afterEach(() => {
    objectController.dispose()
    vi.clearAllMocks()
  })

  it("proves CLIENT_A upload, atomic message binding, PROVIDER_B DTO/delivery, IDOR, integrity, and Service continuity", async () => {
    const conversationId = await startInquiry()
    const bytes = pdfBytes("happy")
    const uploadId = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "happy",
      bytes,
      "proposal.pdf"
    )
    const sent = resultValue(
      await send(
        CLIENT_A,
        {
          conversationId,
          clientEventId: "attachment-message-event-0001",
          expectedConversationVersion: 1,
          body: "",
          attachmentUploadIds: [uploadId],
        },
        "attachment-message-command-0001"
      )
    )
    const providerMessages = resultValue(
      await listMessages(
        contextFor(PROVIDER_B),
        { conversationId, cursor: null, limit: 20 },
        deps
      )
    )
    expect(providerMessages.items).toHaveLength(1)
    const attachment = providerMessages.items[0]!.attachments[0]!
    expect(attachment).toMatchObject({
      filename: "proposal.pdf",
      contentType: "application/pdf",
      sizeBytes: bytes.length,
    })
    const serialized = JSON.stringify(providerMessages)
    expect(serialized).not.toContain(uploadId)
    expect(serialized).not.toContain("private/message-attachment")
    expect(serialized).not.toContain("TEST_FAKE")
    const response = await attachmentResponse(
      PROVIDER_B,
      conversationId,
      sent.messageId,
      attachment.attachmentId
    )
    expect(response.status).toBe(200)
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
    expect(response.headers.get("content-type")).toBe("application/pdf")
    expect(response.headers.get("content-length")).toBe(String(bytes.length))
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(response.headers.get("content-disposition")).toContain("attachment")
    expect(
      await attachmentResponse(
        ATTACKER_C,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        randomUUID(),
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        randomUUID()
      ).then((item) => item.status)
    ).toBe(404)
    expect(
      await attachmentResponse(
        PROVIDER_B,
        randomUUID(),
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)

    const unboundUpload = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "unbound"
    )
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        unboundUpload
      ).then((item) => item.status)
    ).toBe(404)

    const uploadRoot = resultValue(
      await runtime.uploads.readOwnerUploadRoot(contextFor(CLIENT_A), uploadId)
    )!
    const targetObject = uploadRoot.targetSet!.targets.find(
      (item) => item.role === "PRIVATE_FINAL" && item.variant === "PRIMARY"
    )!
    const objectKey = {
      storageProvider: targetObject.storageProvider,
      objectKey: targetObject.objectKey,
      objectVersion: targetObject.objectVersion,
      checksumDigest: targetObject.checksumDigest,
    }
    objectController.put(objectKey, {
      body: Buffer.from("tampered"),
      contentType: targetObject.detectedMimeType,
    })
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    objectController.put(objectKey, { body: bytes, contentType: "text/plain" })
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    objectController.put(objectKey, {
      body: bytes,
      contentType: targetObject.detectedMimeType,
    })

    const bindingDocument = await db
      .collection<ProofDocument>("upload_references")
      .findOne({ _id: attachment.attachmentId })
    expect(bindingDocument).not.toBeNull()
    await db
      .collection<ProofDocument>("upload_references")
      .deleteOne({ _id: attachment.attachmentId })
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    await db
      .collection<ProofDocument>("upload_references")
      .insertOne(bindingDocument!)

    await db
      .collection<ProofDocument>("uploads")
      .updateOne({ _id: uploadId }, { $set: { governanceSealStatus: "STALE" } })
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    await db
      .collection<ProofDocument>("uploads")
      .updateOne(
        { _id: uploadId },
        { $set: { governanceSealStatus: "CURRENT" } }
      )
    await db.collection<ProofDocument>("uploads").updateOne(
      { _id: uploadId },
      {
        $set: {
          deletionState: "deleted",
          deletedAt: PROOF_TIME,
        },
      }
    )
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
    await db
      .collection<ProofDocument>("uploads")
      .updateOne(
        { _id: uploadId },
        { $set: { deletionState: "active", deletedAt: null } }
      )

    await db
      .collection<ProofDocument>("services")
      .updateOne({ _id: SERVICE_ID }, { $set: { visibilityState: "PAUSED" } })
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(200)

    const holdId = randomUUID()
    transactionValue(
      await runtime.coordinator.applyUploadHold(contextFor(CLIENT_A), {
        uploadId,
        expectedUploadVersion: uploadRoot.version,
        holdId,
        holdType: "LEGAL",
        reasonCode: "TEST_BLOCKING_HOLD",
        idempotencyKey: "hold-happy-12345678",
      })
    )
    expect(
      await attachmentResponse(
        PROVIDER_B,
        conversationId,
        sent.messageId,
        attachment.attachmentId
      ).then((item) => item.status)
    ).toBe(404)
  })

  it("denies attacker intent, foreign binding, unsafe/oversize/sixth input, scan-clean binding, and stale versions", async () => {
    const conversationId = await startInquiry()
    const bytes = pdfBytes("negative")
    const attackerIntent = await createMessageAttachmentUploadIntent({
      auth: authFor(ATTACKER_C),
      runtime,
      body: {
        parent: { type: "conversation_message", id: conversationId },
        purpose: "message_attachment",
        filename: "attack.pdf",
        declaredMimeType: "application/pdf",
        declaredSizeBytes: bytes.length,
      },
      idempotencyKey: "attacker-intent-12345678",
    })
    expect(attackerIntent.ok).toBe(false)

    expect(
      parseCreateMessageAttachmentIntentBody({
        parent: { type: "conversation_message", id: conversationId },
        purpose: "message_attachment",
        filename: "active.svg",
        declaredMimeType: "image/svg+xml",
        declaredSizeBytes: 10,
      }).ok
    ).toBe(false)
    expect(
      await createMessageAttachmentUploadIntent({
        auth: authFor(CLIENT_A),
        runtime,
        body: {
          parent: { type: "conversation_message", id: conversationId },
          purpose: "message_attachment",
          filename: "wrong.png",
          declaredMimeType: "application/pdf",
          declaredSizeBytes: 10,
        },
        idempotencyKey: "wrong-extension-intent-12345678",
      })
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(
      parseCreateMessageAttachmentIntentBody({
        parent: { type: "conversation_message", id: conversationId },
        purpose: "message_attachment",
        filename: "wrong.png",
        declaredMimeType: "application/pdf",
        declaredSizeBytes: 10,
      }).ok
    ).toBe(false)
    expect(
      parseCreateMessageAttachmentIntentBody({
        parent: { type: "conversation_message", id: conversationId },
        purpose: "message_attachment",
        filename: "large.pdf",
        declaredMimeType: "application/pdf",
        declaredSizeBytes: MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES + 1,
      }).ok
    ).toBe(false)

    const clientUpload = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "foreign"
    )
    const providerAttempt = await send(
      PROVIDER_B,
      {
        conversationId,
        clientEventId: "provider-foreign-event-0001",
        expectedConversationVersion: 1,
        body: "Provider cannot consume client upload.",
        attachmentUploadIds: [clientUpload],
      },
      "provider-foreign-command-0001"
    )
    expect(providerAttempt.ok).toBe(false)
    expect(await db.collection("messages").countDocuments({})).toBe(0)
    expect(await db.collection("upload_references").countDocuments({})).toBe(0)

    const scanCleanUpload = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "scan-clean",
      pdfBytes("scan-clean"),
      "scan-clean.pdf",
      "application/pdf",
      false
    )
    const scanCleanRoot = resultValue(
      await runtime.uploads.readOwnerUploadRoot(
        contextFor(CLIENT_A),
        scanCleanUpload
      )
    )!
    expect(scanCleanRoot.state).toBe("SCAN_CLEAN")
    const scanCleanBinding = await send(
      CLIENT_A,
      {
        conversationId,
        clientEventId: "scan-clean-event-0001",
        expectedConversationVersion: 1,
        body: "Not finalized.",
        attachmentUploadIds: [scanCleanUpload],
      },
      "scan-clean-command-0001"
    )
    expect(scanCleanBinding.ok).toBe(false)
    expect(await db.collection("messages").countDocuments({})).toBe(0)
    expect(await db.collection("upload_references").countDocuments({})).toBe(0)

    const stale = await send(
      CLIENT_A,
      {
        conversationId,
        clientEventId: "stale-event-0001",
        expectedConversationVersion: 99,
        body: "stale",
        attachmentUploadIds: [clientUpload],
      },
      "stale-command-0001"
    )
    expect(stale).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    const six = Array.from({ length: 6 }, () => randomUUID())
    const sixth = await send(
      CLIENT_A,
      {
        conversationId,
        clientEventId: "sixth-event-0001",
        expectedConversationVersion: 1,
        body: "six",
        attachmentUploadIds: six,
      } as MessageCreateRequestV1,
      "sixth-command-0001"
    )
    expect(sixth.ok).toBe(false)
  })

  it("proves same-key replay/conflict and exactly-one concurrent consumption", async () => {
    const conversationId = await startInquiry()
    const uploadId = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "replay"
    )
    const input = {
      conversationId,
      clientEventId: "replay-event-0001",
      expectedConversationVersion: 1,
      body: "Attached.",
      attachmentUploadIds: [uploadId],
    }
    const key = "replay-command-0001"
    const first = resultValue(await send(CLIENT_A, input, key))
    const replay = resultValue(await send(CLIENT_A, input, key))
    expect(replay.messageId).toBe(first.messageId)
    expect(replay.replayed).toBe(true)
    const differentUpload = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "different"
    )
    const conflict = await send(
      CLIENT_A,
      { ...input, attachmentUploadIds: [differentUpload] },
      key
    )
    expect(conflict).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })

    const raceConversationId = conversationId
    const raceUpload = differentUpload
    const race = await Promise.all([
      send(
        CLIENT_A,
        {
          conversationId: raceConversationId,
          clientEventId: "race-event-a-0001",
          expectedConversationVersion: 2,
          body: "A",
          attachmentUploadIds: [raceUpload],
        },
        "race-command-a-0001"
      ),
      send(
        CLIENT_A,
        {
          conversationId: raceConversationId,
          clientEventId: "race-event-b-0001",
          expectedConversationVersion: 2,
          body: "B",
          attachmentUploadIds: [raceUpload],
        },
        "race-command-b-0001"
      ),
    ])
    expect(race.filter((result) => result.ok)).toHaveLength(1)
    expect(
      await db
        .collection("messages")
        .countDocuments({ conversationId: raceConversationId })
    ).toBe(2)
    expect(
      await db
        .collection("upload_references")
        .countDocuments({ uploadId: raceUpload, state: "ACTIVE" })
    ).toBe(1)
  })

  it("rolls back all references/message state on forced reference and audit failures", async () => {
    const conversationId = await startInquiry()
    const firstUpload = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "rollback-a"
    )
    const secondUpload = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "rollback-b"
    )
    let attachCalls = 0
    const failingUploads = new Proxy(runtime.uploads, {
      get(target, property) {
        if (property === "attachUploadReference") {
          return async (
            ...args: Parameters<typeof runtime.uploads.attachUploadReference>
          ) => {
            attachCalls += 1
            return attachCalls === 1
              ? target.attachUploadReference(...args)
              : repositoryFailure("UNAVAILABLE", "forced reference failure")
          }
        }
        const value = Reflect.get(target, property, target) as unknown
        return typeof value === "function" ? value.bind(target) : value
      },
    })
    const referenceFailure = await send(
      CLIENT_A,
      {
        conversationId,
        clientEventId: "reference-rollback-event-0001",
        expectedConversationVersion: 1,
        body: "two",
        attachmentUploadIds: [firstUpload, secondUpload],
      },
      "reference-rollback-command-0001",
      createDependencies(db, failingUploads)
    )
    expect(referenceFailure).toEqual({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
    })
    expect(await db.collection("upload_references").countDocuments({})).toBe(0)
    expect(await db.collection("messages").countDocuments({})).toBe(0)
    expect(
      await db
        .collection("unsafe_command_idempotency")
        .countDocuments({ operation: "conversation.message.send" })
    ).toBe(0)

    const auditFailure = await send(
      CLIENT_A,
      {
        conversationId,
        clientEventId: "audit-rollback-event-0001",
        expectedConversationVersion: 1,
        body: "audit",
        attachmentUploadIds: [firstUpload],
      },
      "audit-rollback-command-0001",
      createDependencies(
        db,
        runtime.uploads,
        new ConversationAuditRepository({
          db,
          collectionName: "system.p5c1a2_forbidden_audit",
          now: () => PROOF_TIME,
        })
      )
    )
    expect(auditFailure).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(await db.collection("upload_references").countDocuments({})).toBe(0)
    expect(await db.collection("messages").countDocuments({})).toBe(0)
    expect(await db.collection("notifications").countDocuments({})).toBe(0)
    const snapshot = async () =>
      Object.fromEntries(
        await Promise.all(
          [
            "uploads",
            "upload_references",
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
    const beforeOutboxFailure = await snapshot()
    const outboxDeps = createDependencies(db)
    const failingOutbox = new Proxy(outboxDeps.outbox, {
      get(object, property) {
        if (property === "insertIntent")
          return async (...args: Parameters<typeof object.insertIntent>) => {
            expect((await object.insertIntent(...args)).ok).toBe(true)
            return repositoryFailure(
              "UNAVAILABLE",
              "Injected outbox failure after attachment bind"
            )
          }
        const value = Reflect.get(object, property, object) as unknown
        return typeof value === "function" ? value.bind(object) : value
      },
    })
    const outboxFailure = await send(
      CLIENT_A,
      {
        conversationId,
        clientEventId: "attachment-outbox-rollback-event-001",
        expectedConversationVersion: 1,
        body: "Attachment remains private and atomic",
        attachmentUploadIds: [firstUpload],
      },
      "attachment-outbox-rollback-command-001",
      { ...outboxDeps, outbox: failingOutbox }
    )
    expect(outboxFailure).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(await snapshot()).toEqual(beforeOutboxFailure)
    const committed = resultValue(
      await send(
        CLIENT_A,
        {
          conversationId,
          clientEventId: "attachment-outbox-success-event-001",
          expectedConversationVersion: 1,
          body: "Attachment remains private and atomic",
          attachmentUploadIds: [firstUpload],
        },
        "attachment-outbox-success-command-001",
        outboxDeps
      )
    )
    const delivery = await db
      .collection("notifications")
      .findOne({ sourceEventId: committed.eventId })
    expect(delivery).not.toBeNull()
    expect(JSON.stringify(delivery)).not.toContain(firstUpload)
    expect(JSON.stringify(delivery)).not.toContain(
      "Attachment remains private and atomic"
    )
    expect(delivery).not.toHaveProperty("recipientUserId")
  })
})
