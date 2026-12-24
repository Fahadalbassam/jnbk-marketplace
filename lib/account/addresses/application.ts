import "server-only"

import type { MongoClient } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"

import {
  ADDRESS_RETENTION_POLICY_V1,
  ADDRESS_RETENTION_POLICY_VERSION,
  addCalendarMonthsUtc,
} from "@/lib/account/addresses/retention"
import {
  ADDRESS_READINESS_POLICY_VERSION,
  OPERATIONAL_ADDRESS_SCHEMA_VERSION,
  maskOperationalAddressPhone,
  type OperationalAddressContact,
  type OperationalAddressPurpose,
  type OperationalAddressV2,
} from "@/lib/account/addresses/types"
import type {
  AddressCaptureSource,
  AddressCoordinates,
  CanonicalLocation,
} from "@/lib/domain/addresses/canonical-location"
import {
  initialVerificationStateForStructurallyValidCapture,
  type NationalAddress,
} from "@/lib/domain/addresses/national-address"
import {
  OperationalAddressDocumentError,
  createOperationalAddressDocumentV2,
  toOwnerPrivateOperationalAddressV2,
  type OperationalAddressDocumentV2,
  type OperationalAddressPiiInput,
  type OwnerPrivateOperationalAddressV2,
} from "@/lib/db/repositories/operational-address-document"
import type { OperationalAddressRepository } from "@/lib/db/repositories/operational-address.repository"
import type {
  OperationalAddressAuditEventRecord,
  ServiceGigAuditRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import {
  runServiceGigTransaction,
  type ServiceGigTransactionOutcome,
} from "@/lib/db/repositories/service-gig-transaction"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const OPERATIONAL_ADDRESS_APPLICATION_FAILURE_CODES = Object.freeze([
  "RESOURCE_NOT_FOUND",
  "VERSION_CONFLICT",
  "RESOURCE_STATE_INVALID",
  "DEPENDENCY_UNAVAILABLE",
  "WRITE_OUTCOME_UNCERTAIN",
  "DATA_INTEGRITY_FAILURE",
] as const)

export type OperationalAddressApplicationFailureCode =
  (typeof OPERATIONAL_ADDRESS_APPLICATION_FAILURE_CODES)[number]

export type OperationalAddressApplicationResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: OperationalAddressApplicationFailureCode }>

export type OperationalAddressCommandContext = Readonly<{
  ownerUserId: InternalUserId
  requestId: string
  correlationId: string
  sourceTransport: "WEB" | "MOBILE"
  securityVersion: number
  sessionRef?: string
}>

export type PreparedOperationalAddressMaterial = Readonly<{
  addressId: string
  purpose: OperationalAddressPurpose
  label: string
  contact: Readonly<{
    name: string
    canonicalSaudiPhone: string
  }>
  captureSource: AddressCaptureSource
  location: CanonicalLocation
  nationalAddress: NationalAddress
  coordinates: AddressCoordinates | null
  formattedAddress?: string | null
  unitOrLine2?: string | null
  deliveryInstructions?: string | null
  makeDefault?: boolean
}>

export type OperationalAddressExplicitPatch = Readonly<{
  label?: string
  contact?: Readonly<{
    name: string
    canonicalSaudiPhone: string
  }>
  location?: Readonly<{
    captureSource: AddressCaptureSource
    location: CanonicalLocation
    nationalAddress: NationalAddress
    coordinates: AddressCoordinates | null
  }>
  formattedAddress?: string | null
  unitOrLine2?: string | null
  deliveryInstructions?: string | null
}>

export type OperationalAddressMutationValue = Readonly<{
  address: OwnerPrivateOperationalAddressV2
  readinessEffect: "NONE" | "OTO_RESOLUTION_REQUIRED"
  idempotent: boolean
}>

export type OperationalAddressTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<ServiceGigTransactionOutcome<T>>

export type OperationalAddressApplicationDependencies = Readonly<{
  repository: Pick<
    OperationalAddressRepository,
    | "listActiveByOwnerAndPurpose"
    | "findOwnedActiveById"
    | "findOwnedIncludingInactiveById"
    | "findDefaultPromotionCandidate"
    | "insertExact"
    | "replaceOwnedActiveCas"
    | "clearActiveDefaultCas"
    | "setActiveDefaultCas"
    | "transitionOwnedActiveToDeletedCas"
  >
  auditRepository: Pick<ServiceGigAuditRepository, "append">
  runTransaction: OperationalAddressTransactionRunner
  now: () => Date
  createAuditEventId: () => string
  createLocationRevision: () => string
}>

export function bindOperationalAddressTransactionRunner(
  client: MongoClient
): OperationalAddressTransactionRunner {
  return (context, run) => runServiceGigTransaction(client, context, run)
}

