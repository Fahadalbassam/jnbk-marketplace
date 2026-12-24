import "server-only"

import type { Db, Filter } from "mongodb"

import type { OperationalAddressPurpose } from "@/lib/account/addresses/types"
import { OPERATIONAL_ADDRESS_SCHEMA_VERSION } from "@/lib/account/addresses/types"
import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  OperationalAddressDocumentError,
  parseOperationalAddressDocumentV2,
  type OperationalAddressDocumentV2,
} from "@/lib/db/repositories/operational-address-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

const OPAQUE_ADDRESS_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/u

type OperationalAddressCollectionDocument = OperationalAddressDocumentV2

export type OperationalAddressRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export type OperationalAddressDefaultMutationInput = Readonly<{
  ownerUserId: InternalUserId
  purpose: OperationalAddressPurpose
  addressId: string
  expectedVersion: number
  updatedAt: Date
}>

export type OperationalAddressDeleteMutationInput = Readonly<{
  ownerUserId: InternalUserId
  addressId: string
  expectedVersion: number
  updatedAt: Date
  stateChangedAt: Date
  precisePiiPurgeAfter: Date
  tombstonePurgeAfter: Date
}>

function validPurpose(value: unknown): value is OperationalAddressPurpose {
  return value === "buyer_destination" || value === "seller_origin"
}

function validAddressId(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_ADDRESS_ID.test(value)
}

