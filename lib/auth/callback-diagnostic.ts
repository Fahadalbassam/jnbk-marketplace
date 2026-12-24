import "server-only"

import type { CallbackOrchestrationResult } from "@/lib/auth/callback-orchestration"
import {
  classifyMongoFailureClass,
  type MongoFailureClass,
} from "@/lib/db/mongo-failure-classification"
import { isMongoConfigurationPolicyError } from "@/lib/db/mongo-uri-policy"

export const CALLBACK_DIAGNOSTIC_CODES = [
  "auth0_callback_error",
  "session_user_missing",
  "claim_invalid",
  "connection_claim_missing",
  "connection_not_allowed",
  "issuer_mismatch",
  "identity_mapping_missing",
  "identity_conflict",
  "identity_tombstoned",
  "account_state_denied",
  "mongodb_unavailable",
  "provisioning_failed",
  "unknown_callback_failure",
] as const

export type CallbackDiagnosticCode = (typeof CALLBACK_DIAGNOSTIC_CODES)[number]

const MONGO_CONNECTIVITY_ERROR_NAMES = new Set([
  "MongoServerSelectionError",
  "MongoNetworkError",
  "MongoTimeoutError",
  "MongoTopologyClosedError",
  "MongoConnectionError",
])

export function isConnectionClaimMissing(connectionClaim: unknown): boolean {
  return (
    connectionClaim === undefined ||
    connectionClaim === null ||
    (typeof connectionClaim === "string" && connectionClaim.length === 0)
  )
}

export function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === 11000
  )
}

export function isMongoConnectivityError(error: unknown): boolean {
  if (isMongoDuplicateKeyError(error)) {
    return false
  }

  if (isMongoConfigurationPolicyError(error)) {
    return false
  }

  const errorName =
    error instanceof Error
      ? error.name
      : typeof error === "object" && error !== null && "name" in error
        ? String((error as { name: unknown }).name)
        : null

  if (errorName && MONGO_CONNECTIVITY_ERROR_NAMES.has(errorName)) {
    return true
  }

  return classifyMongoFailureClass(error) !== "mongodb_connection_unknown"
}

export function resolveMongoFailureClass(
  error: unknown
): MongoFailureClass | undefined {
  if (!isMongoConnectivityError(error)) {
    return undefined
  }
  return classifyMongoFailureClass(error)
}

export function classifyOrchestrationReasonCode(
  reasonCode: string,
  connectionClaim: unknown
): CallbackDiagnosticCode {
  switch (reasonCode) {
    case "ISSUER_MISMATCH":
      return "issuer_mismatch"
    case "CONNECTION_UNKNOWN":
      return "connection_not_allowed"
    case "PROVISIONING_TOMBSTONE":
    case "MAPPING_TOMBSTONED":
      return "identity_tombstoned"
    case "PROVISIONING_CONFLICT":
    case "MAPPING_AMBIGUOUS":
    case "MAPPING_REVOKED":
      return "identity_conflict"
    case "MAPPING_MISSING":
      return "identity_mapping_missing"
    case "ACCOUNT_STATE_DENIED":
      return "account_state_denied"
    case "SUBJECT_MISSING":
      return "claim_invalid"
    case "CLAIM_INVALID":
      return isConnectionClaimMissing(connectionClaim)
        ? "connection_claim_missing"
        : "claim_invalid"
    case "LOOKUP_FAILED":
    case "USER_LOOKUP_FAILED":
    case "MAPPING_LOOKUP_FAILED":
    case "PROVISIONING_DENIED":
    case "USER_MISSING":
      return "provisioning_failed"
    default:
      return "provisioning_failed"
  }
}

export function classifyOrchestrationResult(
  result: Extract<CallbackOrchestrationResult, { ok: false }>,
  connectionClaim: unknown
): CallbackDiagnosticCode {
  return classifyOrchestrationReasonCode(result.reasonCode, connectionClaim)
}

export function classifyCallbackCatchError(
  error: unknown
): CallbackDiagnosticCode {
  if (isMongoDuplicateKeyError(error)) {
    return "identity_conflict"
  }
  if (isMongoConnectivityError(error)) {
    return "mongodb_unavailable"
  }
  return "unknown_callback_failure"
}

export type CallbackDiagnosticLogInput = Readonly<{
  code: CallbackDiagnosticCode
  mongoFailureClass?: MongoFailureClass
}>

export function buildCallbackDiagnosticLogLine(
  input: CallbackDiagnosticLogInput
): string {
  const payload: Record<string, string> = {
    event: "jnbk_auth_callback_failed",
    code: input.code,
  }

  if (input.code === "mongodb_unavailable" && input.mongoFailureClass) {
    payload.mongo_failure_class = input.mongoFailureClass
  }

  return JSON.stringify(payload)
}

export function logCallbackDiagnostic(
  code: CallbackDiagnosticCode,
  options?: Readonly<{
    appEnv?: string
    mongoFailureClass?: MongoFailureClass
    error?: unknown
  }>
): void {
  const appEnv = options?.appEnv ?? process.env.APP_ENV
  if (appEnv !== "development") {
    return
  }

  const mongoFailureClass =
    options?.mongoFailureClass ??
    (code === "mongodb_unavailable" && options?.error
      ? resolveMongoFailureClass(options.error)
      : undefined)

  console.error(
    buildCallbackDiagnosticLogLine({
      code,
      mongoFailureClass,
    })
  )
}