const CREATE_INPUT_KEYS = new Set([
  "addressId",
  "purpose",
  "label",
  "contact",
  "captureSource",
  "location",
  "nationalAddress",
  "coordinates",
  "formattedAddress",
  "unitOrLine2",
  "deliveryInstructions",
  "makeDefault",
])

const UPDATE_PATCH_KEYS = new Set([
  "label",
  "contact",
  "location",
  "formattedAddress",
  "unitOrLine2",
  "deliveryInstructions",
])

const OPERATIONAL_PATCH_KEYS = new Set([
  "contact",
  "location",
  "formattedAddress",
  "unitOrLine2",
  "deliveryInstructions",
])

const AUDIT_FIELD_NAMES = Object.freeze({
  label: "label",
  contact: "contact",
  location: "location",
  formattedAddress: "formatted_address",
  unitOrLine2: "unit_or_line2",
  deliveryInstructions: "delivery_instructions",
} satisfies Readonly<Record<keyof OperationalAddressExplicitPatch, string>>)

const CONTACT_PATCH_KEYS = new Set(["name", "canonicalSaudiPhone"])
const LOCATION_PATCH_KEYS = new Set([
  "captureSource",
  "location",
  "nationalAddress",
  "coordinates",
])

function isPlainRecordWithOnlyKeys(
  value: unknown,
  allowed: ReadonlySet<string>
): value is Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return false
  }
  const keys = Reflect.ownKeys(value)
  return keys.every(
    (key) =>
      typeof key === "string" &&
      allowed.has(key) &&
      Object.getOwnPropertyDescriptor(value, key)?.enumerable === true
  )
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function validExpectedVersion(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1
}

function applicationFailure(
  code: OperationalAddressApplicationFailureCode
): OperationalAddressApplicationResult<never> {
  return Object.freeze({ ok: false, code })
}

function mapRepositoryFailure(
  code: RepositoryErrorCode
): OperationalAddressApplicationFailureCode {
  if (code === "NOT_FOUND") return "RESOURCE_NOT_FOUND"
  if (code === "VERSION_CONFLICT") return "VERSION_CONFLICT"
  if (code === "STATE_CONFLICT" || code === "IDEMPOTENCY_CONFLICT") {
    return "RESOURCE_STATE_INVALID"
  }
  if (code === "UNCERTAIN_WRITE") return "WRITE_OUTCOME_UNCERTAIN"
  if (code === "VALIDATION_FAILED") return "DATA_INTEGRITY_FAILURE"
  return "DEPENDENCY_UNAVAILABLE"
}

function mapTransactionOutcome<T>(
  outcome: ServiceGigTransactionOutcome<T>
): OperationalAddressApplicationResult<T> {
  if (outcome.ok) return Object.freeze({ ok: true, value: outcome.value })
  if (outcome.code === "UNKNOWN_COMMIT_RESULT" || outcome.mayHaveCommitted) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  if (outcome.failure) {
    return applicationFailure(mapRepositoryFailure(outcome.failure.code))
  }
  return applicationFailure("DEPENDENCY_UNAVAILABLE")
}

function repositoryContext(
  context: OperationalAddressCommandContext
): RepositoryContext {
  return Object.freeze({
    requestId: context.requestId,
    correlationId: context.correlationId,
    actorUserId: context.ownerUserId,
    securityVersion: context.securityVersion,
    ...(context.sessionRef === undefined
      ? {}
      : { sessionRef: context.sessionRef }),
  })
}

function safeNow(
  dependencies: OperationalAddressApplicationDependencies
): Date | null {
  try {
    const value = dependencies.now()
    return validDate(value) ? new Date(value.getTime()) : null
  } catch {
    return null
  }
}

function safeAuditEventIds(
  dependencies: OperationalAddressApplicationDependencies,
  count: number
): readonly string[] | null {
  try {
    return Object.freeze(
      Array.from({ length: count }, () => dependencies.createAuditEventId())
    )
  } catch {
    return null
  }
}

function safeLocationRevision(
  dependencies: OperationalAddressApplicationDependencies
): string | null {
  try {
    const value = dependencies.createLocationRevision()
    return typeof value === "string" && value.length >= 1 && value.length <= 120
      ? value
      : null
  } catch {
    return null
  }
}

function auditRetention(occurredAt: Date) {
  return Object.freeze({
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
      occurredAt,
      ADDRESS_RETENTION_POLICY_V1.addressRevealAudit.retentionMonths
    ),
  })
}

