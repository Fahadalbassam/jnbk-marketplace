import { isUuidV4 } from "@/lib/db/object-id"
import {
  UPLOAD_PARENT_TYPES,
  type UploadParentReference,
  type UploadParentRelationship,
  type UploadParentType,
  type UploadPurpose,
  type UploadResolvedParent,
} from "@/lib/uploads/contracts"
import {
  uploadFailure,
  uploadSuccess,
  type UploadResult,
} from "@/lib/uploads/errors"
import { isDefinedUploadPurpose } from "@/lib/uploads/policy"

const LOWERCASE_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export type UploadParentRule = Readonly<{
  parentType: UploadParentType
  relationships: readonly UploadParentRelationship[]
}>

export const UPLOAD_PURPOSE_PARENT_RULES = Object.freeze({
  avatar: Object.freeze({ parentType: "account_profile", relationships: Object.freeze(["OWNER"] as const) }),
  listing_media: Object.freeze({ parentType: "listing", relationships: Object.freeze(["OWNER"] as const) }),
  service_media: Object.freeze({ parentType: "service_gig", relationships: Object.freeze(["OWNER"] as const) }),
  message_attachment: Object.freeze({ parentType: "conversation_message", relationships: Object.freeze(["OWNER", "PARTICIPANT"] as const) }),
  client_brief_attachment: Object.freeze({ parentType: "client_brief", relationships: Object.freeze(["OWNER", "PARTICIPANT"] as const) }),
  reference_document: Object.freeze({ parentType: "reference_document", relationships: Object.freeze(["OWNER", "PARTICIPANT"] as const) }),
  report_evidence: Object.freeze({ parentType: "report_case", relationships: Object.freeze(["OWNER", "CASE_OPERATOR"] as const) }),
  identity_evidence: Object.freeze({ parentType: "identity_workflow", relationships: Object.freeze(["OWNER", "CASE_OPERATOR"] as const) }),
  provider_credential_evidence: Object.freeze({ parentType: "provider_credential_review", relationships: Object.freeze(["OWNER", "CASE_OPERATOR"] as const) }),
  service_delivery: Object.freeze({ parentType: "engagement_delivery", relationships: Object.freeze(["OWNER", "PARTICIPANT", "CASE_OPERATOR"] as const) }),
} as const satisfies Readonly<Record<UploadPurpose, UploadParentRule>>)

export function isUploadParentType(value: unknown): value is UploadParentType {
  return typeof value === "string" && (UPLOAD_PARENT_TYPES as readonly string[]).includes(value)
}

export function isUploadParentId(value: unknown): value is string {
  return typeof value === "string" && isUuidV4(value) && LOWERCASE_UUID_V4_PATTERN.test(value)
}

export function getUploadParentRule(purpose: UploadPurpose): UploadParentRule {
  return UPLOAD_PURPOSE_PARENT_RULES[purpose]
}

export function validateUploadParentReference(
  value: unknown
): UploadResult<UploadParentReference> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return uploadFailure("UPLOAD_PARENT_INVALID", "Upload parent reference is invalid")
  }
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).sort().join("|") !== "parentId|parentType" ||
    !isUploadParentType(record.parentType) ||
    !isUploadParentId(record.parentId)
  ) {
    return uploadFailure("UPLOAD_PARENT_INVALID", "Upload parent reference is invalid")
  }
  return uploadSuccess({ parentType: record.parentType, parentId: record.parentId })
}

export function resolvedParentMatchesRequest(
  purpose: unknown,
  requested: UploadParentReference,
  resolved: UploadResolvedParent,
  actorUserId: string,
  bound?: Readonly<{ ownerUserId: string; parentVersion: number; authorityDigest: string }>
): boolean {
  if (!isDefinedUploadPurpose(purpose)) return false
  const rule = UPLOAD_PURPOSE_PARENT_RULES[purpose]
  return (
    resolved.purpose === purpose &&
    requested.parentType === rule.parentType &&
    resolved.parentType === requested.parentType &&
    resolved.parentId === requested.parentId &&
    resolved.actorUserId === actorUserId &&
    (rule.relationships as readonly UploadParentRelationship[]).includes(
      resolved.relationship
    ) &&
    (!bound ||
      (resolved.ownerUserId === bound.ownerUserId &&
        resolved.parentVersion === bound.parentVersion &&
        resolved.authorityDigest === bound.authorityDigest))
  )
}
