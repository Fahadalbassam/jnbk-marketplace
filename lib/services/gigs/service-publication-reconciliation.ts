import "server-only"

import {
  parseDate,
  parseLowercaseUuid,
  parsePositiveInteger,
  parseSafeInteger,
  parseSha256,
  readPersistenceRecord,
} from "@/lib/db/repositories/service-persistence"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"

export const PUBLICATION_OPERATION = "service.gig.publication.submit"

/** Only identities, counters and digests are durable recovery metadata. */
export type PublicationHeadProof = Readonly<{
  version: number
  activePublicationId: string | null
  revision: number
  digest: string
}>
export type PublicationRowProof = Readonly<{
  publicationId: string
  revision: number
  sourceDraftVersion: number
  snapshotHash: string
  dispositionState: "ACTIVE" | "SUPERSEDED"
  dispositionVersion: number
  digest: string
}>
export type PublicationBindingProof = Readonly<{
  uploadId: string
  referenceId: string
  publicationId: string
  version: number
  state: "ACTIVE" | "DETACHED"
  digest: string
}>
export type PublicationRootProof = Readonly<{
  uploadId: string
  version: number
  referenceEpoch: number
  activeReferenceCount: number
  activeReferenceSetDigest: string
  digest: string
  auditAuthorityDigest: string
}>
export type PublicationRecoveryState = Readonly<{
  head: PublicationHeadProof
  former: PublicationRowProof | null
  candidate: PublicationRowProof | null
  bindings: readonly PublicationBindingProof[]
  roots: readonly PublicationRootProof[]
  fence: Readonly<{ epoch: number; updatedAt: Date }> | null
}>
export type PublicationReservation = Readonly<{
  uploadId: string
  sourceReferenceId: string
  referenceId: string
  publicMediaRef: string
  displayOrder: number
  attachAuditId: string
}>
export type PublicationEvidence = Readonly<{
  kind: "SERVICE_PUBLICATION_SUBMIT_V1"
  serviceId: string
  providerProfileId: string
  expectedVersion: number
  trustedAt: Date
  requestId: string
  correlationId: string
  requestedAuditId: string
  activatedAuditId: string
  replacedAuditId: string
  mediaAuditId: string
  reservedBindings: readonly PublicationReservation[]
  detachAudits: readonly Readonly<{ referenceId: string; eventId: string }>[]
  baseline: PublicationRecoveryState
  baselineDigest: string
  result: PublicationRecoveryState | null
  resultDigest: string | null
}>

/** Explicit canonical projection permits Date/bigint while rejecting non-data objects. */
export function publicationEvidenceDigest(value: unknown): `sha256:${string}` {
  function project(item: unknown): unknown {
    if (item instanceof Date) {
      if (!Number.isFinite(item.getTime()))
        throw new TypeError("Invalid evidence date")
      return item.toISOString()
    }
    if (typeof item === "bigint") return item.toString(10)
    if (Array.isArray(item)) return item.map(project)
    if (item !== null && typeof item === "object") {
      if (
        Object.getPrototypeOf(item) !== Object.prototype &&
        Object.getPrototypeOf(item) !== null
      ) {
        throw new TypeError("Invalid evidence object")
      }
      return Object.fromEntries(
        Object.entries(item).map(([key, child]) => [key, project(child)])
      )
    }
    return item
  }
  return hashCanonicalJson(project(value))
}

function exact(value: unknown, keys: readonly string[]) {
  return readPersistenceRecord(value, keys, [], "Publication recovery evidence")
}
function uuid(value: unknown) {
  return parseLowercaseUuid(value, "Publication recovery identity")
}
function positive(value: unknown) {
  return parsePositiveInteger(value, "Publication recovery version")
}
function nonnegative(value: unknown) {
  return parseSafeInteger(value, "Publication recovery count", 0)
}
function digest(value: unknown) {
  return parseSha256(value, "Publication recovery digest")
}
function boundedArray<T>(
  value: unknown,
  max: number,
  parse: (item: unknown) => T
): readonly T[] {
  if (!Array.isArray(value) || value.length > max)
    throw new TypeError("Invalid recovery set")
  return Object.freeze(value.map(parse))
}
function unique(values: readonly string[]) {
  if (new Set(values).size !== values.length)
    throw new TypeError("Duplicate recovery identity")
}

