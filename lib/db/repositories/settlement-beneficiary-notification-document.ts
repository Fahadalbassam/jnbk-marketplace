import "server-only"

import { createHash } from "node:crypto"

import type { InternalUserId } from "@/lib/db/object-id"
import type { Locale } from "@/lib/i18n/locales"

import {
  SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
  SETTLEMENT_BENEFICIARY_NOTIFICATION_CONSUMER_CODE,
  SETTLEMENT_BENEFICIARY_NOTIFICATION_TYPE,
  SETTLEMENT_BENEFICIARY_NOTIFICATION_RETENTION_POLICY_VERSION,
} from "@/lib/account/settlement-beneficiary/policy"

export const SETTLEMENT_BENEFICIARY_NOTIFICATION_COLLECTION =
  "notifications" as const

export const SETTLEMENT_BENEFICIARY_NOTIFICATION_SCHEMA_VERSION = 1 as const

export type SettlementBeneficiaryNotificationDocument = Readonly<{
  _id: string
  schemaVersion: typeof SETTLEMENT_BENEFICIARY_NOTIFICATION_SCHEMA_VERSION
  notificationType: typeof SETTLEMENT_BENEFICIARY_NOTIFICATION_TYPE
  recipientUserId: InternalUserId
  sourceEventId: string
  consumerCode: typeof SETTLEMENT_BENEFICIARY_NOTIFICATION_CONSUMER_CODE
  recipientKey: string
  channel: "email"
  purpose: "security.alert"
  templateKey: typeof SETTLEMENT_BENEFICIARY_NOTIFICATION_TYPE
  templateVersion: "1.0.0"
  locale: Locale
  templateData: Readonly<{
    bankRegistryVersion: typeof SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION
    bankCode: string
    ibanLastFour: string
  }>
  state: "queued"
  deliveryState: "pending"
  attemptCount: 0
  nextAttemptAt: Date
  claimExpiresAt: null
  providerCorrelationId: null
  lastFailureClass: null
  createdAt: Date
  updatedAt: Date
  retentionPolicyVersion: typeof SETTLEMENT_BENEFICIARY_NOTIFICATION_RETENTION_POLICY_VERSION
  purgeAfter: Date
  version: 1
}>

export type CreateSettlementBeneficiaryNotificationInput = Readonly<{
  notificationId: string
  recipientUserId: InternalUserId
  sourceEventId: string
  locale: Locale
  bankCode: string
  ibanLastFour: string
  commandTime: Date
  purgeAfter: Date
}>

export function buildSettlementBeneficiaryNotificationDocument(
  input: CreateSettlementBeneficiaryNotificationInput
): SettlementBeneficiaryNotificationDocument {
  return Object.freeze({
    _id: input.notificationId,
    schemaVersion: SETTLEMENT_BENEFICIARY_NOTIFICATION_SCHEMA_VERSION,
    notificationType: SETTLEMENT_BENEFICIARY_NOTIFICATION_TYPE,
    recipientUserId: input.recipientUserId,
    sourceEventId: input.sourceEventId,
    consumerCode: SETTLEMENT_BENEFICIARY_NOTIFICATION_CONSUMER_CODE,
    recipientKey: input.recipientUserId.toString(),
    channel: "email",
    purpose: "security.alert",
    templateKey: SETTLEMENT_BENEFICIARY_NOTIFICATION_TYPE,
    templateVersion: "1.0.0",
    locale: input.locale,
    templateData: Object.freeze({
      bankRegistryVersion: SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
      bankCode: input.bankCode,
      ibanLastFour: input.ibanLastFour,
    }),
    state: "queued",
    deliveryState: "pending",
    attemptCount: 0,
    nextAttemptAt: input.commandTime,
    claimExpiresAt: null,
    providerCorrelationId: null,
    lastFailureClass: null,
    createdAt: input.commandTime,
    updatedAt: input.commandTime,
    retentionPolicyVersion:
      SETTLEMENT_BENEFICIARY_NOTIFICATION_RETENTION_POLICY_VERSION,
    purgeAfter: input.purgeAfter,
    version: 1,
  })
}

export function settlementBeneficiarySecurityEventDigest(input: {
  ownerUserId: InternalUserId
  beneficiaryId: string
}): string {
  return createHash("sha256")
    .update("jnbk:settlement-beneficiary:security-event:v1:", "utf8")
    .update(input.ownerUserId.toString(), "utf8")
    .update(":", "utf8")
    .update(input.beneficiaryId, "utf8")
    .update(":", "utf8")
    .update("settlement_beneficiary_added", "utf8")
    .digest("hex")
}
