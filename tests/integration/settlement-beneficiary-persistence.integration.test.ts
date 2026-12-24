import {
  MongoClient,
  type CreateIndexesOptions,
  type Db,
  type IndexSpecification,
} from "mongodb"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import {
  bindSettlementBeneficiaryTransactionRunner,
  executeCreateInitialSettlementBeneficiary,
  type SettlementBeneficiaryApplicationDependencies,
} from "@/lib/account/settlement-beneficiary/application"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { parseInternalUserId } from "@/lib/db/object-id"
import { AccountSecurityEventRepository } from "@/lib/db/repositories/account-security-event.repository"
import { SettlementBeneficiaryNotificationRepository } from "@/lib/db/repositories/settlement-beneficiary-notification.repository"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import {
  repositoryFailure,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  createStepUpAuthority,
  issueStepUpEvidence,
} from "@/lib/security/step-up/application"
import type { StepUpEvidenceBindings } from "@/lib/security/step-up/types"
import { readDisposableMongoTarget } from "@/tests/integration/disposable-mongo-target"

const { uri, databaseName } = readDisposableMongoTarget()
const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 15_000,
  connectTimeoutMS: 15_000,
})
const database = client.db(databaseName)

let now = new Date()
const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const BENEFICIARY_ID = "00000000-0000-4000-8000-000000000101"
const SECURITY_EVENT_ID = "00000000-0000-4000-8000-000000000102"
const NOTIFICATION_ID = "00000000-0000-4000-8000-000000000103"
const IDEMPOTENCY_RECORD_ID = "00000000-0000-4000-8000-000000000104"
const SECONDARY_BENEFICIARY_ID = "00000000-0000-4000-8000-000000000201"
const SECONDARY_SECURITY_EVENT_ID = "00000000-0000-4000-8000-000000000202"
const SECONDARY_NOTIFICATION_ID = "00000000-0000-4000-8000-000000000203"
const SECONDARY_IDEMPOTENCY_RECORD_ID = "00000000-0000-4000-8000-000000000204"
const KEY_FINGERPRINT = "a".repeat(64)
const IBAN = generateSyntheticSaudiIban("settlement-integration", "80")
const BENEFICIARY_NAME = "Integration Beneficiary"
const STEP_UP_KEY = "integration-step-up-key-material".repeat(2)

type ReservedTuple = Readonly<{
  beneficiaryId: string
  securityEventId: string
  notificationId: string
  idempotencyRecordId: string
}>

const PRIMARY_TUPLE: ReservedTuple = Object.freeze({
  beneficiaryId: BENEFICIARY_ID,
  securityEventId: SECURITY_EVENT_ID,
  notificationId: NOTIFICATION_ID,
  idempotencyRecordId: IDEMPOTENCY_RECORD_ID,
})

const SECONDARY_TUPLE: ReservedTuple = Object.freeze({
  beneficiaryId: SECONDARY_BENEFICIARY_ID,
  securityEventId: SECONDARY_SECURITY_EVENT_ID,
  notificationId: SECONDARY_NOTIFICATION_ID,
  idempotencyRecordId: SECONDARY_IDEMPOTENCY_RECORD_ID,
})

const contractCollections = new Set([
  "seller_settlement_beneficiaries",
  "unsafe_command_idempotency",
  "account_security_events",
  "notifications",
  "rate_limit_state",
])

const context: RepositoryContext = Object.freeze({
  requestId: "settlement-integration-request",
  correlationId: "settlement-integration-correlation",
  actorUserId: OWNER_ID,
  securityVersion: 1,
})

const bindings: StepUpEvidenceBindings = Object.freeze({
  userId: OWNER_ID,
  identityLinkId: "integration-identity-link",
  webSessionId: "integration-web-session",
  actionFamily: "settlement_beneficiary_write",
  securityVersion: 1,
})

async function createContractIndexes(db: Db): Promise<void> {
  for (const entry of INDEX_MANIFEST.filter(
    (candidate) =>
      contractCollections.has(candidate.collection) &&
      candidate.reservedInactive !== true
  )) {
    const options: CreateIndexesOptions = { name: entry.name }
    if (entry.unique !== undefined) options.unique = entry.unique
    if (entry.sparse !== undefined) options.sparse = entry.sparse
    if (entry.expireAfterSeconds !== undefined) {
      options.expireAfterSeconds = entry.expireAfterSeconds
    }
    if (entry.partialFilterExpression !== undefined) {
      options.partialFilterExpression = entry.partialFilterExpression
    }
    await db
      .collection(entry.collection)
      .createIndex(entry.keys as IndexSpecification, options)
  }
}