export function parsePublicationRecoveryState(
  value: unknown
): PublicationRecoveryState {
  const root = exact(value, [
    "head",
    "former",
    "candidate",
    "bindings",
    "roots",
    "fence",
  ])
  const h = exact(root.head, [
    "version",
    "activePublicationId",
    "revision",
    "digest",
  ])
  const parsePublication = (value: unknown): PublicationRowProof | null => {
    if (value === null) return null
    const p = exact(value, [
      "publicationId",
      "revision",
      "sourceDraftVersion",
      "snapshotHash",
      "dispositionState",
      "dispositionVersion",
      "digest",
    ])
    if (p.dispositionState !== "ACTIVE" && p.dispositionState !== "SUPERSEDED")
      throw new TypeError("Invalid publication disposition")
    return Object.freeze({
      publicationId: uuid(p.publicationId),
      revision: positive(p.revision),
      sourceDraftVersion: positive(p.sourceDraftVersion),
      snapshotHash: digest(p.snapshotHash),
      dispositionState: p.dispositionState,
      dispositionVersion: positive(p.dispositionVersion),
      digest: digest(p.digest),
    })
  }
  const bindings = boundedArray(
    root.bindings,
    20,
    (value): PublicationBindingProof => {
      const b = exact(value, [
        "uploadId",
        "referenceId",
        "publicationId",
        "version",
        "state",
        "digest",
      ])
      if (b.state !== "ACTIVE" && b.state !== "DETACHED")
        throw new TypeError("Invalid binding state")
      return Object.freeze({
        uploadId: uuid(b.uploadId),
        referenceId: uuid(b.referenceId),
        publicationId: uuid(b.publicationId),
        version: positive(b.version),
        state: b.state,
        digest: digest(b.digest),
      })
    }
  )
  const roots = boundedArray(root.roots, 20, (value): PublicationRootProof => {
    const r = exact(value, [
      "uploadId",
      "version",
      "referenceEpoch",
      "activeReferenceCount",
      "activeReferenceSetDigest",
      "digest",
      "auditAuthorityDigest",
    ])
    return Object.freeze({
      uploadId: uuid(r.uploadId),
      version: positive(r.version),
      referenceEpoch: nonnegative(r.referenceEpoch),
      activeReferenceCount: nonnegative(r.activeReferenceCount),
      activeReferenceSetDigest: digest(r.activeReferenceSetDigest),
      digest: digest(r.digest),
      auditAuthorityDigest: digest(r.auditAuthorityDigest),
    })
  })
  unique(bindings.map((b) => b.referenceId))
  unique(roots.map((r) => r.uploadId))
  const f =
    root.fence === null ? null : exact(root.fence, ["epoch", "updatedAt"])
  return Object.freeze({
    head: Object.freeze({
      version: positive(h.version),
      activePublicationId:
        h.activePublicationId === null ? null : uuid(h.activePublicationId),
      revision: nonnegative(h.revision),
      digest: digest(h.digest),
    }),
    former: parsePublication(root.former),
    candidate: parsePublication(root.candidate),
    bindings: Object.freeze(
      [...bindings].sort((a, b) => a.referenceId.localeCompare(b.referenceId))
    ),
    roots: Object.freeze(
      [...roots].sort((a, b) => a.uploadId.localeCompare(b.uploadId))
    ),
    fence:
      f === null
        ? null
        : Object.freeze({
            epoch: positive(f.epoch),
            updatedAt: parseDate(f.updatedAt, "Fence evidence time"),
          }),
  })
}

