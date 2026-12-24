import { isDeepStrictEqual } from "node:util"

import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  normalizePublicationMediaDecisionV2,
  normalizePublicBindingMediaFreezeCoreV4,
} from "@/lib/domain/services/gigs/snapshot-authorities"
import {
  readDataArray,
  readRecord,
  readSafeInteger,
  readString,
} from "@/lib/domain/services/gigs/snapshot-validation"
import { parseServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import type {
  ServiceGigImmutableSnapshotV2,
  ServiceGigPublicationMediaDecisionV2,
} from "@/lib/domain/services/gigs/types"
import { digestUploadPublicBindingMediaFreezeCoreV4 } from "@/lib/uploads/canonical"
import {
  UPLOAD_REFERENCE_SCHEMA_VERSION_V4,
  UPLOAD_SCHEMA_VERSION_V7,
  type UploadCommandEvidence,
  type UploadPublicBindingMediaFreezeCoreV4,
} from "@/lib/uploads/contracts"

export const SERVICE_PUBLICATION_READINESS_EVALUATOR_VERSION =
  "service-publication-readiness-v1" as const

/** P4.1 is foundations only. No input or configuration can turn this on. */
export const SERVICE_PUBLICATION_READINESS_RUNTIME_STATE = "HARD_OFF" as const
export const SERVICE_PUBLICATION_READY = false as const

export const SERVICE_PUBLICATION_READINESS_BLOCKING_CODES = Object.freeze([
  "PUBLICATION_RUNTIME_HARD_OFF",
  "PUBLICATION_READINESS_INPUT_INVALID",
  "ACTIVE_PUBLICATION_POINTER_MISSING",
  "ACTIVE_PUBLICATION_DOCUMENT_INVALID",
  "ACTIVE_PUBLICATION_IDENTITY_MISMATCH",
  "ACTIVE_PUBLICATION_DISPOSITION_INVALID",
  "ACTIVE_PUBLICATION_RETENTION_INVALID",
  "PUBLIC_BINDING_SET_INVALID",
  "CURRENT_MEDIA_AUTHORITY_INVALID",
] as const)

export type ServicePublicationReadinessBlockingCode =
  (typeof SERVICE_PUBLICATION_READINESS_BLOCKING_CODES)[number]

export type ServicePublicationReadinessPublicationV2 = Readonly<{
  schemaVersion: 2
  publicationId: string
  serviceId: string
  ownerUserId: string
  providerProfileId: string
  revision: number
  sourceDraftVersion: number
  snapshot: ServiceGigImmutableSnapshotV2
  dispositionState: "ACTIVE"
  deletionState: "active"
  deletedAt: null
  retentionClass: "service-publication"
  retentionPolicyVersion: string
}>

/**
 * Repository-owned exact projection of one current v4 binding. It deliberately
 * accepts no stored readiness Boolean and contains no URL or storage locator.
 */
export type ServicePublicationBindingReadinessV4 = Readonly<{
  schemaVersion: 4
  state: "ACTIVE"
  referenceVersion: number
  core: UploadPublicBindingMediaFreezeCoreV4
  mediaFreezeCoreDigest: string
  attachCommand: UploadCommandEvidence
}>

/**
 * Repository/governance-owned current facts for one frozen media position.
 * These are compared to the immutable freeze; they are not a client verdict.
 */
export type ServicePublicationCurrentMediaReadinessV2 = Readonly<{
  rootSchemaVersion: 7
  rootState: "FINALIZED"
  governanceSealStatus: "CURRENT"
  deletionState: "active"
  deletedAt: null
  expiredAt: null
  activeHoldCount: 0
  core: UploadPublicBindingMediaFreezeCoreV4
  decisions: readonly ServiceGigPublicationMediaDecisionV2[]
  finalRoot: Readonly<{
    rootVersion: number
    referenceEpoch: number
    activeReferenceCount: number
    activeReferenceSetDigest: string
  }>
}>

export type ServicePublicationReadinessInput = Readonly<{
  activePublicationId: string | null
  publication: ServicePublicationReadinessPublicationV2 | null
  publicBindings: readonly ServicePublicationBindingReadinessV4[]
  currentMedia: readonly ServicePublicationCurrentMediaReadinessV2[]
}>

export type ServicePublicationReadinessResult = Readonly<{
  evaluatorVersion: typeof SERVICE_PUBLICATION_READINESS_EVALUATOR_VERSION
  ready: false
  runtimeState: typeof SERVICE_PUBLICATION_READINESS_RUNTIME_STATE
  diagnosticState: "INVALID" | "VALID_BUT_RUNTIME_HARD_OFF"
  mediaState: "INVALID" | "NOT_REQUIRED" | "MATCHED"
  blockingCodes: readonly ServicePublicationReadinessBlockingCode[]
}>

const lowercaseUuidV4Pattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const sha256Pattern = /^[a-f0-9]{64}$/u

function positiveInteger(value: unknown, label: string): number {
  const parsed = readSafeInteger(value, label)
  if (parsed < 1) throw new TypeError(`${label} must be positive`)
  return parsed
}

function uuid(value: unknown, label: string): string {
  const parsed = readString(value, label)
  if (!lowercaseUuidV4Pattern.test(parsed)) {
    throw new TypeError(`${label} must be a lowercase UUID v4`)
  }
  return parsed
}

function sha256(value: unknown, label: string): string {
  const parsed = readString(value, label)
  if (!sha256Pattern.test(parsed)) {
    throw new TypeError(`${label} must be a lowercase SHA-256 digest`)
  }
  return parsed
}

function result(
  blockingCodes: readonly ServicePublicationReadinessBlockingCode[],
  mediaState: ServicePublicationReadinessResult["mediaState"]
): ServicePublicationReadinessResult {
  const distinct = Array.from(new Set(blockingCodes))
  const onlyHardOff =
    distinct.length === 1 && distinct[0] === "PUBLICATION_RUNTIME_HARD_OFF"
  return cloneAndDeepFreeze({
    evaluatorVersion: SERVICE_PUBLICATION_READINESS_EVALUATOR_VERSION,
    ready: SERVICE_PUBLICATION_READY,
    runtimeState: SERVICE_PUBLICATION_READINESS_RUNTIME_STATE,
    diagnosticState: onlyHardOff ? "VALID_BUT_RUNTIME_HARD_OFF" : "INVALID",
    mediaState,
    blockingCodes: distinct,
  })
}

function parsePublication(
  value: unknown
): ServicePublicationReadinessPublicationV2 {
  const data = readRecord(
    value,
    [
      "schemaVersion",
      "publicationId",
      "serviceId",
      "ownerUserId",
      "providerProfileId",
      "revision",
      "sourceDraftVersion",
      "snapshot",
      "dispositionState",
      "deletionState",
      "deletedAt",
      "retentionClass",
      "retentionPolicyVersion",
    ],
    [],
    "Publication readiness document"
  )
  if (data.schemaVersion !== 2) {
    throw new TypeError("Publication readiness requires schema v2")
  }
  const snapshot = parseServiceGigImmutableSnapshotV2(data.snapshot)
  return {
    schemaVersion: 2,
    publicationId: uuid(data.publicationId, "Publication publicationId"),
    serviceId: uuid(data.serviceId, "Publication serviceId"),
    ownerUserId: uuid(data.ownerUserId, "Publication ownerUserId"),
    providerProfileId: uuid(
      data.providerProfileId,
      "Publication providerProfileId"
    ),
    revision: positiveInteger(data.revision, "Publication revision"),
    sourceDraftVersion: positiveInteger(
      data.sourceDraftVersion,
      "Publication sourceDraftVersion"
    ),
    snapshot,
    dispositionState: data.dispositionState as "ACTIVE",
    deletionState: data.deletionState as "active",
    deletedAt: data.deletedAt as null,
    retentionClass: data.retentionClass as "service-publication",
    retentionPolicyVersion: readString(
      data.retentionPolicyVersion,
      "Publication retentionPolicyVersion"
    ),
  }
}

function parseBinding(value: unknown): ServicePublicationBindingReadinessV4 {
  const data = readRecord(
    value,
    [
      "schemaVersion",
      "state",
      "referenceVersion",
      "core",
      "mediaFreezeCoreDigest",
      "attachCommand",
    ],
    [],
    "Publication readiness binding"
  )
  if (
    data.schemaVersion !== UPLOAD_REFERENCE_SCHEMA_VERSION_V4 ||
    data.state !== "ACTIVE"
  ) {
    throw new TypeError("Publication readiness binding is not active v4")
  }
  const core = normalizePublicBindingMediaFreezeCoreV4(data.core)
  const mediaFreezeCoreDigest = sha256(
    data.mediaFreezeCoreDigest,
    "Publication readiness binding mediaFreezeCoreDigest"
  )
  if (
    digestUploadPublicBindingMediaFreezeCoreV4(core) !== mediaFreezeCoreDigest
  ) {
    throw new TypeError("Publication readiness binding digest is invalid")
  }
  const attach = readRecord(
    data.attachCommand,
    [
      "idempotencyKeyDigest",
      "commandDigest",
      "resultVersion",
      "resultingRootVersion",
      "resultingEpoch",
    ],
    [],
    "Publication readiness binding attachCommand"
  )
  const attachCommand: UploadCommandEvidence = {
    idempotencyKeyDigest: sha256(
      attach.idempotencyKeyDigest,
      "Publication readiness binding attach idempotency digest"
    ),
    commandDigest: sha256(
      attach.commandDigest,
      "Publication readiness binding attach command digest"
    ),
    resultVersion: positiveInteger(
      attach.resultVersion,
      "Publication readiness binding attach resultVersion"
    ),
    resultingRootVersion: positiveInteger(
      attach.resultingRootVersion,
      "Publication readiness binding attach resultingRootVersion"
    ),
    resultingEpoch: positiveInteger(
      attach.resultingEpoch,
      "Publication readiness binding attach resultingEpoch"
    ),
  }
  return {
    schemaVersion: 4,
    state: "ACTIVE",
    referenceVersion: (() => {
      const version = positiveInteger(
        data.referenceVersion,
        "Publication readiness binding referenceVersion"
      )
      if (version !== 1) {
        throw new TypeError("Active v4 publication binding version is invalid")
      }
      return version
    })(),
    core,
    mediaFreezeCoreDigest,
    attachCommand,
  }
}

function parseCurrentMedia(
  value: unknown,
  position: number
): ServicePublicationCurrentMediaReadinessV2 {
  const data = readRecord(
    value,
    [
      "rootSchemaVersion",
      "rootState",
      "governanceSealStatus",
      "deletionState",
      "deletedAt",
      "expiredAt",
      "activeHoldCount",
      "core",
      "decisions",
      "finalRoot",
    ],
    [],
    `Publication readiness current media[${position}]`
  )
  if (
    data.rootSchemaVersion !== UPLOAD_SCHEMA_VERSION_V7 ||
    data.rootState !== "FINALIZED" ||
    data.governanceSealStatus !== "CURRENT" ||
    data.deletionState !== "active" ||
    data.deletedAt !== null ||
    data.expiredAt !== null ||
    data.activeHoldCount !== 0
  ) {
    throw new TypeError("Publication current media is not deliverable")
  }
  const core = normalizePublicBindingMediaFreezeCoreV4(data.core)
  const decisions = readDataArray(
    data.decisions,
    `Publication readiness current media[${position}].decisions`
  ).map((decision, decisionPosition) =>
    normalizePublicationMediaDecisionV2(decision, decisionPosition, core)
  )
  if (
    decisions.length !== 4 ||
    decisions.at(-1)?.acceptedOrder !== core.acceptedOrderWatermark ||
    decisions.at(-1)?.governanceEpoch !== core.governanceEpoch ||
    decisions.some(
      (decision, decisionPosition) =>
        decisionPosition > 0 &&
        (decision.acceptedOrder <=
          decisions[decisionPosition - 1]!.acceptedOrder ||
          decision.governanceEpoch <=
            decisions[decisionPosition - 1]!.governanceEpoch ||
          decision.acceptedUploadVersion <=
            decisions[decisionPosition - 1]!.acceptedUploadVersion)
    )
  ) {
    throw new TypeError("Publication current media decisions are invalid")
  }
  const root = readRecord(
    data.finalRoot,
    [
      "rootVersion",
      "referenceEpoch",
      "activeReferenceCount",
      "activeReferenceSetDigest",
    ],
    [],
    `Publication readiness current media[${position}].finalRoot`
  )
  const finalRoot = {
    rootVersion: positiveInteger(
      root.rootVersion,
      `Publication readiness current media[${position}].rootVersion`
    ),
    referenceEpoch: positiveInteger(
      root.referenceEpoch,
      `Publication readiness current media[${position}].referenceEpoch`
    ),
    activeReferenceCount: positiveInteger(
      root.activeReferenceCount,
      `Publication readiness current media[${position}].activeReferenceCount`
    ),
    activeReferenceSetDigest: sha256(
      root.activeReferenceSetDigest,
      `Publication readiness current media[${position}].activeReferenceSetDigest`
    ),
  }
  if (decisions.at(-1)!.acceptedUploadVersion >= finalRoot.rootVersion) {
    throw new TypeError("Publication current media root predates governance")
  }
  return {
    rootSchemaVersion: 7,
    rootState: "FINALIZED",
    governanceSealStatus: "CURRENT",
    deletionState: "active",
    deletedAt: null,
    expiredAt: null,
    activeHoldCount: 0,
    core,
    decisions,
    finalRoot,
  }
}

/**
 * Pure diagnostic foundation for PUBLICATION_READY. It performs no I/O and is
 * intentionally incapable of returning ready=true while P4 remains hard-off.
 */
export function evaluateServicePublicationReadiness(
  input: unknown
): ServicePublicationReadinessResult {
  const blockingCodes: ServicePublicationReadinessBlockingCode[] = [
    "PUBLICATION_RUNTIME_HARD_OFF",
  ]
  let data: Record<string, unknown>
  try {
    const copied = cloneAndDeepFreeze(input)
    data = readRecord(
      copied,
      ["activePublicationId", "publication", "publicBindings", "currentMedia"],
      [],
      "Publication readiness input"
    )
  } catch {
    blockingCodes.push("PUBLICATION_READINESS_INPUT_INVALID")
    return result(blockingCodes, "INVALID")
  }

  if (data.activePublicationId === null || data.publication === null) {
    blockingCodes.push("ACTIVE_PUBLICATION_POINTER_MISSING")
    return result(blockingCodes, "INVALID")
  }

  let activePublicationId: string
  let publication: ServicePublicationReadinessPublicationV2
  try {
    activePublicationId = uuid(
      data.activePublicationId,
      "Publication active pointer"
    )
    publication = parsePublication(data.publication)
  } catch {
    blockingCodes.push("ACTIVE_PUBLICATION_DOCUMENT_INVALID")
    return result(blockingCodes, "INVALID")
  }

  const snapshot = publication.snapshot.snapshot
  if (
    activePublicationId !== publication.publicationId ||
    publication.publicationId !== snapshot.publicationId ||
    publication.serviceId !== snapshot.serviceId ||
    publication.ownerUserId !== snapshot.ownerUserId ||
    publication.providerProfileId !== snapshot.providerProfileId ||
    publication.revision !== snapshot.revision ||
    publication.sourceDraftVersion !== snapshot.sourceDraftVersion
  ) {
    blockingCodes.push("ACTIVE_PUBLICATION_IDENTITY_MISMATCH")
  }
  if (publication.dispositionState !== "ACTIVE") {
    blockingCodes.push("ACTIVE_PUBLICATION_DISPOSITION_INVALID")
  }
  if (
    publication.deletionState !== "active" ||
    publication.deletedAt !== null ||
    publication.retentionClass !== "service-publication" ||
    publication.retentionPolicyVersion !==
      snapshot.policyAuthority.retentionPolicyVersion
  ) {
    blockingCodes.push("ACTIVE_PUBLICATION_RETENTION_INVALID")
  }

  let bindingValues: readonly unknown[]
  let currentMediaValues: readonly unknown[]
  try {
    bindingValues = readDataArray(
      data.publicBindings,
      "Publication readiness publicBindings"
    )
    currentMediaValues = readDataArray(
      data.currentMedia,
      "Publication readiness currentMedia"
    )
  } catch {
    blockingCodes.push("PUBLIC_BINDING_SET_INVALID")
    blockingCodes.push("CURRENT_MEDIA_AUTHORITY_INVALID")
    return result(blockingCodes, "INVALID")
  }

  const freezes = snapshot.orderedMedia
  if (freezes.length === 0) {
    let mediaInvalid = false
    if (bindingValues.length !== 0) {
      blockingCodes.push("PUBLIC_BINDING_SET_INVALID")
      mediaInvalid = true
    }
    if (currentMediaValues.length !== 0) {
      blockingCodes.push("CURRENT_MEDIA_AUTHORITY_INVALID")
      mediaInvalid = true
    }
    return result(blockingCodes, mediaInvalid ? "INVALID" : "NOT_REQUIRED")
  }

  if (bindingValues.length !== freezes.length) {
    blockingCodes.push("PUBLIC_BINDING_SET_INVALID")
  }
  if (currentMediaValues.length !== freezes.length) {
    blockingCodes.push("CURRENT_MEDIA_AUTHORITY_INVALID")
  }

  for (let position = 0; position < freezes.length; position += 1) {
    const freeze = freezes[position]!
    const bindingValue = bindingValues[position]
    if (bindingValue === undefined) {
      if (!blockingCodes.includes("PUBLIC_BINDING_SET_INVALID")) {
        blockingCodes.push("PUBLIC_BINDING_SET_INVALID")
      }
    } else {
      try {
        const binding = parseBinding(bindingValue)
        if (
          binding.referenceVersion !== freeze.publicBindingReferenceVersion ||
          binding.attachCommand.resultVersion !== binding.referenceVersion ||
          binding.attachCommand.resultingRootVersion !==
            freeze.finalRoot.rootVersion ||
          binding.attachCommand.resultingEpoch !==
            freeze.finalRoot.referenceEpoch ||
          binding.mediaFreezeCoreDigest !== freeze.mediaFreezeCoreDigest ||
          !isDeepStrictEqual(binding.core, freeze.core)
        ) {
          throw new TypeError("Publication binding does not match freeze")
        }
      } catch {
        if (!blockingCodes.includes("PUBLIC_BINDING_SET_INVALID")) {
          blockingCodes.push("PUBLIC_BINDING_SET_INVALID")
        }
      }
    }

    const currentMediaValue = currentMediaValues[position]
    if (currentMediaValue === undefined) {
      if (!blockingCodes.includes("CURRENT_MEDIA_AUTHORITY_INVALID")) {
        blockingCodes.push("CURRENT_MEDIA_AUTHORITY_INVALID")
      }
    } else {
      try {
        const current = parseCurrentMedia(currentMediaValue, position)
        if (
          !isDeepStrictEqual(current.core, freeze.core) ||
          !isDeepStrictEqual(current.decisions, freeze.decisions) ||
          !isDeepStrictEqual(current.finalRoot, freeze.finalRoot)
        ) {
          throw new TypeError("Publication current media does not match freeze")
        }
      } catch {
        if (!blockingCodes.includes("CURRENT_MEDIA_AUTHORITY_INVALID")) {
          blockingCodes.push("CURRENT_MEDIA_AUTHORITY_INVALID")
        }
      }
    }
  }

  return result(
    blockingCodes,
    blockingCodes.includes("PUBLIC_BINDING_SET_INVALID") ||
      blockingCodes.includes("CURRENT_MEDIA_AUTHORITY_INVALID")
      ? "INVALID"
      : "MATCHED"
  )
}
