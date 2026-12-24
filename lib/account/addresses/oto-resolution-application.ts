import "server-only"

import type { MongoClient } from "mongodb"

import {
  CURRENT_OTO_RESOLUTION_POLICY,
  OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS,
  createOtoAddressResolutionBinding,
  evaluateCurrentOtoResolutionBinding,
  type OtoAddressResolutionBindingV1,
} from "@/lib/account/addresses/provider-binding"
import {
  ADDRESS_RETENTION_POLICY_V1,
  ADDRESS_RETENTION_POLICY_VERSION,
  addCalendarMonthsUtc,
  evaluateAddressSelectableForNewCommerce,
} from "@/lib/account/addresses/retention"
import { normalizeOtoShortAddressCode } from "@/lib/account/addresses/oto-short-address-contract"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  createOtoAddressBindingDocument,
  toOtoAddressResolutionBinding,
  type OtoAddressBindingDocumentV2,
} from "@/lib/db/repositories/oto-address-binding-document"
import type { OtoAddressBindingRepository } from "@/lib/db/repositories/oto-address-binding.repository"
import type { OtoAddressBindingPersistenceOutcome } from "@/lib/db/repositories/oto-address-binding.repository"
import {
  OperationalAddressDocumentError,
  toOtoResolutionOperationalAddressFacts,
  type OtoResolutionOperationalAddressFacts,
} from "@/lib/db/repositories/operational-address-document"
import type { OperationalAddressRepository } from "@/lib/db/repositories/operational-address.repository"
import type {
  OperationalAddressAuditEventRecord,
  ServiceGigAuditRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  runServiceGigTransaction,
  type ServiceGigTransactionOutcome,
} from "@/lib/db/repositories/service-gig-transaction"
import type { OtoShortAddressProjection } from "@/lib/account/addresses/oto-short-address-contract"
import type { OtoRuntimeErrorCode } from "@/lib/shipping/oto/errors"
import { OtoRuntimeError } from "@/lib/shipping/oto/errors"

export type ResolveOperationalAddressWithOtoContext = Readonly<{
  ownerUserId: InternalUserId
  requestId: string
  correlationId: string
  securityVersion: number
  sessionRef?: string
}>

export type ResolveOperationalAddressWithOtoInput = Readonly<{
  addressId: string
  expectedVersion: number
}>

export type OtoResolvedOwnerAddress = Readonly<{
  provider: "OTO"
  addressId: string
  addressVersion: number
  locationRevision: string
  status: "RESOLVED"
  normalizedShortAddressCode: string
  resolvedAt: string
  policyValidUntil: string
  resolvedAddress: Readonly<{
    countryCode: "SA"
    regionName: string | null
    cityName: string
    districtName: string
    buildingNumber: string
    street: string
    additionalNumber: string
    postalCode: string
    formattedAddress: string
    coordinates: Readonly<{ latitude: number; longitude: number }> | null
  }>
  reused: boolean
}>

export type ResolveOperationalAddressWithOtoResult =
  | Readonly<{ ok: true; value: OtoResolvedOwnerAddress }>
  | Readonly<{ ok: false; code: OtoRuntimeErrorCode }>

export type OtoResolutionTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<ServiceGigTransactionOutcome<T>>

export type OtoResolutionApplicationDependencies = Readonly<{
  addressRepository: Pick<OperationalAddressRepository, "findOwnedActiveById">
  bindingRepository: Pick<
    OtoAddressBindingRepository,
    "findResolvedByAddressRevision" | "insertOrReuseExact"
  >
  auditRepository: Pick<ServiceGigAuditRepository, "append">
  resolveShortAddress: (
    normalizedShortAddressCode: string
  ) => Promise<OtoShortAddressProjection>
  runTransaction: OtoResolutionTransactionRunner
  now: () => Date
  createAuditEventId: () => string
}>

export function bindOtoResolutionTransactionRunner(
  client: MongoClient
): OtoResolutionTransactionRunner {
  return (context, run) => runServiceGigTransaction(client, context, run)
}

