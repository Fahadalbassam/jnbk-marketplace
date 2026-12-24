import "server-only"

import type { ClientSession, Db, MongoClient } from "mongodb"

import { hasMongoErrorLabel } from "@/lib/db/repositories/insert-error"
import {
  bindTransactionalSystemWorkerRepositoryContext,
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type RepositoryResult,
  type SystemWorkerRepositoryContext,
  type TransactionalRepositoryContext,
  type TransactionalSystemWorkerRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type TransactionRunner<T> = (
  session: ClientSession | undefined
) => Promise<T>

export type RequiredTransactionFailureCode =
  | "TRANSIENT_TRANSACTION_EXHAUSTED"
  | "UNKNOWN_COMMIT_RESULT"
  | "BUSINESS_OPERATION_REJECTED"
  | "TRANSACTION_FAILED"

type RepositoryFailure = Extract<RepositoryResult<unknown>, { ok: false }>

export type RequiredTransactionOutcome<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false
      code: RequiredTransactionFailureCode
      mayHaveCommitted: boolean
      retryBusinessCommand: false
      failure?: RepositoryFailure
    }>

class RequiredTransactionAbort extends Error {
  constructor(readonly failure: RepositoryFailure) {
    super("Repository transaction rejected a business operation")
    this.name = "RequiredTransactionAbort"
  }
}

export type RequiredTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<RequiredTransactionOutcome<T>>

export type RequiredSystemWorkerTransactionRunner = <T>(
  context: SystemWorkerRepositoryContext,
  run: (
    context: TransactionalSystemWorkerRepositoryContext
  ) => Promise<RepositoryResult<T>>
) => Promise<RequiredTransactionOutcome<T>>

/**
 * Binds the Mongo client once so higher-level repository composers can accept
 * a real required transaction dependency instead of an inert capability flag.
 */
export function createRequiredSystemWorkerTransactionRunner(
  client: MongoClient
): RequiredSystemWorkerTransactionRunner {
  return <T>(
    context: SystemWorkerRepositoryContext,
    run: (
      context: TransactionalSystemWorkerRepositoryContext
    ) => Promise<RepositoryResult<T>>
  ) => runRequiredSystemWorkerTransaction(client, context, run)
}

export function classifyRequiredTransactionFailure(
  error: unknown
): Exclude<RequiredTransactionOutcome<never>, { ok: true }> {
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

/**
 * Required Mongo transaction boundary for account-integrity commands.
 * MongoDB may retry `run`, so callers must mint stable command IDs before entry
 * and keep the callback free of non-Mongo side effects.
 */
export async function runRequiredTransaction<T>(
  client: MongoClient,
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
): Promise<RequiredTransactionOutcome<T>> {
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
          throw new RequiredTransactionAbort(candidate)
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
    if (error instanceof RequiredTransactionAbort) {
      return Object.freeze({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        mayHaveCommitted: false,
        retryBusinessCommand: false,
        failure: error.failure,
      })
    }
    return classifyRequiredTransactionFailure(error)
  } finally {
    await session.endSession()
  }
}

/**
 * Required Mongo transaction boundary for trusted governance workers. The
 * caller-minted command digest and worker identity stay stable when Mongo
 * retries the callback; only the transaction-attempt identity is renewed.
 */
export async function runRequiredSystemWorkerTransaction<T>(
  client: MongoClient,
  context: SystemWorkerRepositoryContext,
  run: (
    context: TransactionalSystemWorkerRepositoryContext
  ) => Promise<RepositoryResult<T>>
): Promise<RequiredTransactionOutcome<T>> {
  const session = client.startSession()
  try {
    let value: T | undefined
    await session.withTransaction(
      async () => {
        const candidate = await run(
          bindTransactionalSystemWorkerRepositoryContext(
            context,
            session,
            createRepositoryTransactionAttemptIdentity()
          )
        )
        if (!candidate.ok) {
          throw new RequiredTransactionAbort(candidate)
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
    if (error instanceof RequiredTransactionAbort) {
      return Object.freeze({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        mayHaveCommitted: false,
        retryBusinessCommand: false,
        failure: error.failure,
      })
    }
    return classifyRequiredTransactionFailure(error)
  } finally {
    await session.endSession()
  }
}

export async function runWithOptionalTransaction<T>(
  client: MongoClient,
  _db: Db,
  run: TransactionRunner<T>
): Promise<T> {
  const session = client.startSession()
  try {
    let result: T | undefined
    await session.withTransaction(async () => {
      result = await run(session)
    })
    return result as T
  } finally {
    await session.endSession()
  }
}
