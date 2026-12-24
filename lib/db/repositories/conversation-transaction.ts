import "server-only"

import type { MongoClient } from "mongodb"

import { hasMongoErrorLabel } from "@/lib/db/repositories/insert-error"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type ConversationTransactionFailureCode =
  | "TRANSIENT_TRANSACTION_EXHAUSTED"
  | "UNKNOWN_COMMIT_RESULT"
  | "BUSINESS_OPERATION_REJECTED"
  | "TRANSACTION_FAILED"

type RepositoryFailure = Extract<RepositoryResult<unknown>, { ok: false }>

export type ConversationTransactionOutcome<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false
      code: ConversationTransactionFailureCode
      mayHaveCommitted: boolean
      retryBusinessCommand: false
      failure?: RepositoryFailure
    }>

class ConversationTransactionAbort extends Error {
  constructor(readonly failure: RepositoryFailure) {
    super("Conversation transaction rejected a business operation")
    this.name = "ConversationTransactionAbort"
  }
}

export function classifyConversationTransactionFailure(
  error: unknown
): Exclude<ConversationTransactionOutcome<never>, { ok: true }> {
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

export async function runConversationTransaction<T>(
  client: MongoClient,
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
): Promise<ConversationTransactionOutcome<T>> {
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
          throw new ConversationTransactionAbort(candidate)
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
    if (error instanceof ConversationTransactionAbort) {
      return Object.freeze({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        mayHaveCommitted: false,
        retryBusinessCommand: false,
        failure: error.failure,
      })
    }
    return classifyConversationTransactionFailure(error)
  } finally {
    await session.endSession()
  }
}