export function parsePublicationEvidence(value: unknown): PublicationEvidence {
  const e = exact(value, [
    "kind",
    "serviceId",
    "providerProfileId",
    "expectedVersion",
    "trustedAt",
    "requestId",
    "correlationId",
    "requestedAuditId",
    "activatedAuditId",
    "replacedAuditId",
    "mediaAuditId",
    "reservedBindings",
    "detachAudits",
    "baseline",
    "baselineDigest",
    "result",
    "resultDigest",
  ])
  if (e.kind !== "SERVICE_PUBLICATION_SUBMIT_V1")
    throw new TypeError("Invalid publication evidence kind")
  const reservedBindings = boundedArray(
    e.reservedBindings,
    10,
    (value): PublicationReservation => {
      const b = exact(value, [
        "uploadId",
        "sourceReferenceId",
        "referenceId",
        "publicMediaRef",
        "displayOrder",
        "attachAuditId",
      ])
      if (
        typeof b.publicMediaRef !== "string" ||
        !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(b.publicMediaRef)
      )
        throw new TypeError("Invalid opaque media reference")
      return Object.freeze({
        uploadId: uuid(b.uploadId),
        sourceReferenceId: uuid(b.sourceReferenceId),
        referenceId: uuid(b.referenceId),
        publicMediaRef: b.publicMediaRef,
        displayOrder: nonnegative(b.displayOrder),
        attachAuditId: uuid(b.attachAuditId),
      })
    }
  )
  const detachAudits = boundedArray(e.detachAudits, 10, (value) => {
    const a = exact(value, ["referenceId", "eventId"])
    return Object.freeze({
      referenceId: uuid(a.referenceId),
      eventId: uuid(a.eventId),
    })
  })
  unique(reservedBindings.map((b) => b.uploadId))
  unique(reservedBindings.map((b) => b.referenceId))
  unique(reservedBindings.map((b) => b.publicMediaRef))
  unique(detachAudits.map((a) => a.referenceId))
  if (reservedBindings.some((b, index) => b.displayOrder !== index))
    throw new TypeError("Invalid media order")
  const baseline = parsePublicationRecoveryState(e.baseline)
  const result =
    e.result === null ? null : parsePublicationRecoveryState(e.result)
  const expectedVersion = positive(e.expectedVersion)
  const baselineDigest = digest(e.baselineDigest)
  const resultDigest = e.resultDigest === null ? null : digest(e.resultDigest)
  const identitySet = (values: readonly string[]) =>
    [...values].sort().join("|")
  const formerId = baseline.head.activePublicationId
  if (
    (baseline.former?.publicationId ?? null) !== formerId ||
    baseline.former?.dispositionState === "SUPERSEDED" ||
    baseline.bindings.some(
      (b) =>
        b.publicationId !== formerId || b.state !== "ACTIVE" || b.version !== 1
    ) ||
    identitySet(detachAudits.map((a) => a.referenceId)) !==
      identitySet(baseline.bindings.map((b) => b.referenceId)) ||
    identitySet(baseline.roots.map((r) => r.uploadId)) !==
      identitySet([
        ...new Set([
          ...reservedBindings.map((b) => b.uploadId),
          ...baseline.bindings.map((b) => b.uploadId),
        ]),
      ])
  ) {
    throw new TypeError("Publication baseline reservations mismatch")
  }
  if (result) {
    const candidateBindings = result.bindings.filter(
      (b) => b.publicationId === result.candidate?.publicationId
    )
    const detachedBindings = result.bindings.filter(
      (b) => b.publicationId === formerId
    )
    if (
      identitySet(candidateBindings.map((b) => b.referenceId)) !==
        identitySet(reservedBindings.map((b) => b.referenceId)) ||
      candidateBindings.some(
        (b) =>
          b.state !== "ACTIVE" ||
          b.version !== 1 ||
          reservedBindings.find((r) => r.referenceId === b.referenceId)
            ?.uploadId !== b.uploadId
      ) ||
      identitySet(detachedBindings.map((b) => b.referenceId)) !==
        identitySet(baseline.bindings.map((b) => b.referenceId)) ||
      detachedBindings.some(
        (b) =>
          b.state !== "DETACHED" ||
          b.version !== 2 ||
          baseline.bindings.find((r) => r.referenceId === b.referenceId)
            ?.uploadId !== b.uploadId
      ) ||
      result.bindings.length !==
        candidateBindings.length + detachedBindings.length ||
      identitySet(result.roots.map((r) => r.uploadId)) !==
        identitySet(baseline.roots.map((r) => r.uploadId)) ||
      result.roots.some((r) => {
        const old = baseline.roots.find((b) => b.uploadId === r.uploadId)!
        return (
          r.version !== old.version + 1 ||
          r.referenceEpoch !== old.referenceEpoch + 1 ||
          r.auditAuthorityDigest !== old.auditAuthorityDigest ||
          r.activeReferenceCount !==
            old.activeReferenceCount +
              (reservedBindings.some((b) => b.uploadId === r.uploadId)
                ? 1
                : 0) -
              (baseline.bindings.some((b) => b.uploadId === r.uploadId) ? 1 : 0)
        )
      }) ||
      (result.former?.publicationId ?? null) !== formerId ||
      (baseline.former &&
        (!result.former ||
          result.former.snapshotHash !== baseline.former.snapshotHash ||
          result.former.revision !== baseline.former.revision ||
          result.former.sourceDraftVersion !==
            baseline.former.sourceDraftVersion ||
          result.former.dispositionState !== "SUPERSEDED" ||
          result.former.dispositionVersion !==
            baseline.former.dispositionVersion + 1))
    ) {
      throw new TypeError("Publication result lineage mismatch")
    }
  }
  if (
    baseline.head.version !== expectedVersion ||
    baseline.candidate !== null ||
    baselineDigest !== publicationEvidenceDigest(baseline) ||
    (result === null) !== (resultDigest === null) ||
    (result &&
      (resultDigest !== publicationEvidenceDigest(result) ||
        !result.candidate ||
        result.head.version !== expectedVersion + 1 ||
        result.head.revision !== baseline.head.revision + 1 ||
        result.head.activePublicationId !== result.candidate.publicationId ||
        result.candidate.sourceDraftVersion !== expectedVersion ||
        result.candidate.revision !== baseline.head.revision + 1 ||
        result.candidate.dispositionState !== "ACTIVE" ||
        result.candidate.dispositionVersion !== 1 ||
        result.fence?.epoch !== (baseline.fence?.epoch ?? 0) + 1))
  ) {
    throw new TypeError("Publication recovery evidence is inconsistent")
  }
  const requestId = e.requestId
  const correlationId = e.correlationId
  if (
    typeof requestId !== "string" ||
    !/^[A-Za-z0-9_.:-]{1,128}$/.test(requestId) ||
    typeof correlationId !== "string" ||
    !/^[A-Za-z0-9_.:-]{1,128}$/.test(correlationId)
  )
    throw new TypeError("Invalid evidence correlation")
  const parsed = Object.freeze({
    kind: e.kind,
    serviceId: uuid(e.serviceId),
    providerProfileId: uuid(e.providerProfileId),
    expectedVersion,
    trustedAt: parseDate(e.trustedAt, "Publication trusted time"),
    requestId,
    correlationId,
    requestedAuditId: uuid(e.requestedAuditId),
    activatedAuditId: uuid(e.activatedAuditId),
    replacedAuditId: uuid(e.replacedAuditId),
    mediaAuditId: uuid(e.mediaAuditId),
    reservedBindings,
    detachAudits,
    baseline,
    baselineDigest,
    result,
    resultDigest,
  })
  unique([
    parsed.requestedAuditId,
    parsed.activatedAuditId,
    parsed.replacedAuditId,
    parsed.mediaAuditId,
    ...reservedBindings.map((b) => b.attachAuditId),
    ...detachAudits.map((a) => a.eventId),
  ])
  return parsed
}

