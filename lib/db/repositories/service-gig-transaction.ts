import "server-only"

import type { MongoClient } from "mongodb"

import { hasMongoErrorLabel } from "@/lib/db/repositories/insert-error"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type ServiceGigTransactionFailureCode =
  | "TRANSIENT_TRANSACTION_EXHAUSTED"
  | "UNKNOWN_COMMIT_RESULT"
  | "BUSINESS_OPERATION_REJECTED"
  | "TRANSACTION_FAILED"

type RepositoryFailure = Extract<RepositoryResult<unknown>, { ok: false }>

export type ServiceGigTransactionOutcome<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false
      code: ServiceGigTransactionFailureCode
      mayHaveCommitted: boolean
      retryBusinessCommand: false
      failure?: RepositoryFailure
    }>

class ServiceGigTransactionAbort extends Error {
  constructor(readonly failure: RepositoryFailure) {
    super("Service Gig transaction rejected a business operation")
    this.name = "ServiceGigTransactionAbort"
  }
}

export function classifyServiceGigTransactionFailure(
  error: unknown
): Exclude<ServiceGigTransactionOutcome<never>, { ok: true }> {
  if (hasMongoErrorLabel(error, "UnknownTransactionCommitResult")) {
    return Object.freeze({
      ok: false,
      code: "UNKNOWN_COMMIT_RESULT",
      mayHaveCommitted: true,
      retryBusinessCommand: false,
    })
  }
  if (hasMongoErrorLabel(error, "TransientTransactionError")) {
    return Object.freeze({
      ok: false,
      code: "TRANSIENT_TRANSACTION_EXHAUSTED",
      mayHaveCommitted: false,
      retryBusinessCommand: false,
    })
  }
  return Object.freeze({
    ok: false,
    code: "TRANSACTION_FAILED",
    mayHaveCommitted: false,
    retryBusinessCommand: false,
  })
}

export async function runServiceGigTransaction<T>(
  client: MongoClient,
  context: RepositoryContext,
  // MongoDB may invoke this callback more than once. Keep it free of
  // non-Mongo side effects and derive stable command identity before entering.
  run: (
    context: TransactionalRepositoryContext
  ) => Promise<RepositoryResult<T>>
): Promise<ServiceGigTransactionOutcome<T>> {
  const session = client.startSession()
  try {
    let value: T | undefined
    await session.withTransaction(
      async () => {
        const candidate = await run({
          ...context,
          session,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        })
        if (!candidate.ok) {
          throw new ServiceGigTransactionAbort(candidate)
        }
        value = candidate.value
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      }
    )
    return Object.freeze({ ok: true, value: value as T })
  } catch (error) {
    if (error instanceof ServiceGigTransactionAbort) {
      return Object.freeze({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        mayHaveCommitted: false,
        retryBusinessCommand: false,
        failure: error.failure,
      })
    }
    return classifyServiceGigTransactionFailure(error)
  } finally {
    await session.endSession()
  }
}
