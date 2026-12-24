import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  AddressPurpose,
  AddressProjection,
  AllowedAddressPatch,
  CreateAddressInput,
  AddressDocument,
} from "@/lib/db/repositories/address-document"
import { ADDRESS_PROJECTION } from "@/lib/db/repositories/address-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
} from "@/lib/db/repositories/insert-error"
import {
  assertStrictUpdateShape,
  repositoryFailure,
  repositorySuccess,
  type OwnershipFilter,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

export type AddressRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class AddressRepository {
  private readonly collectionName: string

  constructor(private readonly deps: AddressRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "addresses"
  }

  private collection() {
    return this.deps.db.collection<AddressDocument>(this.collectionName)
  }

  async listByOwnerAndPurpose(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    purpose: AddressPurpose
  ): Promise<RepositoryResult<readonly AddressProjection[]>> {
    void ctx
    parseInternalUserId(owner.ownerUserId)

    const docs = await this.collection()
      .find(
        {
          ownerUserId: owner.ownerUserId,
          purpose,
          state: "active",
          schemaVersion: { $exists: false },
        } as Filter<AddressDocument>,
        { projection: ADDRESS_PROJECTION, session: ctx.session }
      )
      .toArray()

    return repositorySuccess(docs)
  }

  async findByOwnerAndId(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    addressId: string
  ): Promise<RepositoryResult<AddressProjection | null>> {
    void ctx
    parseInternalUserId(owner.ownerUserId)

    const doc = await this.collection().findOne(
      {
        _id: addressId,
        ownerUserId: owner.ownerUserId,
        state: "active",
        schemaVersion: { $exists: false },
      } as Filter<AddressDocument>,
      { projection: ADDRESS_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async createAddress(
    ctx: RepositoryContext,
    input: CreateAddressInput
  ): Promise<RepositoryResult<AddressProjection>> {
    const now = new Date()
    const document: AddressDocument = {
      _id: input.addressId,
      ownerUserId: input.ownerUserId,
      purpose: input.purpose,
      label: input.label,
      recipientName: input.recipientName,
      phone: input.phone,
      line1: input.line1,
      line2: input.line2 ?? null,
      district: input.district,
      city: input.city,
      postalCode: input.postalCode ?? null,
      country: "SA",
      isDefault: input.isDefault ?? false,
      state: "active",
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        try {
          const recovered = await this.collection().findOne(
            {
              _id: document._id,
              ownerUserId: document.ownerUserId,
              schemaVersion: { $exists: false },
            } as Filter<AddressDocument>,
            { projection: ADDRESS_PROJECTION, session: ctx.session }
          )
          if (recovered) {
            return repositorySuccess(recovered)
          }
        } catch {
          // The write and recovery read remain outcome-uncertain.
        }
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Address creation outcome is uncertain"
        )
      }
      return repositorySuccess(document)
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Address already exists")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Address is invalid")
      }

      try {
        const recovered = await this.collection().findOne(
          {
            _id: document._id,
            ownerUserId: document.ownerUserId,
            schemaVersion: { $exists: false },
          } as Filter<AddressDocument>,
          { projection: ADDRESS_PROJECTION, session: ctx.session }
        )
        if (recovered) {
          return repositorySuccess(recovered)
        }
      } catch {
        // The write and the recovery read are both uncertain; keep the
        // public result sanitized and non-retryable.
      }

      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Address creation outcome is uncertain"
      )
    }
  }

  async updateByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    addressId: string,
    expectedVersion: number,
    patch: AllowedAddressPatch
  ): Promise<RepositoryResult<AddressProjection>> {
    assertStrictUpdateShape<AllowedAddressPatch>(patch)
    parseInternalUserId(owner.ownerUserId)

    const filter: Filter<AddressDocument> = {
      _id: addressId,
      ownerUserId: owner.ownerUserId,
      state: "active",
      version: expectedVersion,
      schemaVersion: { $exists: false },
    }

    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          ...patch,
          updatedAt: new Date(),
          version: expectedVersion + 1,
        },
      },
      {
        projection: ADDRESS_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Address version conflict")
    }

    return repositorySuccess(result)
  }

  async softDeleteByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    addressId: string,
    expectedVersion: number
  ): Promise<RepositoryResult<AddressProjection>> {
    return this.updateByOwner(ctx, owner, addressId, expectedVersion, {
      state: "deleted",
      isDefault: false,
    })
  }
}