export type PublicationEvidenceVerdict = "COMPLETE" | "ABSENT" | "UNCERTAIN"

export function publicationCommandEvidenceDigest(
  evidence: PublicationEvidence
): `sha256:${string}` {
  const { result, resultDigest, ...command } =
    parsePublicationEvidence(evidence)
  void [result, resultDigest]
  return publicationEvidenceDigest(command)
}

/** Inputs come only from repository-owned evidence reads in one snapshot transaction. */
export function comparePublicationRecoveryEvidence(
  input: Readonly<{
    evidence: PublicationEvidence
    observed: PublicationRecoveryState
    commandAuditCount: number
    expectedAuditCount: number
    activationResultDigest: string | null
  }>
): PublicationEvidenceVerdict {
  const evidence = parsePublicationEvidence(input.evidence)
  const observed = parsePublicationRecoveryState(input.observed)
  if (
    evidence.result &&
    evidence.resultDigest === input.activationResultDigest &&
    input.commandAuditCount === input.expectedAuditCount &&
    observed.fence &&
    evidence.result.fence &&
    observed.fence.epoch >= evidence.result.fence.epoch &&
    (observed.fence.epoch !== evidence.result.fence.epoch ||
      observed.fence.updatedAt.getTime() ===
        evidence.result.fence.updatedAt.getTime()) &&
    publicationEvidenceDigest({ ...observed, fence: evidence.result.fence }) ===
      evidence.resultDigest
  )
    return "COMPLETE"
  if (
    !evidence.result &&
    input.commandAuditCount === 0 &&
    observed.candidate === null &&
    publicationEvidenceDigest(observed) === evidence.baselineDigest
  )
    return "ABSENT"
  return "UNCERTAIN"
}
