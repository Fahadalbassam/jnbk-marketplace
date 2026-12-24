import "server-only"

import { createHash } from "node:crypto"

import { z } from "zod"

import {
  computeOtoResolutionResponseDigest,
  OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS,
  otoAddressResolutionBindingSchema,
  type OtoAddressResolutionBindingV1,
} from "@/lib/account/addresses/provider-binding"
import { otoShortAddressProjectionSchema } from "@/lib/account/addresses/oto-short-address-contract"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  FieldProtectionError,
  decryptFieldValueWithContext,
  encryptFieldValueWithContext,
  type FieldEncryptionContext,
  type FieldEncryptionEnvelopeV1,
} from "@/lib/security/field-encryption"

export const OTO_ADDRESS_BINDING_DOCUMENT_KIND =
  "JNBK_OTO_ADDRESS_RESOLUTION_BINDING" as const
export const OTO_ADDRESS_BINDING_SCHEMA_VERSION = 2 as const
export const OTO_ADDRESS_BINDING_RESOURCE_VERSION = 1 as const
export const OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS =
  30 * 24 * 60 * 60 * 1000
export const OTO_ADDRESS_BINDING_ENCRYPTED_PAYLOAD_PURPOSE =
  "oto-short-address-resolution-pii" as const

export const OTO_ADDRESS_BINDING_DOCUMENT_FAILURE_CODES = Object.freeze([
  "PII_ENVELOPE_INVALID",
  "DECRYPTION_FAILED",
  "DIGEST_MISMATCH",
  "RETENTION_INVALID",
] as const)

export type OtoAddressBindingDocumentFailureCode =
  (typeof OTO_ADDRESS_BINDING_DOCUMENT_FAILURE_CODES)[number]

export class OtoAddressBindingDocumentError extends Error {
  constructor(readonly code: OtoAddressBindingDocumentFailureCode) {
    super(code)
    this.name = "OtoAddressBindingDocumentError"
  }
}

const fieldEncryptionEnvelopeSchema = z
  .object({
    format: z.literal("jnbk-field-v1"),
    keyVersion: z.literal(1),
    iv: z.string().min(1),
    ciphertext: z.string().min(1),
    tag: z.string().min(1),
  })
  .strict()

const protectedResolutionPiiSchema = z
  .object({
    normalizedShortAddressCode:
      otoAddressResolutionBindingSchema.shape.normalizedShortAddressCode,
    resolvedProjection: otoShortAddressProjectionSchema,
  })
  .strict()

function validDate(value: Date): boolean {
  return Number.isFinite(value.getTime())
}

function addMilliseconds(value: Date, milliseconds: number): Date {
  const result = new Date(value.getTime() + milliseconds)
  if (!validDate(result)) {
    throw new OtoAddressBindingDocumentError("RETENTION_INVALID")
  }
  return result
}

export function deriveOtoAddressBindingDocumentId(input: {
  ownerUserId: InternalUserId
  addressId: string
  addressVersion: number
  locationRevision: string
  responseDigest: string
  resolvedAt: string
}): string {
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        "OTO",
        "SHORT_ADDRESS_RESOLUTION",
        input.ownerUserId,
        input.addressId,
        input.addressVersion,
        input.locationRevision,
        input.responseDigest,
        input.resolvedAt,
      ])
    )
    .digest("hex")
  return `oto_binding_${digest}`
}

