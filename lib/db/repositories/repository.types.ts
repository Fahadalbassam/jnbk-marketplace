import "server-only"

import type { ClientSession } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  isServerInternalGovernanceWorkerPrincipal,
  type GovernanceWorkerPrincipal,
} from "@/lib/uploads/governance-work"

const REPOSITORY_TRANSACTION_ATTEMPT_IDENTITY = Symbol(
  "repository-transaction-attempt-identity"
)

export type RepositoryTransactionAttemptIdentity = Readonly<{
  [REPOSITORY_TRANSACTION_ATTEMPT_IDENTITY]: true
}>

const repositoryTransactionAttemptIdentities = new WeakSet<object>()

function isRepositoryTransactionAttemptIdentity(
  value: unknown
): value is RepositoryTransactionAttemptIdentity {
  return (
    typeof value === "object" &&
    value !== null &&
    repositoryTransactionAttemptIdentities.has(value)
  )
}

export function createRepositoryTransactionAttemptIdentity(): RepositoryTransactionAttemptIdentity {
  const identity = Object.freeze(
    Object.create(null) as Record<PropertyKey, never>
  ) as unknown as RepositoryTransactionAttemptIdentity
  repositoryTransactionAttemptIdentities.add(identity)
  return identity
}

export type RepositoryErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "STATE_CONFLICT"
  | "VERSION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "FEATURE_INACTIVE"
  | "VALIDATION_FAILED"
  | "UNAVAILABLE"
  | "UNCERTAIN_WRITE"

export type RepositoryResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: RepositoryErrorCode; message: string }

export type RepositoryContext = Readonly<{
  requestId: string
  correlationId: string
  actorUserId: InternalUserId
  sessionRef?: string
  securityVersion: number
  idempotencyKeyDigest?: string
  expectedVersion?: number
  session?: ClientSession
}>

export type TransactionalRepositoryContext = Omit<
  RepositoryContext,
  "session"
> &
  Readonly<{
    session: ClientSession
    transactionAttemptIdentity: RepositoryTransactionAttemptIdentity
  }>

const SYSTEM_WORKER_REPOSITORY_CONTEXT = Symbol(
  "system-worker-repository-context"
)

export type SystemWorkerRepositoryContext = Readonly<{
  requestId: string
  correlationId: string
  commandDigest: string
  systemWorker: GovernanceWorkerPrincipal
  [SYSTEM_WORKER_REPOSITORY_CONTEXT]: true
}>

export type TransactionalSystemWorkerRepositoryContext =
  SystemWorkerRepositoryContext &
    Readonly<{
      session: ClientSession
      transactionAttemptIdentity: RepositoryTransactionAttemptIdentity
    }>

const systemWorkerRepositoryContexts = new WeakSet<object>()
const transactionalSystemWorkerRepositoryContexts = new WeakSet<object>()
const CONTEXT_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const SHA256_DIGEST_PATTERN = /^[0-9a-f]{64}$/u

export function createSystemWorkerRepositoryContext(
  input: Readonly<{
    requestId: string
    correlationId: string
    commandDigest: string
    systemWorker: GovernanceWorkerPrincipal
  }>
): SystemWorkerRepositoryContext {
  if (
    !CONTEXT_TOKEN_PATTERN.test(input.requestId) ||
    !CONTEXT_TOKEN_PATTERN.test(input.correlationId) ||
    !SHA256_DIGEST_PATTERN.test(input.commandDigest) ||
    !isServerInternalGovernanceWorkerPrincipal(input.systemWorker)
  ) {
    throw new TypeError("System-worker repository context is invalid")
  }
  const context = Object.freeze({
    requestId: input.requestId,
    correlationId: input.correlationId,
    commandDigest: input.commandDigest,
    systemWorker: Object.freeze({
      principalType: input.systemWorker.principalType,
      principalCode: input.systemWorker.principalCode,
      leaseOwnerId: input.systemWorker.leaseOwnerId,
    }),
  }) as SystemWorkerRepositoryContext
  systemWorkerRepositoryContexts.add(context)
  return context
}

export function bindTransactionalSystemWorkerRepositoryContext(
  context: SystemWorkerRepositoryContext,
  session: ClientSession,
  transactionAttemptIdentity: RepositoryTransactionAttemptIdentity
): TransactionalSystemWorkerRepositoryContext {
  if (
    !systemWorkerRepositoryContexts.has(context) ||
    !session.inTransaction() ||
    !isRepositoryTransactionAttemptIdentity(transactionAttemptIdentity)
  ) {
    throw new TypeError("A system-worker repository transaction is required")
  }
  const transactional = Object.freeze({
    requestId: context.requestId,
    correlationId: context.correlationId,
    commandDigest: context.commandDigest,
    systemWorker: context.systemWorker,
    session,
    transactionAttemptIdentity,
  }) as TransactionalSystemWorkerRepositoryContext
  transactionalSystemWorkerRepositoryContexts.add(transactional)
  return transactional
}

