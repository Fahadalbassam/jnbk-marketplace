// @vitest-environment node

import { type ClientSession, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  SETTLEMENT_BENEFICIARY_NOTIFICATION_COLLECTION,
  buildSettlementBeneficiaryNotificationDocument,
} from "@/lib/db/repositories/settlement-beneficiary-notification-document"
import { SettlementBeneficiaryNotificationRepository } from "@/lib/db/repositories/settlement-beneficiary-notification.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const NOTIFICATION_ID = "00000000-0000-4000-8000-000000000103"
const SECURITY_EVENT_ID = "00000000-0000-4000-8000-000000000102"
const COMMAND_TIME = new Date("2026-08-27T12:00:00.000Z")
const PURGE_AFTER = new Date("2026-11-25T12:00:00.000Z")

function transactionContext(): TransactionalRepositoryContext {
  return {
    requestId: "request-beneficiary-notification",
    correlationId: "correlation-beneficiary-notification",
    actorUserId: OWNER_ID,
    securityVersion: 1,
    session: { inTransaction: vi.fn(() => true) } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  }
}

function validInput() {
  return {
    notificationId: NOTIFICATION_ID,
    recipientUserId: OWNER_ID,
    sourceEventId: SECURITY_EVENT_ID,
    locale: "en" as const,
    bankCode: "80",
    ibanLastFour: "7519",
    commandTime: COMMAND_TIME,
    purgeAfter: PURGE_AFTER,
  }
}

function fakeDb(insertOne: ReturnType<typeof vi.fn>): Db {
  return {
    collection: vi.fn((name: string) => {
      expect(name).toBe(SETTLEMENT_BENEFICIARY_NOTIFICATION_COLLECTION)
      return { insertOne }
    }),
  } as unknown as Db
}

describe("settlement beneficiary notification repository", () => {
  it("inserts a provider-neutral queued intent inside the transaction", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new SettlementBeneficiaryNotificationRepository({
      db: fakeDb(insertOne),
    })
    const input = validInput()
    const ctx = transactionContext()

    const result = await repository.insertIntent(ctx, input)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.notificationType).toBe("settlement_beneficiary_added")
      expect(result.value.channel).toBe("email")
      expect(result.value.templateData).toEqual({
        bankRegistryVersion: "sa-bank-registry-v1",
        bankCode: "80",
        ibanLastFour: "7519",
      })
      expect(result.value).not.toHaveProperty("email")
    }
    expect(insertOne).toHaveBeenCalledWith(
      buildSettlementBeneficiaryNotificationDocument(input),
      { session: ctx.session }
    )
  })

  it("accepts the Arabic template locale and rejects unsupported values", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new SettlementBeneficiaryNotificationRepository({
      db: fakeDb(insertOne),
    })

    await expect(
      repository.insertIntent(transactionContext(), {
        ...validInput(),
        locale: "ar",
      })
    ).resolves.toMatchObject({ ok: true, value: { locale: "ar" } })

    const unsupported = await repository.insertIntent(transactionContext(), {
      ...validInput(),
      locale: "../../hostile-template",
    } as never)
    expect(unsupported).toEqual({
      ok: false,
      code: "VALIDATION_FAILED",
      message: "Notification locale invalid",
    })
    expect(insertOne).toHaveBeenCalledOnce()
  })

  it.each([
    "email",
    "iban",
    "beneficiaryName",
    "fingerprint",
    "token",
    "phone",
  ] as const)(
    "rejects sensitive field %s on the request object",
    async (field) => {
      const insertOne = vi.fn()
      const repository = new SettlementBeneficiaryNotificationRepository({
        db: fakeDb(insertOne),
      })
      const request = {
        ...validInput(),
        [field]: "must-not-persist",
      }

      const result = await repository.insertIntent(
        transactionContext(),
        request as never
      )

      expect(result).toEqual({
        ok: false,
        code: "VALIDATION_FAILED",
        message: "Notification intent contains sensitive field",
      })
      expect(insertOne).not.toHaveBeenCalled()
    }
  )
})