async function clearContractCollections(): Promise<void> {
  await Promise.all(
    [...contractCollections].map((collection) =>
      database.collection(collection).deleteMany({})
    )
  )
}

function deterministicIds(tuple: ReservedTuple = PRIMARY_TUPLE): () => string {
  const ids = [
    tuple.beneficiaryId,
    tuple.securityEventId,
    tuple.notificationId,
    tuple.idempotencyRecordId,
  ]
  let index = 0
  return () => ids[index++] ?? tuple.beneficiaryId
}

function createRepositories() {
  const settlementBeneficiaries = new SettlementBeneficiaryRepository({
    db: database,
  })
  const unsafeCommandIdempotency = new UnsafeCommandIdempotencyRepository({
    db: database,
    now: () => new Date(now.getTime()),
  })
  return Object.freeze({
    settlementBeneficiaries,
    unsafeCommandIdempotency,
    accountSecurityEvents: new AccountSecurityEventRepository({ db: database }),
    notifications: new SettlementBeneficiaryNotificationRepository({
      db: database,
    }),
  })
}

function applicationDependencies(
  repositories: ReturnType<typeof createRepositories>,
  createId: () => string
): SettlementBeneficiaryApplicationDependencies {
  return Object.freeze({
    ...repositories,
    runTransaction: bindSettlementBeneficiaryTransactionRunner(client),
    now: () => new Date(now.getTime()),
    createId,
  })
}

async function issueCredential() {
  const authority = createStepUpAuthority({
    db: database,
    keyMaterial: STEP_UP_KEY,
  })
  const issued = await issueStepUpEvidence(authority, context, {
    bindings,
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
    authenticationMethods: ["pwd"],
    authTime: new Date(now.getTime()),
    now: new Date(now.getTime()),
  })
  if (!issued.ok) throw new Error("Step-up replay reservation failed")
  return Object.freeze({ authority, token: issued.token, bindings })
}

function commandInput(credential: Awaited<ReturnType<typeof issueCredential>>) {
  return Object.freeze({
    normalizedIban: IBAN,
    normalizedBeneficiaryName: BENEFICIARY_NAME,
    ownerAttestationAccepted: true as const,
    idempotencyKeyFingerprint: KEY_FINGERPRINT,
    stepUpCredential: credential,
  })
}

function applicationContext() {
  return Object.freeze({
    ownerUserId: OWNER_ID,
    identityLinkId: bindings.identityLinkId,
    locale: "en",
    repositoryContext: context,
  })
}

async function assertSingleCommittedTuple(
  expected: ReservedTuple = PRIMARY_TUPLE
): Promise<void> {
  expect(
    await database
      .collection("seller_settlement_beneficiaries")
      .countDocuments({ ownerUserId: OWNER_ID })
  ).toBe(1)
  expect(
    await database
      .collection("account_security_events")
      .countDocuments({ eventType: "settlement_beneficiary_added" })
  ).toBe(1)
  expect(
    await database
      .collection("notifications")
      .countDocuments({ notificationType: "settlement_beneficiary_added" })
  ).toBe(1)
  expect(
    await database.collection("unsafe_command_idempotency").countDocuments({
      state: "COMPLETED",
      resourceId: expected.beneficiaryId,
    })
  ).toBe(1)
  expect(
    await database.collection("rate_limit_state").countDocuments({
      entryType: "replay",
      state: "consumed",
    })
  ).toBe(1)

  const beneficiary = await database
    .collection<{ _id: string }>("seller_settlement_beneficiaries")
    .findOne({ _id: expected.beneficiaryId })
  const securityEvent = await database
    .collection<{ _id: string; beneficiaryId: string }>(
      "account_security_events"
    )
    .findOne({ _id: expected.securityEventId })
  const notification = await database
    .collection<{ _id: string; sourceEventId: string }>("notifications")
    .findOne({ _id: expected.notificationId })
  const command = await database
    .collection<{
      _id: string
      safeResponseRef: {
        resultKind: string
        resourceId: string
        resourceVersion: number
        statusCode: number
      }
    }>("unsafe_command_idempotency")
    .findOne({ _id: expected.idempotencyRecordId })

  expect(beneficiary?._id).toBe(expected.beneficiaryId)
  expect(securityEvent).toMatchObject({
    _id: expected.securityEventId,
    beneficiaryId: expected.beneficiaryId,
  })
  expect(notification).toMatchObject({
    _id: expected.notificationId,
    sourceEventId: expected.securityEventId,
  })
  expect(command?.safeResponseRef).toEqual({
    resultKind: "settlement_beneficiary_created",
    resourceId: expected.beneficiaryId,
    resourceVersion: 1,
    statusCode: 201,
  })
}