function auditEvent(
  context: OperationalAddressCommandContext,
  input: Omit<
    OperationalAddressAuditEventRecord,
    | "targetType"
    | "publicationId"
    | "publicationRevision"
    | "actorType"
    | "actorId"
    | "ownerUserId"
    | "providerProfileId"
    | "requestId"
    | "correlationId"
    | "idempotencyKeyFingerprintRef"
    | "policyVersions"
    | "createdAt"
    | "retention"
  >
): OperationalAddressAuditEventRecord {
  return Object.freeze({
    ...input,
    targetType: "operational_address",
    publicationId: null,
    publicationRevision: null,
    actorType: "user",
    actorId: context.ownerUserId,
    ownerUserId: context.ownerUserId,
    providerProfileId: null,
    requestId: context.requestId,
    correlationId: context.correlationId,
    idempotencyKeyFingerprintRef: null,
    policyVersions: Object.freeze({
      retention: ADDRESS_RETENTION_POLICY_VERSION,
    }),
    createdAt: new Date(input.occurredAt.getTime()),
    retention: auditRetention(input.occurredAt),
  })
}

async function appendAudit(
  dependencies: OperationalAddressApplicationDependencies,
  context: TransactionalRepositoryContext,
  event: OperationalAddressAuditEventRecord
): Promise<RepositoryResult<{ eventId: string }>> {
  return dependencies.auditRepository.append(context, event)
}

function ownerProjection(
  document: OperationalAddressDocumentV2,
  now: Date,
  ownerUserId: InternalUserId
): RepositoryResult<OwnerPrivateOperationalAddressV2> {
  try {
    return repositorySuccess(
      toOwnerPrivateOperationalAddressV2(document, now, ownerUserId)
    )
  } catch (error) {
    if (error instanceof OperationalAddressDocumentError) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Operational address data integrity failure"
      )
    }
    return repositoryFailure(
      "UNAVAILABLE",
      "Operational address projection unavailable"
    )
  }
}

function collectionEvidenceFromDocument(
  document: OperationalAddressDocumentV2
) {
  return Object.freeze({
    purpose: document.purpose,
    recordedAt: new Date(document.collectionNoticeRecordedAt.getTime()),
    requestId: document.collectionNoticeRequestId ?? undefined,
    sourceTransport: document.collectionNoticeSourceTransport,
  })
}

function addressValueFromProjection(
  document: OperationalAddressDocumentV2,
  projection: OwnerPrivateOperationalAddressV2,
  input: Readonly<{
    updatedAt: Date
    addressVersion: number
    locationRevision: string
    contact: OperationalAddressContact
    captureSource: AddressCaptureSource
    location: CanonicalLocation
    nationalAddress: NationalAddress
    coordinates: AddressCoordinates | null
    verificationState: OperationalAddressV2["verificationState"]
  }>
): OperationalAddressV2 {
  return Object.freeze({
    addressId: document._id,
    ownerUserId: document.ownerUserId,
    purpose: document.purpose,
    schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
    addressVersion: input.addressVersion,
    locationRevision: input.locationRevision,
    readinessPolicyVersion: ADDRESS_READINESS_POLICY_VERSION,
    contact: input.contact,
    captureSource: input.captureSource,
    location: input.location,
    nationalAddress: input.nationalAddress,
    coordinates: input.coordinates,
    state: "active",
    isDefault: document.isDefault,
    verificationState: input.verificationState,
    createdAt: projection.createdAt,
    updatedAt: input.updatedAt.toISOString(),
  })
}

function createDocumentFromMaterial(
  context: OperationalAddressCommandContext,
  material: PreparedOperationalAddressMaterial,
  input: Readonly<{
    now: Date
    locationRevision: string
    isDefault: boolean
  }>
): OperationalAddressDocumentV2 {
  const contact: OperationalAddressContact = Object.freeze({
    name: material.contact.name,
    canonicalSaudiPhone: material.contact.canonicalSaudiPhone,
    maskedPhone: maskOperationalAddressPhone(
      material.contact.canonicalSaudiPhone
    ),
  })
  const address: OperationalAddressV2 = Object.freeze({
    addressId: material.addressId,
    ownerUserId: context.ownerUserId,
    purpose: material.purpose,
    schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
    addressVersion: 1,
    locationRevision: input.locationRevision,
    readinessPolicyVersion: ADDRESS_READINESS_POLICY_VERSION,
    contact,
    captureSource: material.captureSource,
    location: material.location,
    nationalAddress: material.nationalAddress,
    coordinates: material.coordinates,
    state: "active",
    isDefault: input.isDefault,
    verificationState: initialVerificationStateForStructurallyValidCapture(
      material.captureSource
    ),
    createdAt: input.now.toISOString(),
    updatedAt: input.now.toISOString(),
  })
  return createOperationalAddressDocumentV2({
    address,
    version: 1,
    pii: {
      label: material.label,
      formattedAddress: material.formattedAddress,
      unitOrLine2: material.unitOrLine2,
      deliveryInstructions: material.deliveryInstructions,
    },
    lastOwnerEditedAt: input.now,
    lastPurposeUseAt: null,
    stateChangedAt: null,
    stateChangeReasonCode: null,
    collectionEvidence: {
      purpose: material.purpose,
      recordedAt: input.now,
      requestId: context.requestId,
      sourceTransport: context.sourceTransport,
    },
  })
}