export const otoAddressBindingDocumentSchema = z
  .object({
    _id: z.string().regex(/^oto_binding_[a-f0-9]{64}$/),
    documentKind: z.literal(OTO_ADDRESS_BINDING_DOCUMENT_KIND),
    schemaVersion: z.literal(OTO_ADDRESS_BINDING_SCHEMA_VERSION),
    version: z.literal(OTO_ADDRESS_BINDING_RESOURCE_VERSION),
    ownerUserId: z.string().uuid(),
    bindingVersion: otoAddressResolutionBindingSchema.shape.bindingVersion,
    provider: otoAddressResolutionBindingSchema.shape.provider,
    bindingKind: otoAddressResolutionBindingSchema.shape.bindingKind,
    addressId: otoAddressResolutionBindingSchema.shape.addressId,
    addressVersion: otoAddressResolutionBindingSchema.shape.addressVersion,
    locationRevision: otoAddressResolutionBindingSchema.shape.locationRevision,
    status: otoAddressResolutionBindingSchema.shape.status,
    canonicalLocation:
      otoAddressResolutionBindingSchema.shape.canonicalLocation,
    encryptedResolutionPii: fieldEncryptionEnvelopeSchema.nullable(),
    responseDigest: otoAddressResolutionBindingSchema.shape.responseDigest,
    responseDigestVersion:
      otoAddressResolutionBindingSchema.shape.responseDigestVersion,
    resolvedAt: z.date(),
    policyValidUntil: z.date(),
    providerContractVersion:
      otoAddressResolutionBindingSchema.shape.providerContractVersion,
    mappingVersion: otoAddressResolutionBindingSchema.shape.mappingVersion,
    statusChangedAt: z.date(),
    precisePiiPurgeAfter: z.date(),
    precisePiiPurgedAt: z.date().nullable(),
    createdAt: z.date(),
    updatedAt: z.date(),
  })
  .strict()
  .superRefine((document, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message })
    const resolvedAt = document.resolvedAt.getTime()
    const validUntil = document.policyValidUntil.getTime()
    const statusChangedAt = document.statusChangedAt.getTime()
    const purgeAfter = document.precisePiiPurgeAfter.getTime()
    const purgedAt = document.precisePiiPurgedAt?.getTime() ?? null
    const createdAt = document.createdAt.getTime()
    const updatedAt = document.updatedAt.getTime()
    if (
      ![
        resolvedAt,
        validUntil,
        statusChangedAt,
        purgeAfter,
        createdAt,
        updatedAt,
        ...(purgedAt === null ? [] : [purgedAt]),
      ].every(Number.isFinite) ||
      validUntil <= resolvedAt ||
      validUntil - resolvedAt !== OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS ||
      createdAt > updatedAt ||
      resolvedAt < createdAt ||
      resolvedAt > updatedAt ||
      statusChangedAt < resolvedAt ||
      statusChangedAt > updatedAt ||
      purgeAfter <= resolvedAt
    ) {
      issue("resolvedAt", "OTO binding timeline or retention is invalid.")
    }

    const unusableAt =
      document.status === "RESOLVED" ? validUntil : statusChangedAt
    if (
      Number.isFinite(unusableAt) &&
      Number.isFinite(purgeAfter) &&
      purgeAfter > unusableAt + OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS
    ) {
      issue(
        "precisePiiPurgeAfter",
        "OTO binding precise PII exceeds its retention bound."
      )
    }

    if (
      (document.encryptedResolutionPii === null) !== (purgedAt !== null) ||
      (purgedAt !== null &&
        (document.status === "RESOLVED" ||
          purgedAt < statusChangedAt ||
          purgedAt > updatedAt))
    ) {
      issue(
        "precisePiiPurgedAt",
        "OTO binding precise PII purge state is invalid."
      )
    }

    const expectedId = deriveOtoAddressBindingDocumentId({
      ownerUserId: document.ownerUserId as InternalUserId,
      addressId: document.addressId,
      addressVersion: document.addressVersion,
      locationRevision: document.locationRevision,
      responseDigest: document.responseDigest,
      resolvedAt: document.resolvedAt.toISOString(),
    })
    if (document._id !== expectedId) {
      issue("_id", "OTO binding identity digest is invalid.")
    }
  })

export type OtoAddressBindingDocumentV2 = Readonly<
  Omit<z.infer<typeof otoAddressBindingDocumentSchema>, "ownerUserId"> & {
    ownerUserId: InternalUserId
    encryptedResolutionPii: FieldEncryptionEnvelopeV1 | null
  }
>

function encryptionContext(
  document: Pick<
    OtoAddressBindingDocumentV2,
    | "documentKind"
    | "schemaVersion"
    | "ownerUserId"
    | "addressId"
    | "addressVersion"
    | "provider"
    | "bindingKind"
  >
): FieldEncryptionContext {
  return Object.freeze({
    documentKind: document.documentKind,
    schemaVersion: document.schemaVersion,
    ownerUserId: document.ownerUserId,
    addressId: document.addressId,
    addressVersion: document.addressVersion,
    purpose: `${document.provider}:${document.bindingKind}`,
    fieldPurpose: OTO_ADDRESS_BINDING_ENCRYPTED_PAYLOAD_PURPOSE,
  })
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested)
    }
  }
  return value
}

