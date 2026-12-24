// @vitest-environment node

import { createHash, randomUUID } from "node:crypto"
import { writeFileSync } from "node:fs"

import sharp from "sharp"
import { MongoClient, type Db } from "mongodb"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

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

import type { MessageCreateRequestV1 } from "@/lib/contracts/conversations/conversation-v1"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import type { InternalUserId } from "@/lib/db/object-id"
import { ConversationAuditRepository } from "@/lib/db/repositories/conversation-audit.repository"
import { ConversationRealtimeOutboxRepository } from "@/lib/db/repositories/conversation-realtime-outbox.repository"
import { CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION } from "@/lib/domain/conversations/realtime-delivery-policy"
import { ConversationCommandIdempotencyRepository } from "@/lib/db/repositories/conversation-command-idempotency.repository"
import { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import { MessageRepository } from "@/lib/db/repositories/message.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { PublicServiceRepository } from "@/lib/db/repositories/public-service.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  listMessages,
  sendMessage,
  type ConversationApplicationDeps,
} from "@/lib/services/conversations/conversation-application"
import { inspectMessageAttachmentBytes } from "@/lib/uploads/message-attachment-integrity"
import { runLocalMessageAttachmentMalwareProof } from "@/lib/uploads/message-attachment-local-malware-proof"
import {
  completeMessageAttachmentUpload,
  createMessageAttachmentUploadIntent,
  loadMessageAttachmentUploadRuntime,
  type MessageAttachmentUploadAuthContext,
  type MessageAttachmentUploadRuntime,
} from "@/lib/uploads/message-attachment-authority"
import {
  MESSAGE_ATTACHMENT_INTEGRITY_POLICY_ID,
  MESSAGE_ATTACHMENT_MALWARE_POLICY_ID,
} from "@/lib/uploads/message-attachment-policy"
import { installMessageAttachmentObjectReadSeam } from "@/lib/uploads/message-attachment-object-read-seam"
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
import { readP5C1BDisposableMongoTarget } from "@/tests/integration/p5c1b-disposable-mongo-target"
import { BUYER_ID } from "@/tests/unit/db/service-gig-test-fixtures"

const CLIENT_A = BUYER_ID
const PROOF_TIME = new Date("2026-09-10T14:00:00.000Z")
const target = readP5C1BDisposableMongoTarget()
const conversationId = process.env.JNBK_P5C1B_CONVERSATION_ID ?? ""
const seedOutputPath = process.env.JNBK_P5C1B_ATTACHMENT_SEED_OUTPUT ?? ""
const client = target ? new MongoClient(target.uri) : null

let db: Db
let runtime: MessageAttachmentUploadRuntime
let deps: ConversationApplicationDeps
const bytesByUploadId = new Map<string, Buffer>()