beforeAll(async () => {
  await client.connect()
  const hello = await database.admin().command({ hello: 1 })
  expect(hello.setName).toBe("rs0")
  expect(hello.isWritablePrimary).toBe(true)
  await database.dropDatabase()
  await createContractIndexes(database)
}, 30_000)

beforeEach(async () => {
  await clearContractCollections()
  now = new Date()
})

afterAll(async () => {
  await database.dropDatabase()
  await client.close()
})

describe("settlement beneficiary persistence integration", () => {
  it("rolls back evidence consumption and reuses the durable claim after a known abort", async () => {
    const credential = await issueCredential()
    const repositories = createRepositories()
    const realSettlement = repositories.settlementBeneficiaries
    const failedDependencies: SettlementBeneficiaryApplicationDependencies = {
      ...applicationDependencies(repositories, deterministicIds()),
      settlementBeneficiaries: {
        findAnyByOwner: realSettlement.findAnyByOwner.bind(realSettlement),
        findByOwnerAndId: realSettlement.findByOwnerAndId.bind(realSettlement),
        createInitialVerifiedBeneficiary: async () =>
          repositoryFailure("UNAVAILABLE", "Injected transaction abort"),
      },
    }

    const failed = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      commandInput(credential),
      failedDependencies
    )

    expect(failed).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(
      await database.collection("rate_limit_state").findOne({
        entryType: "replay",
      })
    ).toMatchObject({ state: "unconsumed", version: 1 })
    expect(
      await database
        .collection("seller_settlement_beneficiaries")
        .countDocuments({})
    ).toBe(0)
    expect(
      await database.collection("account_security_events").countDocuments({})
    ).toBe(0)
    expect(await database.collection("notifications").countDocuments({})).toBe(
      0
    )
    expect(
      await database
        .collection<{ _id: string }>("unsafe_command_idempotency")
        .findOne({
          _id: IDEMPOTENCY_RECORD_ID,
        })
    ).toMatchObject({ state: "FAILED_RETRYABLE" })

    const retried = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      commandInput(credential),
      applicationDependencies(repositories, () => {
        throw new Error("Retry must reuse reserved IDs")
      })
    )

    expect(retried).toMatchObject({ ok: true, statusCode: 201 })
    await assertSingleCommittedTuple()
  })

  it("elects one atomic tuple under a same-key race and replays it safely", async () => {
    const credential = await issueCredential()
    const repositories = createRepositories()
    const input = commandInput(credential)

    const results = await Promise.all([
      executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        input,
        applicationDependencies(repositories, deterministicIds(PRIMARY_TUPLE))
      ),
      executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        input,
        applicationDependencies(repositories, deterministicIds(SECONDARY_TUPLE))
      ),
    ])

    expect(
      results.filter((result) => result.ok && result.idempotent !== true)
    ).toHaveLength(1)
    const winner = results.find(
      (result) => result.ok && result.idempotent !== true
    )
    expect(winner?.ok).toBe(true)
    const electedCommand = await database
      .collection<{
        _id: string
        resourceId: string
        securityEventId: string
        notificationId: string
      }>("unsafe_command_idempotency")
      .findOne({
        recordType: "settlement_beneficiary_command",
        keyFingerprint: KEY_FINGERPRINT,
      })
    const electedTuple = [PRIMARY_TUPLE, SECONDARY_TUPLE].find(
      (candidate) =>
        electedCommand?._id === candidate.idempotencyRecordId &&
        electedCommand.resourceId === candidate.beneficiaryId &&
        electedCommand.securityEventId === candidate.securityEventId &&
        electedCommand.notificationId === candidate.notificationId
    )
    expect(electedTuple).toBeDefined()
    if (!electedTuple) {
      throw new Error("Same-key race persisted a mixed reserved-id tuple")
    }
    await assertSingleCommittedTuple(electedTuple)
    if (winner?.ok) {
      expect(winner.value.beneficiaryId).toBe(electedTuple.beneficiaryId)
    }

    const replay = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      input,
      applicationDependencies(repositories, () => {
        throw new Error("Completed replay must not mint IDs")
      })
    )
    expect(replay).toMatchObject({
      ok: true,
      statusCode: 201,
      idempotent: true,
      value: { beneficiaryId: electedTuple.beneficiaryId, version: 1 },
    })
    if (replay.ok && winner?.ok) {
      expect(replay.value).toEqual(winner.value)
    }

    const persisted = JSON.stringify(
      await Promise.all(
        [...contractCollections].map((collection) =>
          database.collection(collection).find({}).toArray()
        )
      )
    )
    expect(persisted).not.toContain(IBAN)
    expect(persisted).not.toContain(credential.token)
  })
})