function invalidCreateMaterial(
  value: PreparedOperationalAddressMaterial
): boolean {
  return !isPlainRecordWithOnlyKeys(value, CREATE_INPUT_KEYS)
}

function patchFacts(patch: OperationalAddressExplicitPatch): Readonly<{
  keys: readonly string[]
  operational: boolean
  locationChanged: boolean
}> | null {
  if (!isPlainRecordWithOnlyKeys(patch, UPDATE_PATCH_KEYS)) return null
  const keys = Object.keys(patch)
  if (
    keys.length === 0 ||
    keys.some(
      (key) => patch[key as keyof OperationalAddressExplicitPatch] === undefined
    ) ||
    (patch.contact !== undefined &&
      (!isPlainRecordWithOnlyKeys(patch.contact, CONTACT_PATCH_KEYS) ||
        Object.keys(patch.contact).length !== CONTACT_PATCH_KEYS.size)) ||
    (patch.location !== undefined &&
      (!isPlainRecordWithOnlyKeys(patch.location, LOCATION_PATCH_KEYS) ||
        Object.keys(patch.location).length !== LOCATION_PATCH_KEYS.size))
  ) {
    return null
  }
  return Object.freeze({
    keys: Object.freeze(
      keys.map(
        (key) => AUDIT_FIELD_NAMES[key as keyof OperationalAddressExplicitPatch]
      )
    ),
    operational: keys.some((key) => OPERATIONAL_PATCH_KEYS.has(key)),
    locationChanged: keys.includes("location"),
  })
}