function failure(
  code: OtoRuntimeErrorCode
): ResolveOperationalAddressWithOtoResult {
  return Object.freeze({ ok: false, code })
}

function repositoryContext(
  context: ResolveOperationalAddressWithOtoContext
): RepositoryContext {
  return Object.freeze({
    requestId: context.requestId,
    correlationId: context.correlationId,
    actorUserId: context.ownerUserId,
    securityVersion: context.securityVersion,
    sessionRef: context.sessionRef,
  })
}

function bindingIdentity(facts: OtoResolutionOperationalAddressFacts) {
  return Object.freeze({
    ownerUserId: facts.ownerUserId,
    addressId: facts.addressId,
    addressVersion: facts.addressVersion,
    locationRevision: facts.locationRevision,
  })
}

function eligibleFacts(
  document: unknown,
  ownerUserId: InternalUserId,
  evaluatedAt: Date
): OtoResolutionOperationalAddressFacts | null {
  try {
    const facts = toOtoResolutionOperationalAddressFacts(document, ownerUserId)
    const normalized = facts.shortAddressCode
      ? normalizeOtoShortAddressCode(facts.shortAddressCode)
      : null
    const selectable = evaluateAddressSelectableForNewCommerce({
      policyVersion: facts.retentionPolicyVersion,
      evaluatedAt,
      activeHold: false,
      lastOwnerEditedAt: facts.lastOwnerEditedAt,
      lastPurposeUseAt: facts.lastPurposeUseAt,
      state: facts.state,
    })
    if (
      !normalized ||
      normalized !== facts.shortAddressCode ||
      facts.state !== "active" ||
      facts.selectionDisabledAt !== null ||
      !selectable.selectableForNewCommerce ||
      (facts.verificationState !== "STRUCTURE_VALID" &&
        facts.verificationState !== "SPL_VERIFIED")
    ) {
      return null
    }
    return facts
  } catch (error) {
    if (error instanceof OperationalAddressDocumentError) return null
    return null
  }
}

function ownerResult(
  binding: OtoAddressResolutionBindingV1,
  reused: boolean
): OtoResolvedOwnerAddress {
  const projection = binding.resolvedProjection
  return Object.freeze({
    provider: "OTO",
    addressId: binding.addressId,
    addressVersion: binding.addressVersion,
    locationRevision: binding.locationRevision,
    status: "RESOLVED",
    normalizedShortAddressCode: binding.normalizedShortAddressCode,
    resolvedAt: binding.resolvedAt,
    policyValidUntil: binding.policyValidUntil,
    resolvedAddress: Object.freeze({
      countryCode: "SA",
      regionName: projection.region?.name ?? null,
      cityName: projection.city.name,
      districtName: projection.district.name,
      buildingNumber: projection.nationalAddress.buildingNumber,
      street: projection.nationalAddress.street,
      additionalNumber: projection.nationalAddress.additionalNumber,
      postalCode: projection.nationalAddress.postalCode,
      formattedAddress: projection.nationalAddress.formattedAddress,
      coordinates: projection.coordinates
        ? Object.freeze({ ...projection.coordinates })
        : null,
    }),
    reused,
  })
}

function evaluateExisting(
  document: OtoAddressBindingDocumentV2 | null,
  facts: OtoResolutionOperationalAddressFacts,
  evaluatedAt: Date
): RepositoryResult<OtoAddressResolutionBindingV1 | null> {
  if (!document) return repositorySuccess(null)
  try {
    const binding = toOtoAddressResolutionBinding(document)
    const evaluation = evaluateCurrentOtoResolutionBinding({
      binding,
      address: {
        addressId: facts.addressId,
        addressVersion: facts.addressVersion,
        locationRevision: facts.locationRevision,
        shortAddressCode: facts.shortAddressCode!,
        canonicalLocation: facts.location,
      },
      currentPolicy: CURRENT_OTO_RESOLUTION_POLICY,
      evaluatedAt: evaluatedAt.toISOString(),
    })
    return repositorySuccess(evaluation.current ? binding : null)
  } catch {
    return repositoryFailure("VALIDATION_FAILED", "OTO binding is invalid")
  }
}