export function assertTransactionalSystemWorkerRepositoryContext(
  context: TransactionalSystemWorkerRepositoryContext
): asserts context is TransactionalSystemWorkerRepositoryContext {
  if (
    !transactionalSystemWorkerRepositoryContexts.has(context) ||
    !context.session.inTransaction() ||
    !isRepositoryTransactionAttemptIdentity(
      context.transactionAttemptIdentity
    ) ||
    !isServerInternalGovernanceWorkerPrincipal(context.systemWorker)
  ) {
    throw new TypeError("A system-worker repository transaction is required")
  }
}

export type SystemWorkerTransactionalRepositoryContext =
  TransactionalSystemWorkerRepositoryContext
export const assertSystemWorkerTransactionalRepositoryContext =
  assertTransactionalSystemWorkerRepositoryContext

export function assertTransactionalRepositoryContext(
  context: RepositoryContext
): asserts context is TransactionalRepositoryContext {
  if (!context.session || !context.session.inTransaction()) {
    throw new TypeError("A MongoDB transaction session is required")
  }
  const attemptIdentity = (
    context as Partial<TransactionalRepositoryContext>
  ).transactionAttemptIdentity
  if (!isRepositoryTransactionAttemptIdentity(attemptIdentity)) {
    throw new TypeError("A repository transaction attempt is required")
  }
}

export type OwnershipFilter = Readonly<{
  ownerUserId: InternalUserId
}>

export type ParticipantFilter = Readonly<{
  participantUserId: InternalUserId
  conversationId?: string
  workspaceId?: string
}>

export type IdempotencyFields = Readonly<{
  idempotencyKeyDigest: string
  requestDigest: string
}>

export type VersionedDocument = Readonly<{
  version: number
}>

export type IdentityLinkProjection = Readonly<{
  _id: string
  userId: InternalUserId
  issuer: string
  subject: string
  connection: string
  status: "active" | "revoked" | "superseded"
  version: number
}>

export type UserAccountProjection = Readonly<{
  _id: InternalUserId
  status:
    | "pending"
    | "enabled"
    | "restricted"
    | "suspended"
    | "deletion_pending"
    | "deleted"
  securityVersion: number
  version: number
}>

export const IDENTITY_LINK_PROJECTION = {
  _id: 1,
  userId: 1,
  issuer: 1,
  subject: 1,
  connection: 1,
  status: 1,
  version: 1,
} as const satisfies Record<keyof IdentityLinkProjection, 1>

export const USER_ACCOUNT_PROJECTION = {
  _id: 1,
  status: 1,
  securityVersion: 1,
  version: 1,
} as const satisfies Record<keyof UserAccountProjection, 1>

export type AllowedUserStatusPatch = Readonly<{
  status?: UserAccountProjection["status"]
  securityVersion?: number
}>

export type AllowedIdentityLinkPatch = Readonly<{
  status?: IdentityLinkProjection["status"]
  version?: number
}>

export type IdentityPrincipalLookup = Readonly<{
  issuer: string
  subject: string
}>

export type ProvisionExternalPrincipalInput = Readonly<{
  principal: IdentityPrincipalLookup
  connection: string
  idempotency: IdempotencyFields
}>

export type LinkPrincipalInput = Readonly<{
  targetPrincipal: IdentityPrincipalLookup
  expectedSecurityVersion: number
  idempotency: IdempotencyFields
}>

export interface IdentityLinkReadPort {
  findActiveByPrincipal(
    ctx: RepositoryContext,
    principal: IdentityPrincipalLookup
  ): Promise<RepositoryResult<IdentityLinkProjection | null>>

  findAllByPrincipal(
    ctx: RepositoryContext,
    principal: IdentityPrincipalLookup
  ): Promise<RepositoryResult<readonly IdentityLinkProjection[]>>
}

export interface IdentityLinkWritePort {
  provisionExternalPrincipal(
    ctx: RepositoryContext,
    input: ProvisionExternalPrincipalInput
  ): Promise<RepositoryResult<{ userId: InternalUserId; linkId: string }>>

  revokeLink(
    ctx: RepositoryContext,
    input: LinkPrincipalInput
  ): Promise<RepositoryResult<{ linkId: string }>>
}

export interface UserAccountReadPort {
  findByUserId(
    ctx: RepositoryContext,
    userId: InternalUserId
  ): Promise<RepositoryResult<UserAccountProjection | null>>
}

export type StrictUpdateShape<T> = {
  readonly [K in keyof T]?: T[K]
}

export function assertStrictUpdateShape<T extends Record<string, unknown>>(
  value: unknown
): asserts value is StrictUpdateShape<T> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Update payload must be a plain object")
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key.startsWith("$") || key.includes(".")) {
      throw new TypeError("Mongo operators and dotted keys are not allowed")
    }
  }
}

export function repositoryFailure(
  code: RepositoryErrorCode,
  message: string
): RepositoryResult<never> {
  return { ok: false, code, message }
}

export function repositorySuccess<T>(value: T): RepositoryResult<T> {
  return { ok: true, value }
}