async function safeTransaction<T>(
  dependencies: OperationalAddressApplicationDependencies,
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
): Promise<OperationalAddressApplicationResult<T>> {
  try {
    return mapTransactionOutcome(
      await dependencies.runTransaction(context, run)
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
}

type ActiveDefaultGroup = Readonly<{
  group: readonly OperationalAddressDocumentV2[]
  currentDefault: OperationalAddressDocumentV2 | null
}>

async function loadAndValidateActiveDefaultGroup(
  dependencies: OperationalAddressApplicationDependencies,
  context: TransactionalRepositoryContext,
  ownerUserId: InternalUserId,
  purpose: OperationalAddressPurpose,
  emptyGroupSemantics: "CREATE_BEFORE_FIRST_INSERT" | "REQUIRE_DEFAULT"
): Promise<RepositoryResult<ActiveDefaultGroup>> {
  const active = await dependencies.repository.listActiveByOwnerAndPurpose(
    context,
    ownerUserId,
    purpose
  )
  if (!active.ok) return active
  const defaults = active.value.filter((document) => document.isDefault)
  if (active.value.length === 0) {
    return emptyGroupSemantics === "CREATE_BEFORE_FIRST_INSERT"
      ? repositorySuccess(
          Object.freeze({ group: active.value, currentDefault: null })
        )
      : repositoryFailure("STATE_CONFLICT", "Default invariant invalid")
  }
  if (defaults.length !== 1) {
    return repositoryFailure("STATE_CONFLICT", "Default invariant invalid")
  }
  return repositorySuccess(
    Object.freeze({ group: active.value, currentDefault: defaults[0]! })
  )
}

export async function listOperationalAddresses(
  context: OperationalAddressCommandContext,
  purpose: OperationalAddressPurpose,
  dependencies: OperationalAddressApplicationDependencies
): Promise<
  OperationalAddressApplicationResult<
    readonly OwnerPrivateOperationalAddressV2[]
  >
> {
  const now = safeNow(dependencies)
  if (!now) return applicationFailure("DEPENDENCY_UNAVAILABLE")
  let result
  try {
    result = await dependencies.repository.listActiveByOwnerAndPurpose(
      repositoryContext(context),
      context.ownerUserId,
      purpose
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  if (!result.ok) return applicationFailure(mapRepositoryFailure(result.code))
  const projections: OwnerPrivateOperationalAddressV2[] = []
  for (const document of result.value) {
    const projection = ownerProjection(document, now, context.ownerUserId)
    if (!projection.ok) {
      return applicationFailure(mapRepositoryFailure(projection.code))
    }
    projections.push(projection.value)
  }
  return Object.freeze({ ok: true, value: Object.freeze(projections) })
}

export async function getOperationalAddress(
  context: OperationalAddressCommandContext,
  addressId: string,
  dependencies: OperationalAddressApplicationDependencies
): Promise<
  OperationalAddressApplicationResult<OwnerPrivateOperationalAddressV2>
> {
  const now = safeNow(dependencies)
  if (!now) return applicationFailure("DEPENDENCY_UNAVAILABLE")
  let result
  try {
    result = await dependencies.repository.findOwnedActiveById(
      repositoryContext(context),
      context.ownerUserId,
      addressId
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }
  if (!result.ok) return applicationFailure(mapRepositoryFailure(result.code))
  if (result.value === null) return applicationFailure("RESOURCE_NOT_FOUND")
  const projection = ownerProjection(result.value, now, context.ownerUserId)
  return projection.ok
    ? Object.freeze({ ok: true, value: projection.value })
    : applicationFailure(mapRepositoryFailure(projection.code))
}

export async function createOperationalAddress(
  context: OperationalAddressCommandContext,
  material: PreparedOperationalAddressMaterial,
  dependencies: OperationalAddressApplicationDependencies
): Promise<
  OperationalAddressApplicationResult<OperationalAddressMutationValue>
> {
  if (invalidCreateMaterial(material)) {
    return applicationFailure("DATA_INTEGRITY_FAILURE")
  }
  const now = safeNow(dependencies)
  const locationRevision = safeLocationRevision(dependencies)
  const eventIds = safeAuditEventIds(dependencies, 2)
  if (!now || !locationRevision || !eventIds) {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  return safeTransaction<OperationalAddressMutationValue>(
    dependencies,
    repositoryContext(context),
    async (tx) => {
      const activeDefaultGroup = await loadAndValidateActiveDefaultGroup(
        dependencies,
        tx,
        context.ownerUserId,
        material.purpose,
        "CREATE_BEFORE_FIRST_INSERT"
      )
      if (!activeDefaultGroup.ok) return activeDefaultGroup
      const makeDefault =
        activeDefaultGroup.value.group.length === 0 ||
        material.makeDefault === true
      const previousDefault: OperationalAddressDocumentV2 | null =
        activeDefaultGroup.value.currentDefault
      if (makeDefault && previousDefault) {
        const cleared = await dependencies.repository.clearActiveDefaultCas(
          tx,
          {
            ownerUserId: context.ownerUserId,
            purpose: material.purpose,
            addressId: previousDefault._id,
            expectedVersion: previousDefault.version,
            updatedAt: now,
          }
        )
        if (!cleared.ok) return cleared
        const defaultAudit = await appendAudit(
          dependencies,
          tx,
          auditEvent(context, {
            eventId: eventIds[0]!,
            targetId: cleared.value._id,
            actionCode: "operational_address.default_changed",
            fromStateCode: "ACTIVE",
            toStateCode: "ACTIVE",
            reasonCode: null,
            metadata: Object.freeze({
              priorResourceVersion: previousDefault.version,
              nextResourceVersion: cleared.value.version,
              addressVersion: cleared.value.addressVersion,
              purpose: cleared.value.purpose,
              result: "success",
            }),
            occurredAt: now,
          })
        )
        if (!defaultAudit.ok) return defaultAudit
      }

      let document: OperationalAddressDocumentV2
      try {
        document = createDocumentFromMaterial(context, material, {
          now,
          locationRevision,
          isDefault: makeDefault,
        })
      } catch {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Prepared address is invalid"
        )
      }
      const inserted = await dependencies.repository.insertExact(tx, document)
      if (!inserted.ok) return inserted
      const createdAudit = await appendAudit(
        dependencies,
        tx,
        auditEvent(context, {
          eventId: eventIds[1]!,
          targetId: inserted.value._id,
          actionCode: "operational_address.created",
          fromStateCode: null,
          toStateCode: "ACTIVE",
          reasonCode: null,
          metadata: Object.freeze({
            resourceVersion: inserted.value.version,
            addressVersion: inserted.value.addressVersion,
            purpose: inserted.value.purpose,
            result: "success",
          }),
          occurredAt: now,
        })
      )
      if (!createdAudit.ok) return createdAudit
      const projection = ownerProjection(
        inserted.value,
        now,
        context.ownerUserId
      )
      if (!projection.ok) return projection
      return repositorySuccess(
        Object.freeze({
          address: projection.value,
          readinessEffect: "OTO_RESOLUTION_REQUIRED" as const,
          idempotent: false,
        })
      )
    }
  )
}

export async function updateOperationalAddress(
  context: OperationalAddressCommandContext,
  input: Readonly<{
    addressId: string
    expectedVersion: number
    patch: OperationalAddressExplicitPatch
  }>,
  dependencies: OperationalAddressApplicationDependencies
): Promise<
  OperationalAddressApplicationResult<OperationalAddressMutationValue>
> {
  const facts = patchFacts(input.patch)
  if (!facts || !validExpectedVersion(input.expectedVersion)) {
    return applicationFailure("DATA_INTEGRITY_FAILURE")
  }
  const now = safeNow(dependencies)
  const eventIds = safeAuditEventIds(dependencies, 1)
  const locationRevision = facts.locationChanged
    ? safeLocationRevision(dependencies)
    : "preserve"
  if (!now || !eventIds || !locationRevision) {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  return safeTransaction<OperationalAddressMutationValue>(
    dependencies,
    repositoryContext(context),
    async (tx) => {
      const found = await dependencies.repository.findOwnedActiveById(
        tx,
        context.ownerUserId,
        input.addressId
      )
      if (!found.ok) return found
      if (found.value === null) {
        return repositoryFailure("NOT_FOUND", "Operational address not found")
      }
      const current = found.value
      if (current.version !== input.expectedVersion) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Operational address version conflict"
        )
      }
      const activeDefaultGroup = await loadAndValidateActiveDefaultGroup(
        dependencies,
        tx,
        context.ownerUserId,
        current.purpose,
        "REQUIRE_DEFAULT"
      )
      if (!activeDefaultGroup.ok) return activeDefaultGroup
      const groupAddress = activeDefaultGroup.value.group.find(
        (document) => document._id === current._id
      )
      if (
        !groupAddress ||
        groupAddress.version !== current.version ||
        groupAddress.isDefault !== current.isDefault
      ) {
        return repositoryFailure("STATE_CONFLICT", "Default group mismatch")
      }
      const projected = ownerProjection(current, now, context.ownerUserId)
      if (!projected.ok) return projected
      const projection = projected.value

      const contactInput = input.patch.contact
      let contact: OperationalAddressContact
      try {
        const canonicalSaudiPhone =
          contactInput?.canonicalSaudiPhone ??
          projection.contact.canonicalSaudiPhone
        contact = Object.freeze({
          name: contactInput?.name ?? projection.contact.name,
          canonicalSaudiPhone,
          maskedPhone: maskOperationalAddressPhone(canonicalSaudiPhone),
        })
      } catch {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Address contact is invalid"
        )
      }
      const locationPatch = input.patch.location
      const nextAddressVersion =
        current.addressVersion + (facts.operational ? 1 : 0)
      const nextLocationRevision = facts.locationChanged
        ? locationRevision
        : current.locationRevision
      const address = addressValueFromProjection(current, projection, {
        updatedAt: now,
        addressVersion: nextAddressVersion,
        locationRevision: nextLocationRevision,
        contact,
        captureSource: locationPatch?.captureSource ?? current.captureSource,
        location: locationPatch?.location ?? projection.location,
        nationalAddress:
          locationPatch?.nationalAddress ?? projection.nationalAddress,
        coordinates:
          locationPatch === undefined
            ? projection.coordinates
            : locationPatch.coordinates,
        verificationState:
          locationPatch === undefined
            ? current.verificationState
            : initialVerificationStateForStructurallyValidCapture(
                locationPatch.captureSource
              ),
      })
      const pii: OperationalAddressPiiInput = Object.freeze({
        label: input.patch.label ?? projection.label,
        formattedAddress:
          input.patch.formattedAddress === undefined
            ? projection.formattedAddress
            : input.patch.formattedAddress,
        unitOrLine2:
          input.patch.unitOrLine2 === undefined
            ? projection.unitOrLine2
            : input.patch.unitOrLine2,
        deliveryInstructions:
          input.patch.deliveryInstructions === undefined
            ? projection.deliveryInstructions
            : input.patch.deliveryInstructions,
      })

      let replacement: OperationalAddressDocumentV2
      try {
        replacement = createOperationalAddressDocumentV2({
          address,
          version: current.version + 1,
          pii,
          lastOwnerEditedAt: now,
          lastPurposeUseAt: current.lastPurposeUseAt,
          stateChangedAt: null,
          stateChangeReasonCode: null,
          collectionEvidence: collectionEvidenceFromDocument(current),
        })
      } catch {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Address replacement is invalid"
        )
      }
      const replaced = await dependencies.repository.replaceOwnedActiveCas(
        tx,
        replacement,
        current.version
      )
      if (!replaced.ok) return replaced
      const updatedAudit = await appendAudit(
        dependencies,
        tx,
        auditEvent(context, {
          eventId: eventIds[0]!,
          targetId: replaced.value._id,
          actionCode: "operational_address.updated",
          fromStateCode: "ACTIVE",
          toStateCode: "ACTIVE",
          reasonCode: null,
          metadata: Object.freeze({
            priorResourceVersion: current.version,
            nextResourceVersion: replaced.value.version,
            priorAddressVersion: current.addressVersion,
            nextAddressVersion: replaced.value.addressVersion,
            changedFieldNames: facts.keys,
            readinessEffect: facts.operational
              ? "oto_resolution_required"
              : "none",
            result: "success",
          }),
          occurredAt: now,
        })
      )
      if (!updatedAudit.ok) return updatedAudit
      const nextProjection = ownerProjection(
        replaced.value,
        now,
        context.ownerUserId
      )
      if (!nextProjection.ok) return nextProjection
      return repositorySuccess(
        Object.freeze({
          address: nextProjection.value,
          readinessEffect: facts.operational
            ? ("OTO_RESOLUTION_REQUIRED" as const)
            : ("NONE" as const),
          idempotent: false,
        })
      )
    }
  )
}

export async function setDefaultOperationalAddress(
  context: OperationalAddressCommandContext,
  input: Readonly<{
    addressId: string
    expectedVersion: number
  }>,
  dependencies: OperationalAddressApplicationDependencies
): Promise<
  OperationalAddressApplicationResult<OperationalAddressMutationValue>
> {
  if (!validExpectedVersion(input.expectedVersion)) {
    return applicationFailure("DATA_INTEGRITY_FAILURE")
  }
  const now = safeNow(dependencies)
  const eventIds = safeAuditEventIds(dependencies, 2)
  if (!now || !eventIds) return applicationFailure("DEPENDENCY_UNAVAILABLE")

  return safeTransaction<OperationalAddressMutationValue>(
    dependencies,
    repositoryContext(context),
    async (tx) => {
      const found = await dependencies.repository.findOwnedActiveById(
        tx,
        context.ownerUserId,
        input.addressId
      )
      if (!found.ok) return found
      if (found.value === null) {
        return repositoryFailure("NOT_FOUND", "Operational address not found")
      }
      const target = found.value
      if (target.version !== input.expectedVersion) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Operational address version conflict"
        )
      }
      const activeDefaultGroup = await loadAndValidateActiveDefaultGroup(
        dependencies,
        tx,
        context.ownerUserId,
        target.purpose,
        "REQUIRE_DEFAULT"
      )
      if (!activeDefaultGroup.ok) return activeDefaultGroup
      const groupTarget = activeDefaultGroup.value.group.find(
        (document) => document._id === target._id
      )
      if (
        !groupTarget ||
        groupTarget.version !== target.version ||
        groupTarget.isDefault !== target.isDefault
      ) {
        return repositoryFailure("STATE_CONFLICT", "Default group mismatch")
      }
      const currentDefault = activeDefaultGroup.value.currentDefault!
      if (groupTarget._id === currentDefault._id) {
        const projection = ownerProjection(
          groupTarget,
          now,
          context.ownerUserId
        )
        if (!projection.ok) return projection
        return repositorySuccess(
          Object.freeze({
            address: projection.value,
            readinessEffect: "NONE" as const,
            idempotent: true,
          })
        )
      }
      const cleared = await dependencies.repository.clearActiveDefaultCas(tx, {
        ownerUserId: context.ownerUserId,
        purpose: groupTarget.purpose,
        addressId: currentDefault._id,
        expectedVersion: currentDefault.version,
        updatedAt: now,
      })
      if (!cleared.ok) return cleared
      const selected = await dependencies.repository.setActiveDefaultCas(tx, {
        ownerUserId: context.ownerUserId,
        purpose: groupTarget.purpose,
        addressId: groupTarget._id,
        expectedVersion: groupTarget.version,
        updatedAt: now,
      })
      if (!selected.ok) return selected
      for (const [index, pair] of [
        [currentDefault, cleared.value],
        [groupTarget, selected.value],
      ].entries()) {
        const [before, after] = pair
        const appended = await appendAudit(
          dependencies,
          tx,
          auditEvent(context, {
            eventId: eventIds[index]!,
            targetId: after._id,
            actionCode: "operational_address.default_changed",
            fromStateCode: "ACTIVE",
            toStateCode: "ACTIVE",
            reasonCode: null,
            metadata: Object.freeze({
              priorResourceVersion: before.version,
              nextResourceVersion: after.version,
              addressVersion: after.addressVersion,
              purpose: after.purpose,
              result: "success",
            }),
            occurredAt: now,
          })
        )
        if (!appended.ok) return appended
      }
      const projection = ownerProjection(
        selected.value,
        now,
        context.ownerUserId
      )
      if (!projection.ok) return projection
      return repositorySuccess(
        Object.freeze({
          address: projection.value,
          readinessEffect: "NONE" as const,
          idempotent: false,
        })
      )
    }
  )
}