export function createOtoAddressBindingDocument(input: {
  ownerUserId: InternalUserId
  binding: OtoAddressResolutionBindingV1
}): OtoAddressBindingDocumentV2 {
  const binding = otoAddressResolutionBindingSchema.parse(input.binding)
  if (
    binding.normalizedShortAddressCode !==
    binding.resolvedProjection.normalizedShortAddressCode
  ) {
    throw new OtoAddressBindingDocumentError("PII_ENVELOPE_INVALID")
  }
  if (
    binding.responseDigest !==
    computeOtoResolutionResponseDigest(
      binding.resolvedProjection,
      binding.canonicalLocation
    )
  ) {
    throw new OtoAddressBindingDocumentError("DIGEST_MISMATCH")
  }
  const base = {
    _id: deriveOtoAddressBindingDocumentId({
      ownerUserId: input.ownerUserId,
      addressId: binding.addressId,
      addressVersion: binding.addressVersion,
      locationRevision: binding.locationRevision,
      responseDigest: binding.responseDigest,
      resolvedAt: binding.resolvedAt,
    }),
    documentKind: OTO_ADDRESS_BINDING_DOCUMENT_KIND,
    schemaVersion: OTO_ADDRESS_BINDING_SCHEMA_VERSION,
    version: OTO_ADDRESS_BINDING_RESOURCE_VERSION,
    ownerUserId: input.ownerUserId,
    bindingVersion: binding.bindingVersion,
    provider: binding.provider,
    bindingKind: binding.bindingKind,
    addressId: binding.addressId,
    addressVersion: binding.addressVersion,
    locationRevision: binding.locationRevision,
    status: binding.status,
    canonicalLocation: binding.canonicalLocation,
    responseDigest: binding.responseDigest,
    responseDigestVersion: binding.responseDigestVersion,
    resolvedAt: new Date(binding.resolvedAt),
    policyValidUntil: new Date(binding.policyValidUntil),
    providerContractVersion: binding.providerContractVersion,
    mappingVersion: binding.mappingVersion,
    statusChangedAt: new Date(binding.resolvedAt),
    precisePiiPurgeAfter: addMilliseconds(
      new Date(binding.policyValidUntil),
      OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS
    ),
    precisePiiPurgedAt: null,
    createdAt: new Date(binding.createdAt),
    updatedAt: new Date(binding.updatedAt),
  } as const
  const protectedPii = protectedResolutionPiiSchema.parse({
    normalizedShortAddressCode: binding.normalizedShortAddressCode,
    resolvedProjection: binding.resolvedProjection,
  })
  const encryptedResolutionPii = encryptFieldValueWithContext(
    JSON.stringify(protectedPii),
    encryptionContext(base)
  )
  return otoAddressBindingDocumentSchema.parse({
    ...base,
    encryptedResolutionPii,
  }) as OtoAddressBindingDocumentV2
}

export function parseOtoAddressBindingDocument(
  value: unknown
): OtoAddressBindingDocumentV2 {
  return otoAddressBindingDocumentSchema.parse(
    value
  ) as OtoAddressBindingDocumentV2
}

export function toOtoAddressResolutionBinding(
  value: unknown
): OtoAddressResolutionBindingV1 {
  const document = parseOtoAddressBindingDocument(value)
  if (!document.encryptedResolutionPii) {
    throw new OtoAddressBindingDocumentError("PII_ENVELOPE_INVALID")
  }

  let protectedPii: z.infer<typeof protectedResolutionPiiSchema>
  try {
    const plaintext = decryptFieldValueWithContext(
      document.encryptedResolutionPii,
      encryptionContext(document)
    )
    protectedPii = protectedResolutionPiiSchema.parse(JSON.parse(plaintext))
  } catch (error) {
    if (
      error instanceof FieldProtectionError &&
      error.code === "ENCRYPTION_CONFIGURATION_INVALID"
    ) {
      throw error
    }
    throw new OtoAddressBindingDocumentError(
      error instanceof FieldProtectionError &&
        error.code === "DECRYPTION_FAILED"
        ? "DECRYPTION_FAILED"
        : "PII_ENVELOPE_INVALID"
    )
  }

  const binding = otoAddressResolutionBindingSchema.parse({
    bindingVersion: document.bindingVersion,
    provider: document.provider,
    bindingKind: document.bindingKind,
    addressId: document.addressId,
    addressVersion: document.addressVersion,
    locationRevision: document.locationRevision,
    normalizedShortAddressCode: protectedPii.normalizedShortAddressCode,
    status: document.status,
    resolvedProjection: protectedPii.resolvedProjection,
    canonicalLocation: document.canonicalLocation,
    responseDigest: document.responseDigest,
    responseDigestVersion: document.responseDigestVersion,
    resolvedAt: document.resolvedAt.toISOString(),
    policyValidUntil: document.policyValidUntil.toISOString(),
    providerContractVersion: document.providerContractVersion,
    mappingVersion: document.mappingVersion,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  })
  if (
    binding.normalizedShortAddressCode !==
    binding.resolvedProjection.normalizedShortAddressCode
  ) {
    throw new OtoAddressBindingDocumentError("PII_ENVELOPE_INVALID")
  }
  const expectedDigest = computeOtoResolutionResponseDigest(
    binding.resolvedProjection,
    binding.canonicalLocation
  )
  if (binding.responseDigest !== expectedDigest) {
    throw new OtoAddressBindingDocumentError("DIGEST_MISMATCH")
  }
  return deepFreeze(binding) as OtoAddressResolutionBindingV1
}