function contextFor(
  userId: InternalUserId,
  suffix = randomUUID()
): RepositoryContext {
  return Object.freeze({
    requestId: `p5c1b-seed-${suffix}`,
    correlationId: `p5c1b-seed-${suffix}`,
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

function keyFingerprint(value: string): string {
  return fingerprintIdempotencyKey(value, {
    idempotency: { fingerprintKey: "p5c1b-attachment-seed-key" },
  } as never)
}

function resultValue<T>(
  result: { ok: true; value: T } | { ok: false; code?: string }
): T {
  expect(result.ok, result.ok ? undefined : `Failure: ${result.code}`).toBe(
    true
  )
  if (!result.ok) throw new Error(`Expected success; got ${result.code}`)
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
  const { INDEX_MANIFEST } = await import("@/lib/db/index-manifest")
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
    "upload_governance_work",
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

function createDependencies(
  database: Db,
  uploads: ConversationApplicationDeps["uploads"]
): ConversationApplicationDeps {
  if (!client) throw new Error("Client unavailable")
  return Object.freeze({
    client,
    conversations: new ConversationRepository({ db: database }),
    participants: new ConversationParticipantRepository({ db: database }),
    messages: new MessageRepository({ db: database }),
    outbox: new ConversationRealtimeOutboxRepository({
      db: database,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
      now: () => PROOF_TIME,
    }),
    audit: new ConversationAuditRepository({
      db: database,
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

async function pngBytes(label: string): Promise<Buffer> {
  return sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 32, g: 64, b: 128 },
    },
  })
    .png()
    .toBuffer()
    .then((bytes) => {
      void label
      return bytes
    })
}

async function createFinalizedAttachment(
  owner: InternalUserId,
  activeConversationId: string,
  suffix: string,
  bytes: Buffer,
  filename: string,
  declaredMimeType: "image/png" | "application/pdf"
): Promise<string> {
  const auth = authFor(owner)
  const body = {
    parent: { type: "conversation_message" as const, id: activeConversationId },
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
  if (!malwareProof.ok) throw new Error("Malware proof failed")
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

function configureRuntimeMocks(): void {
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
      return Object.freeze({ operationId, targetSet })
    }
  )
  runtimeMocks.resolveUploadHoldDirective.mockResolvedValue(null)
}

const proof = describe.runIf(
  target !== null &&
    /^[0-9a-f-]{36}$/u.test(conversationId) &&
    seedOutputPath.length > 0
)

proof("P5C1B browser attachment seed", () => {
  beforeAll(async () => {
    if (!client || !target) throw new Error("Disposable target unavailable")
    await client.connect()
    db = client.db(target.databaseName)
    await bootstrapIndexes(db)
    bytesByUploadId.clear()
    installMessageAttachmentObjectReadSeam()
    configureRuntimeMocks()
    runtime = await loadMessageAttachmentUploadRuntime(authFor(CLIENT_A), {
      client,
      db,
      testOnlyEnabled: true,
      transferStore: new Map(),
    })
    expect(runtime.enabled).toBe(true)
    deps = createDependencies(db, runtime.uploads)
  })

  afterAll(async () => {
    await client?.close()
  })

  it("seeds one attachment message for an existing browser conversation", async () => {
    if (!client || !target) return
    const conversation = await db
      .collection<{ _id: string; version?: number }>("conversations")
      .findOne({ _id: conversationId })
    expect(conversation?.version).toBeGreaterThan(0)

    const bytes = await pngBytes("p5c1b-browser-proof")
    const uploadId = await createFinalizedAttachment(
      CLIENT_A,
      conversationId,
      "p5c1b-browser-proof",
      bytes,
      "scope-brief.png",
      "image/png"
    )
    // P5C2B owns only fixture preparation here; the actual socket/HTTP command
    // must perform binding. The exact disposable run capability is process-local.
    if (process.env.JNBK_P5C2B_FINALIZED_ATTACHMENT_ONLY === target.runId) {
      const upload = await db
        .collection<{
          _id: string
          targetSet?: { targets?: readonly Record<string, unknown>[] }
        }>("uploads")
        .findOne({ _id: uploadId })
      const targetManifest = upload?.targetSet?.targets?.[0]
      expect(targetManifest).toBeDefined()
      writeFileSync(
        seedOutputPath,
        JSON.stringify({
          conversationId,
          uploadId,
          filename: "scope-brief.png",
          contentType: "image/png",
          objectRead: {
            storageProvider: "TEST_FAKE",
            objectKey: String(targetManifest!.objectKey),
            objectVersion: String(targetManifest!.objectVersion),
            checksumDigest: String(targetManifest!.checksumDigest),
          },
          bytesBase64: bytes.toString("base64"),
        }),
        "utf8"
      )
      return
    }
    const currentConversation = await db
      .collection<{ _id: string; version?: number }>("conversations")
      .findOne({ _id: conversationId })
    expect(currentConversation?.version).toBeGreaterThan(0)
    const input: MessageCreateRequestV1 = {
      conversationId,
      clientEventId: "p5c1b-attachment-message-event-0001",
      expectedConversationVersion: currentConversation!.version!,
      body: "",
      attachmentUploadIds: [uploadId],
    }
    const sent = resultValue(
      await sendMessage(
        contextFor(CLIENT_A),
        input,
        keyFingerprint("p5c1b-attachment-message-command-0001"),
        deps
      )
    )
    const messages = resultValue(
      await listMessages(
        contextFor(CLIENT_A),
        { conversationId, cursor: null, limit: 20 },
        deps
      )
    )
    const attachmentMessage = messages.items.find(
      (message) => message.messageId === sent.messageId
    )
    expect(attachmentMessage?.attachments[0]).toBeDefined()
    const attachment = attachmentMessage!.attachments[0]!
    expect(JSON.stringify(messages)).not.toContain(uploadId)

    const upload = await db
      .collection<{
        _id: string
        targetSet?: { targets?: readonly Record<string, unknown>[] }
      }>("uploads")
      .findOne({ _id: uploadId })
    const targetManifest = upload?.targetSet?.targets?.[0]
    expect(targetManifest).toBeDefined()

    writeFileSync(
      seedOutputPath,
      JSON.stringify(
        {
          conversationId,
          messageId: sent.messageId,
          attachmentId: attachment.attachmentId,
          filename: attachment.filename,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          objectRead: {
            storageProvider: "TEST_FAKE" as const,
            objectKey: String(targetManifest!.objectKey),
            objectVersion: String(targetManifest!.objectVersion),
            checksumDigest: String(targetManifest!.checksumDigest),
          },
          bytesBase64: bytes.toString("base64"),
        },
        null,
        2
      ),
      "utf8"
    )
  })
})