export async function deleteOperationalAddress(
  context: OperationalAddressCommandContext,
  input: Readonly<{ addressId: string; expectedVersion: number }>,
  dependencies: OperationalAddressApplicationDependencies
): Promise<
  OperationalAddressApplicationResult<OperationalAddressMutationValue>
> {
  if (!validExpectedVersion(input.expectedVersion)) {
    return applicationFailure("DATA_INTEGRITY_FAILURE")
  }
  const now = safeNow(dependencies)
  const eventIds = safeAuditEventIds(dependencies, 2)
  if (!now || !eventIds) return applicationFailure("DEPENDENCY_UNAVAILABLE")
  const precisePiiPurgeAfter = new Date(
    now.getTime() +
      ADDRESS_RETENTION_POLICY_V1.deletedOrSupersededAddress
        .precisePiiPurgeWithinDays *
        24 *
        60 *
        60 *
        1000
  )
  const tombstonePurgeAfter = addCalendarMonthsUtc(
    now,
    ADDRESS_RETENTION_POLICY_V1.deletedOrSupersededAddress
      .tombstoneCalendarMonths
  )

  return safeTransaction<OperationalAddressMutationValue>(
    dependencies,
    repositoryContext(context),
    async (tx) => {
      const found = await dependencies.repository.findOwnedActiveById(
        tx,
        context.ownerUserId,
        input.addressId
      )
      if (!found.ok) return found
      if (found.value === null) {
        return repositoryFailure("NOT_FOUND", "Operational address not found")
      }
      const target = found.value
      if (target.version !== input.expectedVersion) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Operational address version conflict"
        )
      }
      const activeDefaultGroup = await loadAndValidateActiveDefaultGroup(
        dependencies,
        tx,
        context.ownerUserId,
        target.purpose,
        "REQUIRE_DEFAULT"
      )
      if (!activeDefaultGroup.ok) return activeDefaultGroup
      const groupTarget = activeDefaultGroup.value.group.find(
        (document) => document._id === target._id
      )
      if (
        !groupTarget ||
        groupTarget.version !== target.version ||
        groupTarget.isDefault !== target.isDefault
      ) {
        return repositoryFailure("STATE_CONFLICT", "Default group mismatch")
      }
      let promotion: OperationalAddressDocumentV2 | null = null
      if (groupTarget._id === activeDefaultGroup.value.currentDefault!._id) {
        const candidate =
          await dependencies.repository.findDefaultPromotionCandidate(
            tx,
            context.ownerUserId,
            target.purpose,
            target._id
          )
        if (!candidate.ok) return candidate
        promotion = candidate.value
      }
      const deleted =
        await dependencies.repository.transitionOwnedActiveToDeletedCas(tx, {
          ownerUserId: context.ownerUserId,
          addressId: target._id,
          expectedVersion: target.version,
          updatedAt: now,
          stateChangedAt: now,
          precisePiiPurgeAfter,
          tombstonePurgeAfter,
        })
      if (!deleted.ok) return deleted
      const deletedAudit = await appendAudit(
        dependencies,
        tx,
        auditEvent(context, {
          eventId: eventIds[0]!,
          targetId: deleted.value._id,
          actionCode: "operational_address.deleted",
          fromStateCode: "ACTIVE",
          toStateCode: "DELETED",
          reasonCode: "OWNER_DELETION",
          metadata: Object.freeze({
            priorResourceVersion: target.version,
            nextResourceVersion: deleted.value.version,
            addressVersion: deleted.value.addressVersion,
            purpose: deleted.value.purpose,
            result: "success",
          }),
          occurredAt: now,
        })
      )
      if (!deletedAudit.ok) return deletedAudit
      if (promotion) {
        const promoted = await dependencies.repository.setActiveDefaultCas(tx, {
          ownerUserId: context.ownerUserId,
          purpose: promotion.purpose,
          addressId: promotion._id,
          expectedVersion: promotion.version,
          updatedAt: now,
        })
        if (!promoted.ok) return promoted
        const promotionAudit = await appendAudit(
          dependencies,
          tx,
          auditEvent(context, {
            eventId: eventIds[1]!,
            targetId: promoted.value._id,
            actionCode: "operational_address.default_changed",
            fromStateCode: "ACTIVE",
            toStateCode: "ACTIVE",
            reasonCode: null,
            metadata: Object.freeze({
              priorResourceVersion: promotion.version,
              nextResourceVersion: promoted.value.version,
              addressVersion: promoted.value.addressVersion,
              purpose: promoted.value.purpose,
              result: "success",
            }),
            occurredAt: now,
          })
        )
        if (!promotionAudit.ok) return promotionAudit
      }
      const projection = ownerProjection(
        deleted.value,
        now,
        context.ownerUserId
      )
      if (!projection.ok) return projection
      return repositorySuccess(
        Object.freeze({
          address: projection.value,
          readinessEffect: "NONE" as const,
          idempotent: false,
        })
      )
    }
  )
}