function resolutionAuditEvent(input: {
  eventId: string
  context: ResolveOperationalAddressWithOtoContext
  facts: OtoResolutionOperationalAddressFacts
  binding: OtoAddressResolutionBindingV1
  occurredAt: Date
}): OperationalAddressAuditEventRecord {
  return Object.freeze({
    eventId: input.eventId,
    targetType: "operational_address",
    targetId: input.facts.addressId,
    publicationId: null,
    publicationRevision: null,
    actorType: "user",
    actorId: input.context.ownerUserId,
    ownerUserId: input.context.ownerUserId,
    providerProfileId: null,
    actionCode: "operational_address.oto_resolution",
    fromStateCode: "ACTIVE",
    toStateCode: "ACTIVE",
    reasonCode: null,
    requestId: input.context.requestId,
    correlationId: input.context.correlationId,
    idempotencyKeyFingerprintRef: null,
    policyVersions: Object.freeze({
      retention: ADDRESS_RETENTION_POLICY_VERSION,
    }),
    metadata: Object.freeze({
      resourceVersion: input.facts.resourceVersion,
      addressVersion: input.facts.addressVersion,
      bindingVersion: input.binding.bindingVersion,
      purpose: input.facts.purpose,
      provider: "OTO",
      result: "resolved",
    }),
    occurredAt: new Date(input.occurredAt.getTime()),
    createdAt: new Date(input.occurredAt.getTime()),
    retention: Object.freeze({
      deletionState: "active",
      deletedAt: null,
      retentionClass: "operational_address_audit",
      retentionPolicyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      legalHold: Object.freeze({
        active: false,
        holdId: null,
        authorityCode: null,
        reviewAt: null,
        version: 1,
      }),
      purgeAfter: addCalendarMonthsUtc(
        input.occurredAt,
        ADDRESS_RETENTION_POLICY_V1.addressRevealAudit.retentionMonths
      ),
    }),
  })
}

function mapRepositoryFailure(code: string): OtoRuntimeErrorCode {
  if (code === "UNCERTAIN_WRITE") return "OTO_PERSISTENCE_UNCERTAIN"
  if (code === "VERSION_CONFLICT" || code === "STATE_CONFLICT") {
    return "OTO_VERSION_CONFLICT"
  }
  return "OTO_PERSISTENCE_FAILED"
}