function validVersion(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function invalidInput(): RepositoryResult<never> {
  return repositoryFailure(
    "VALIDATION_FAILED",
    "Operational address repository input is invalid"
  )
}

function parseDocument(
  value: unknown
): RepositoryResult<OperationalAddressDocumentV2> {
  try {
    return repositorySuccess(parseOperationalAddressDocumentV2(value))
  } catch (error) {
    if (error instanceof OperationalAddressDocumentError) return invalidInput()
    throw error
  }
}

function parseDocuments(
  values: readonly unknown[]
): RepositoryResult<readonly OperationalAddressDocumentV2[]> {
  const documents: OperationalAddressDocumentV2[] = []
  for (const value of values) {
    const parsed = parseDocument(value)
    if (!parsed.ok) return parsed
    documents.push(parsed.value)
  }
  return repositorySuccess(Object.freeze(documents))
}

function validateOwnerAndPurpose(
  ownerUserId: InternalUserId,
  purpose: OperationalAddressPurpose
): boolean {
  try {
    parseInternalUserId(ownerUserId)
  } catch {
    return false
  }
  return validPurpose(purpose)
}

export class OperationalAddressRepository {
  private readonly collectionName: string

  constructor(private readonly deps: OperationalAddressRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "addresses"
  }

  private collection() {
    return this.deps.db.collection<OperationalAddressCollectionDocument>(
      this.collectionName
    )
  }

  async listActiveByOwnerAndPurpose(
    context: RepositoryContext,
    ownerUserId: InternalUserId,
    purpose: OperationalAddressPurpose
  ): Promise<RepositoryResult<readonly OperationalAddressDocumentV2[]>> {
    if (!validateOwnerAndPurpose(ownerUserId, purpose)) return invalidInput()
    try {
      const documents = await this.collection()
        .find(
          {
            schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
            ownerUserId,
            purpose,
            state: "active",
          } as Filter<OperationalAddressCollectionDocument>,
          { session: context.session }
        )
        .sort({ createdAt: 1, _id: 1 })
        .toArray()
      return parseDocuments(documents)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Operational address list unavailable"
      )
    }
  }

  async findOwnedActiveById(
    context: RepositoryContext,
    ownerUserId: InternalUserId,
    addressId: string
  ): Promise<RepositoryResult<OperationalAddressDocumentV2 | null>> {
    return this.findOwnedById(context, ownerUserId, addressId, true)
  }

  async findOwnedIncludingInactiveById(
    context: RepositoryContext,
    ownerUserId: InternalUserId,
    addressId: string
  ): Promise<RepositoryResult<OperationalAddressDocumentV2 | null>> {
    return this.findOwnedById(context, ownerUserId, addressId, false)
  }

  private async findOwnedById(
    context: RepositoryContext,
    ownerUserId: InternalUserId,
    addressId: string,
    activeOnly: boolean
  ): Promise<RepositoryResult<OperationalAddressDocumentV2 | null>> {
    if (!validAddressId(addressId)) return invalidInput()
    try {
      parseInternalUserId(ownerUserId)
    } catch {
      return invalidInput()
    }
    try {
      const document = await this.collection().findOne(
        {
          schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
          ownerUserId,
          _id: addressId,
          ...(activeOnly ? { state: "active" as const } : {}),
        } as Filter<OperationalAddressCollectionDocument>,
        { session: context.session }
      )
      if (document === null) return repositorySuccess(null)
      return parseDocument(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Operational address lookup unavailable"
      )
    }
  }

  async findActiveDefault(
    context: RepositoryContext,
    ownerUserId: InternalUserId,
    purpose: OperationalAddressPurpose
  ): Promise<RepositoryResult<OperationalAddressDocumentV2 | null>> {
    if (!validateOwnerAndPurpose(ownerUserId, purpose)) return invalidInput()
    try {
      const document = await this.collection().findOne(
        {
          schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
          ownerUserId,
          purpose,
          state: "active",
          isDefault: true,
        } as Filter<OperationalAddressCollectionDocument>,
        { session: context.session }
      )
      if (document === null) return repositorySuccess(null)
      return parseDocument(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Operational address default unavailable"
      )
    }
  }

  async findDefaultPromotionCandidate(
    context: TransactionalRepositoryContext,
    ownerUserId: InternalUserId,
    purpose: OperationalAddressPurpose,
    excludedAddressId: string
  ): Promise<RepositoryResult<OperationalAddressDocumentV2 | null>> {
    assertTransactionalRepositoryContext(context)
    if (
      !validateOwnerAndPurpose(ownerUserId, purpose) ||
      !validAddressId(excludedAddressId)
    ) {
      return invalidInput()
    }
    try {
      const document = await this.collection().findOne(
        {
          schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
          ownerUserId,
          purpose,
          state: "active",
          _id: { $ne: excludedAddressId },
        } as Filter<OperationalAddressCollectionDocument>,
        { session: context.session, sort: { createdAt: 1, _id: 1 } }
      )
      if (document === null) return repositorySuccess(null)
      return parseDocument(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Default promotion lookup unavailable"
      )
    }
  }

  async insertExact(
    context: TransactionalRepositoryContext,
    document: OperationalAddressDocumentV2
  ): Promise<RepositoryResult<OperationalAddressDocumentV2>> {
    assertTransactionalRepositoryContext(context)
    const parsed = parseDocument(document)
    if (!parsed.ok) return parsed
    if (
      parsed.value.ownerUserId !== context.actorUserId ||
      !validAddressId(parsed.value._id)
    ) {
      return invalidInput()
    }
    try {
      const result = await this.collection().insertOne(parsed.value, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess(parsed.value)
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Address insert outcome uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Operational address conflict"
        )
      }
      if (isMongoDocumentValidationError(error)) return invalidInput()
      return repositoryFailure(
        "UNAVAILABLE",
        "Operational address insert unavailable"
      )
    }
  }

  async replaceOwnedActiveCas(
    context: TransactionalRepositoryContext,
    document: OperationalAddressDocumentV2,
    expectedVersion: number
  ): Promise<RepositoryResult<OperationalAddressDocumentV2>> {
    assertTransactionalRepositoryContext(context)
    const parsed = parseDocument(document)
    if (
      !parsed.ok ||
      !validVersion(expectedVersion) ||
      (parsed.ok &&
        (!validAddressId(parsed.value._id) ||
          parsed.value.ownerUserId !== context.actorUserId ||
          parsed.value.state !== "active" ||
          parsed.value.version !== expectedVersion + 1))
    ) {
      return invalidInput()
    }
    try {
      const result = await this.collection().replaceOne(
        {
          _id: parsed.value._id,
          schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
          ownerUserId: context.actorUserId,
          state: "active",
          version: expectedVersion,
        } as Filter<OperationalAddressCollectionDocument>,
        parsed.value,
        { session: context.session }
      )
      if (!result.acknowledged) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Address replace outcome uncertain"
        )
      }
      return result.matchedCount === 1
        ? repositorySuccess(parsed.value)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Operational address CAS conflict"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Operational address conflict"
        )
      }
      if (isMongoDocumentValidationError(error)) return invalidInput()
      return repositoryFailure(
        "UNAVAILABLE",
        "Operational address replace unavailable"
      )
    }
  }

  async clearActiveDefaultCas(
    context: TransactionalRepositoryContext,
    input: OperationalAddressDefaultMutationInput
  ): Promise<RepositoryResult<OperationalAddressDocumentV2>> {
    return this.mutateDefault(context, input, false)
  }

  async setActiveDefaultCas(
    context: TransactionalRepositoryContext,
    input: OperationalAddressDefaultMutationInput
  ): Promise<RepositoryResult<OperationalAddressDocumentV2>> {
    return this.mutateDefault(context, input, true)
  }

  private async mutateDefault(
    context: TransactionalRepositoryContext,
    input: OperationalAddressDefaultMutationInput,
    isDefault: boolean
  ): Promise<RepositoryResult<OperationalAddressDocumentV2>> {
    assertTransactionalRepositoryContext(context)
    if (
      !validateOwnerAndPurpose(input.ownerUserId, input.purpose) ||
      input.ownerUserId !== context.actorUserId ||
      !validAddressId(input.addressId) ||
      !validVersion(input.expectedVersion) ||
      !validDate(input.updatedAt)
    ) {
      return invalidInput()
    }
    try {
      const document = await this.collection().findOneAndUpdate(
        {
          _id: input.addressId,
          schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
          ownerUserId: input.ownerUserId,
          purpose: input.purpose,
          state: "active",
          isDefault: !isDefault,
          version: input.expectedVersion,
        } as Filter<OperationalAddressCollectionDocument>,
        {
          $set: { isDefault, updatedAt: new Date(input.updatedAt.getTime()) },
          $inc: { version: 1 },
        },
        { session: context.session, returnDocument: "after" }
      )
      if (document === null) {
        return repositoryFailure("VERSION_CONFLICT", "Default CAS conflict")
      }
      return parseDocument(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Default invariant conflict")
      }
      if (isMongoDocumentValidationError(error)) return invalidInput()
      return repositoryFailure("UNAVAILABLE", "Default mutation unavailable")
    }
  }

  async transitionOwnedActiveToDeletedCas(
    context: TransactionalRepositoryContext,
    input: OperationalAddressDeleteMutationInput
  ): Promise<RepositoryResult<OperationalAddressDocumentV2>> {
    assertTransactionalRepositoryContext(context)
    if (
      input.ownerUserId !== context.actorUserId ||
      !validAddressId(input.addressId) ||
      !validVersion(input.expectedVersion) ||
      !validDate(input.updatedAt) ||
      !validDate(input.stateChangedAt) ||
      !validDate(input.precisePiiPurgeAfter) ||
      !validDate(input.tombstonePurgeAfter)
    ) {
      return invalidInput()
    }
    try {
      const document = await this.collection().findOneAndUpdate(
        {
          _id: input.addressId,
          schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
          ownerUserId: input.ownerUserId,
          state: "active",
          version: input.expectedVersion,
        } as Filter<OperationalAddressCollectionDocument>,
        {
          $set: {
            state: "deleted",
            isDefault: false,
            updatedAt: new Date(input.updatedAt.getTime()),
            selectionDisabledAt: new Date(input.stateChangedAt.getTime()),
            stateChangedAt: new Date(input.stateChangedAt.getTime()),
            stateChangeReasonCode: "OWNER_DELETION",
            precisePiiPurgeAfter: new Date(
              input.precisePiiPurgeAfter.getTime()
            ),
            tombstonePurgeAfter: new Date(input.tombstonePurgeAfter.getTime()),
          },
          $inc: { version: 1 },
        },
        { session: context.session, returnDocument: "after" }
      )
      if (document === null) {
        return repositoryFailure("VERSION_CONFLICT", "Delete CAS conflict")
      }
      return parseDocument(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDocumentValidationError(error)) return invalidInput()
      return repositoryFailure(
        "UNAVAILABLE",
        "Operational address delete unavailable"
      )
    }
  }
}
