import "server-only"

import { MongoServerError } from "mongodb"

function isMongoErrorLike(error: unknown): error is {
  code?: unknown
  name?: unknown
  hasErrorLabel?: unknown
} {
  return typeof error === "object" && error !== null
}

export function hasMongoErrorLabel(error: unknown, label: string): boolean {
  return (
    isMongoErrorLike(error) &&
    typeof error.hasErrorLabel === "function" &&
    error.hasErrorLabel(label)
  )
}

export function rethrowMongoTransactionControlError(error: unknown): void {
  if (
    hasMongoErrorLabel(error, "TransientTransactionError") ||
    hasMongoErrorLabel(error, "UnknownTransactionCommitResult")
  ) {
    throw error
  }
}

function hasMongoErrorIdentity(error: unknown): boolean {
  return (
    error instanceof MongoServerError ||
    (isMongoErrorLike(error) && error.name === "MongoServerError")
  )
}

export function isMongoDuplicateKeyError(error: unknown): boolean {
  return hasMongoErrorIdentity(error) && isMongoErrorLike(error) && error.code === 11000
}

export function isMongoDocumentValidationError(error: unknown): boolean {
  return hasMongoErrorIdentity(error) && isMongoErrorLike(error) && error.code === 121
}

export function isAcknowledgedInsertResult(
  result: unknown
): result is { acknowledged: true } {
  return (
    typeof result === "object" &&
    result !== null &&
    "acknowledged" in result &&
    result.acknowledged === true
  )
}