export async function resolveOperationalAddressWithOto(
  dependencies: OtoResolutionApplicationDependencies,
  context: ResolveOperationalAddressWithOtoContext,
  input: ResolveOperationalAddressWithOtoInput
): Promise<ResolveOperationalAddressWithOtoResult> {
  if (
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 1
  ) {
    return failure("OTO_VERSION_CONFLICT")
  }
  const initialNow = dependencies.now()
  if (!Number.isFinite(initialNow.getTime())) {
    return failure("OTO_PERSISTENCE_FAILED")
  }
  const baseContext = repositoryContext(context)
  const address = await dependencies.addressRepository.findOwnedActiveById(
    baseContext,
    context.ownerUserId,
    input.addressId
  )
  if (!address.ok) return failure(mapRepositoryFailure(address.code))
  if (!address.value) return failure("OTO_ADDRESS_NOT_FOUND")
  if (address.value.version !== input.expectedVersion) {
    return failure("OTO_VERSION_CONFLICT")
  }
  const facts = eligibleFacts(address.value, context.ownerUserId, initialNow)
  if (!facts) return failure("OTO_ADDRESS_NOT_ELIGIBLE")

  const existing =
    await dependencies.bindingRepository.findResolvedByAddressRevision(
      baseContext,
      bindingIdentity(facts)
    )
  if (!existing.ok) return failure(mapRepositoryFailure(existing.code))
  const current = evaluateExisting(existing.value, facts, initialNow)
  if (!current.ok) return failure("OTO_PERSISTENCE_FAILED")
  if (current.value) {
    return Object.freeze({ ok: true, value: ownerResult(current.value, true) })
  }

  let auditEventId: string
  try {
    auditEventId = dependencies.createAuditEventId()
  } catch {
    return failure("OTO_PERSISTENCE_FAILED")
  }

  let projection: OtoShortAddressProjection
  try {
    projection = await dependencies.resolveShortAddress(facts.shortAddressCode!)
  } catch (error) {
    return error instanceof OtoRuntimeError
      ? failure(error.code)
      : failure("OTO_UNAVAILABLE")
  }

  const resolvedAt = dependencies.now()
  if (!Number.isFinite(resolvedAt.getTime())) {
    return failure("OTO_PERSISTENCE_FAILED")
  }
  let binding: OtoAddressResolutionBindingV1
  let bindingDocument: OtoAddressBindingDocumentV2
  try {
    binding = createOtoAddressResolutionBinding({
      address: {
        addressId: facts.addressId,
        addressVersion: facts.addressVersion,
        locationRevision: facts.locationRevision,
        shortAddressCode: facts.shortAddressCode!,
        canonicalLocation: facts.location,
      },
      projection,
      resolvedAt: resolvedAt.toISOString(),
      policyValidUntil: new Date(
        resolvedAt.getTime() + OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS
      ).toISOString(),
    })
    bindingDocument = createOtoAddressBindingDocument({
      ownerUserId: context.ownerUserId,
      binding,
    })
  } catch {
    return failure("OTO_PERSISTENCE_FAILED")
  }

  let transaction: ServiceGigTransactionOutcome<OtoAddressBindingPersistenceOutcome>
  try {
    transaction = await dependencies.runTransaction(
      baseContext,
      async (transactionContext) => {
        const currentAddress =
          await dependencies.addressRepository.findOwnedActiveById(
            transactionContext,
            context.ownerUserId,
            input.addressId
          )
        if (!currentAddress.ok) return currentAddress
        if (!currentAddress.value) {
          return repositoryFailure("NOT_FOUND", "Address not found")
        }
        if (currentAddress.value.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "Address changed")
        }
        const currentFacts = eligibleFacts(
          currentAddress.value,
          context.ownerUserId,
          resolvedAt
        )
        if (
          !currentFacts ||
          currentFacts.addressVersion !== facts.addressVersion ||
          currentFacts.locationRevision !== facts.locationRevision ||
          currentFacts.shortAddressCode !== facts.shortAddressCode
        ) {
          return repositoryFailure("VERSION_CONFLICT", "Address changed")
        }
        const persisted =
          await dependencies.bindingRepository.insertOrReuseExact(
            transactionContext,
            bindingDocument
          )
        if (!persisted.ok || !persisted.value.inserted) return persisted
        const audited = await dependencies.auditRepository.append(
          transactionContext,
          resolutionAuditEvent({
            eventId: auditEventId,
            context,
            facts: currentFacts,
            binding,
            occurredAt: resolvedAt,
          })
        )
        if (!audited.ok) return audited
        return persisted
      }
    )
  } catch {
    return failure("OTO_PERSISTENCE_FAILED")
  }

  if (!transaction.ok) {
    if (transaction.mayHaveCommitted) {
      return failure("OTO_PERSISTENCE_UNCERTAIN")
    }
    return failure(
      transaction.failure
        ? mapRepositoryFailure(transaction.failure.code)
        : "OTO_PERSISTENCE_FAILED"
    )
  }
  const persisted = evaluateExisting(
    transaction.value.document,
    facts,
    resolvedAt
  )
  if (!persisted.ok || !persisted.value) {
    return failure("OTO_PERSISTENCE_FAILED")
  }
  return Object.freeze({
    ok: true,
    value: ownerResult(persisted.value, !transaction.value.inserted),
  })
}
