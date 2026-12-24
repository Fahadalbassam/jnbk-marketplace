import "server-only"

import type { Db, Document } from "mongodb"

import {
  AUDIT_SOURCE_EVENT_DIGEST_PATTERN,
  AUDIT_SOURCE_SYSTEM_MAX_LENGTH,
} from "@/lib/db/repositories/account-profile-audit.repository"
import {
  AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN,
  AUTH_CALLBACK_IDENTITY_VALUE_MAX_LENGTH,
  AUTH_CALLBACK_PRINCIPAL_DIGEST_PATTERN,
  isValidAuthCallbackIdempotencyProjection,
} from "@/lib/db/repositories/auth-callback-idempotency-document"
import {
  PROFILE_AVATAR_UPLOAD_ID_MAX_LENGTH,
  PROFILE_BIO_MAX_LENGTH,
  PROFILE_DISPLAY_NAME_MAX_LENGTH,
  PROFILE_LOCALE_MAX_LENGTH,
  PROFILE_UUID_PATTERN,
  isValidProfileBaseAuthorityProjection,
} from "@/lib/db/repositories/profile-document"

export const PROFILE_AUTHORITY_PROOF_COLLECTIONS = Object.freeze([
  "users",
  "identity_links",
  "profiles",
  "auth_callback_idempotency",
  "audit_events",
] as const)

export type ProfileAuthorityProofCollection =
  (typeof PROFILE_AUTHORITY_PROOF_COLLECTIONS)[number]

export type ProfileAuthorityCollectionStatus = "EXISTS" | "ABSENT"

export type ProfileAuthorityInventoryCounters = Readonly<{
  usersTotal: number
  identityLinksTotal: number
  activeIdentityLinks: number
  usersMissingProfile: number
  eligibleMissingProfileOwners: number
  profilesTotal: number
  corruptProfiles: number
  orphanProfiles: number
  duplicateProfileOwners: number
  duplicateProfileHandles: number
  authCallbackIdempotencyTotal: number
  corruptAuthCallbackIdempotency: number
  duplicateAuthCallbackPrincipals: number
  auditEventsTotal: number
  corruptAuditEvents: number
  duplicateAuditSources: number
}>

export type ProfileAuthorityInventory = Readonly<{
  collections: Readonly<
    Record<ProfileAuthorityProofCollection, ProfileAuthorityCollectionStatus>
  >
  counters: ProfileAuthorityInventoryCounters
  piiOutput: false
  secretOutput: false
  databaseMutationPerformed: false
}>

export function isProfileAuthorityInventoryDocumentValid(
  value: unknown
): boolean {
  return isValidProfileBaseAuthorityProjection(value)
}

export function isAuthCallbackAuthorityInventoryDocumentValid(
  value: unknown
): boolean {
  if (typeof value !== "object" || value === null) return false
  const record = value as Record<string, unknown>
  const createdAt = record.createdAt
  const updatedAt = record.updatedAt
  const expiresAt = record.expiresAt
  return (
    isValidAuthCallbackIdempotencyProjection(record) &&
    createdAt instanceof Date &&
    Number.isFinite(createdAt.getTime()) &&
    updatedAt instanceof Date &&
    Number.isFinite(updatedAt.getTime()) &&
    updatedAt.getTime() >= createdAt.getTime() &&
    expiresAt instanceof Date &&
    Number.isFinite(expiresAt.getTime())
  )
}

type FacetDefinition = Readonly<Record<string, readonly Document[]>>

const EMPTY_PROFILE_COUNTERS = Object.freeze({
  total: 0,
  corrupt: 0,
  orphan: 0,
  duplicateOwners: 0,
  duplicateHandles: 0,
})

const EMPTY_AUTH_CALLBACK_COUNTERS = Object.freeze({
  total: 0,
  corrupt: 0,
  duplicatePrincipals: 0,
})

const EMPTY_AUDIT_COUNTERS = Object.freeze({
  total: 0,
  corrupt: 0,
  duplicateSources: 0,
})

function countFromFacet(row: Document | undefined, name: string): number {
  const facet = row?.[name]
  if (!Array.isArray(facet) || facet.length === 0) return 0
  const count = Number((facet[0] as Document | undefined)?.count)
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new TypeError("Profile authority inventory count is invalid")
  }
  return count
}

async function collectionExists(
  db: Db,
  collection: ProfileAuthorityProofCollection
): Promise<boolean> {
  return db.listCollections({ name: collection }, { nameOnly: true }).hasNext()
}

async function readFacetCounts(
  db: Db,
  collection: ProfileAuthorityProofCollection,
  exists: boolean,
  facets: FacetDefinition
): Promise<Document | undefined> {
  if (!exists) return undefined
  const rows = await db
    .collection(collection)
    .aggregate([{ $facet: facets }])
    .toArray()
  return rows[0]
}

function asInventoryString(path: string): Document {
  return { $convert: { input: path, to: "string", onError: "", onNull: "" } }
}

function inventoryStringLength(path: string): Document {
  return { $strLenCP: asInventoryString(path) }
}

const PROFILE_VALID_EXPRESSION: Document = {
  $and: [
    { $eq: [{ $type: "$_id" }, "string"] },
    {
      $regexMatch: {
        input: asInventoryString("$_id"),
        regex: PROFILE_UUID_PATTERN.source,
      },
    },
    { $eq: [{ $type: "$userId" }, "string"] },
    {
      $regexMatch: {
        input: asInventoryString("$userId"),
        regex: PROFILE_UUID_PATTERN.source,
      },
    },
    { $eq: [{ $type: "$displayName" }, "string"] },
    {
      $gt: [
        {
          $strLenCP: {
            $trim: { input: asInventoryString("$displayName") },
          },
        },
        0,
      ],
    },
    {
      $lte: [
        inventoryStringLength("$displayName"),
        PROFILE_DISPLAY_NAME_MAX_LENGTH,
      ],
    },
    { $eq: [{ $type: "$bio" }, "string"] },
    { $lte: [inventoryStringLength("$bio"), PROFILE_BIO_MAX_LENGTH] },
    {
      $or: [
        { $eq: [{ $type: "$avatarUploadId" }, "null"] },
        {
          $and: [
            { $eq: [{ $type: "$avatarUploadId" }, "string"] },
            { $gt: [inventoryStringLength("$avatarUploadId"), 0] },
            {
              $lte: [
                inventoryStringLength("$avatarUploadId"),
                PROFILE_AVATAR_UPLOAD_ID_MAX_LENGTH,
              ],
            },
          ],
        },
      ],
    },
    { $eq: [{ $type: "$locale" }, "string"] },
    { $gt: [inventoryStringLength("$locale"), 0] },
    { $lte: [inventoryStringLength("$locale"), PROFILE_LOCALE_MAX_LENGTH] },
    { $in: ["$state", ["draft", "active", "restricted", "archived"]] },
    { $in: [{ $type: "$publicHandleKey" }, ["string", "null"]] },
    { $eq: [{ $type: "$createdAt" }, "date"] },
    { $eq: [{ $type: "$updatedAt" }, "date"] },
    { $gte: ["$updatedAt", "$createdAt"] },
    {
      $cond: [
        {
          $in: [{ $type: "$version" }, ["int", "long", "double"]],
        },
        {
          $and: [
            { $eq: [{ $mod: ["$version", 1] }, 0] },
            { $gt: ["$version", 0] },
            { $lte: ["$version", Number.MAX_SAFE_INTEGER] },
          ],
        },
        false,
      ],
    },
  ],
}

const AUTH_CALLBACK_VALID_EXPRESSION: Document = {
  $and: [
    { $eq: [{ $type: "$_id" }, "string"] },
    {
      $regexMatch: {
        input: asInventoryString("$_id"),
        regex: AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.source,
      },
    },
    { $eq: [{ $type: "$principalDigest" }, "string"] },
    {
      $regexMatch: {
        input: asInventoryString("$principalDigest"),
        regex: AUTH_CALLBACK_PRINCIPAL_DIGEST_PATTERN.source,
      },
    },
    { $eq: [{ $type: "$issuer" }, "string"] },
    { $gt: [inventoryStringLength("$issuer"), 0] },
    {
      $lte: [
        inventoryStringLength("$issuer"),
        AUTH_CALLBACK_IDENTITY_VALUE_MAX_LENGTH,
      ],
    },
    { $eq: [{ $type: "$subject" }, "string"] },
    { $gt: [inventoryStringLength("$subject"), 0] },
    {
      $lte: [
        inventoryStringLength("$subject"),
        AUTH_CALLBACK_IDENTITY_VALUE_MAX_LENGTH,
      ],
    },
    { $in: ["$status", ["in_progress", "completed", "failed"]] },
    { $eq: [{ $type: "$createdAt" }, "date"] },
    { $eq: [{ $type: "$updatedAt" }, "date"] },
    { $gte: ["$updatedAt", "$createdAt"] },
    { $eq: [{ $type: "$expiresAt" }, "date"] },
    {
      $cond: [
        {
          $in: [{ $type: "$version" }, ["int", "long", "double"]],
        },
        {
          $and: [
            { $eq: [{ $mod: ["$version", 1] }, 0] },
            { $gt: ["$version", 0] },
            { $lte: ["$version", Number.MAX_SAFE_INTEGER] },
          ],
        },
        false,
      ],
    },
    {
      $or: [
        { $eq: [{ $type: "$userId" }, "missing"] },
        {
          $and: [
            { $eq: [{ $type: "$userId" }, "string"] },
            {
              $regexMatch: {
                input: asInventoryString("$userId"),
                regex: AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.source,
              },
            },
          ],
        },
      ],
    },
    {
      $or: [
        { $eq: [{ $type: "$linkId" }, "missing"] },
        {
          $and: [
            { $eq: [{ $type: "$linkId" }, "string"] },
            {
              $regexMatch: {
                input: asInventoryString("$linkId"),
                regex: AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.source,
              },
            },
          ],
        },
      ],
    },
    {
      $or: [
        { $ne: ["$status", "completed"] },
        {
          $and: [
            { $eq: [{ $type: "$userId" }, "string"] },
            { $eq: [{ $type: "$linkId" }, "string"] },
            {
              $regexMatch: {
                input: asInventoryString("$userId"),
                regex: AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.source,
              },
            },
            {
              $regexMatch: {
                input: asInventoryString("$linkId"),
                regex: AUTH_CALLBACK_IDEMPOTENCY_UUID_PATTERN.source,
              },
            },
          ],
        },
      ],
    },
  ],
}

const AUDIT_EVENT_VALID_EXPRESSION: Document = {
  $and: [
    { $eq: [{ $type: "$_id" }, "string"] },
    { $eq: ["$schemaVersion", 1] },
    { $eq: [{ $type: "$targetType" }, "string"] },
    { $eq: [{ $type: "$targetId" }, "string"] },
    { $in: ["$actorType", ["user", "admin", "system"]] },
    { $eq: [{ $type: "$actorId" }, "string"] },
    { $in: [{ $type: "$ownerUserId" }, ["string", "null"]] },
    { $eq: [{ $type: "$actionCode" }, "string"] },
    { $eq: [{ $type: "$requestId" }, "string"] },
    { $eq: [{ $type: "$correlationId" }, "string"] },
    { $eq: [{ $type: "$policyVersions" }, "object"] },
    { $eq: [{ $type: "$metadata" }, "object"] },
    { $eq: [{ $type: "$occurredAt" }, "date"] },
    { $eq: [{ $type: "$createdAt" }, "date"] },
    { $eq: [{ $type: "$retentionClass" }, "string"] },
    { $eq: [{ $type: "$retentionPolicyVersion" }, "string"] },
    { $in: [{ $type: "$purgeAfter" }, ["date", "null"]] },
    {
      $or: [
        {
          $and: [
            { $eq: [{ $type: "$sourceEventDigest" }, "missing"] },
            { $eq: [{ $type: "$sourceSystem" }, "missing"] },
          ],
        },
        {
          $and: [
            { $eq: [{ $type: "$sourceEventDigest" }, "string"] },
            {
              $regexMatch: {
                input: asInventoryString("$sourceEventDigest"),
                regex: AUDIT_SOURCE_EVENT_DIGEST_PATTERN.source,
              },
            },
            { $eq: [{ $type: "$sourceSystem" }, "string"] },
            { $gt: [inventoryStringLength("$sourceSystem"), 0] },
            {
              $lte: [
                inventoryStringLength("$sourceSystem"),
                AUDIT_SOURCE_SYSTEM_MAX_LENGTH,
              ],
            },
          ],
        },
      ],
    },
  ],
}

const USER_FACETS: FacetDefinition = Object.freeze({
  total: Object.freeze([{ $count: "count" }]),
  missingProfile: Object.freeze([
    {
      $lookup: {
        from: "profiles",
        localField: "_id",
        foreignField: "userId",
        as: "matchedProfiles",
      },
    },
    { $match: { "matchedProfiles.0": { $exists: false } } },
    { $count: "count" },
  ]),
  eligibleMissingProfile: Object.freeze([
    {
      $match: {
        accountState: "enabled",
        $or: [{ deletedAt: { $exists: false } }, { deletedAt: null }],
      },
    },
    {
      $lookup: {
        from: "profiles",
        localField: "_id",
        foreignField: "userId",
        as: "matchedProfiles",
      },
    },
    {
      $lookup: {
        from: "identity_links",
        let: { ownerUserId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$userId", "$$ownerUserId"] },
                  { $eq: ["$status", "active"] },
                ],
              },
            },
          },
          { $limit: 2 },
        ],
        as: "activeIdentityLinks",
      },
    },
    {
      $match: {
        "matchedProfiles.0": { $exists: false },
        "activeIdentityLinks.0": { $exists: true },
        "activeIdentityLinks.1": { $exists: false },
      },
    },
    { $count: "count" },
  ]),
})

const IDENTITY_LINK_FACETS: FacetDefinition = Object.freeze({
  total: Object.freeze([{ $count: "count" }]),
  active: Object.freeze([
    { $match: { status: "active" } },
    { $count: "count" },
  ]),
})

const PROFILE_FACETS: FacetDefinition = Object.freeze({
  total: Object.freeze([{ $count: "count" }]),
  corrupt: Object.freeze([
    { $match: { $expr: { $not: [PROFILE_VALID_EXPRESSION] } } },
    { $count: "count" },
  ]),
  orphan: Object.freeze([
    {
      $lookup: {
        from: "users",
        localField: "userId",
        foreignField: "_id",
        as: "matchedUsers",
      },
    },
    { $match: { "matchedUsers.0": { $exists: false } } },
    { $count: "count" },
  ]),
  duplicateOwners: Object.freeze([
    { $group: { _id: "$userId", count: { $sum: 1 } } },
    { $match: { _id: { $ne: null }, count: { $gt: 1 } } },
    { $count: "count" },
  ]),
  duplicateHandles: Object.freeze([
    { $match: { publicHandleKey: { $type: "string" } } },
    { $group: { _id: "$publicHandleKey", count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: "count" },
  ]),
})

const AUTH_CALLBACK_FACETS: FacetDefinition = Object.freeze({
  total: Object.freeze([{ $count: "count" }]),
  corrupt: Object.freeze([
    { $match: { $expr: { $not: [AUTH_CALLBACK_VALID_EXPRESSION] } } },
    { $count: "count" },
  ]),
  duplicatePrincipals: Object.freeze([
    { $group: { _id: "$principalDigest", count: { $sum: 1 } } },
    { $match: { _id: { $ne: null }, count: { $gt: 1 } } },
    { $count: "count" },
  ]),
})

const AUDIT_EVENT_FACETS: FacetDefinition = Object.freeze({
  total: Object.freeze([{ $count: "count" }]),
  corrupt: Object.freeze([
    { $match: { $expr: { $not: [AUDIT_EVENT_VALID_EXPRESSION] } } },
    { $count: "count" },
  ]),
  duplicateSources: Object.freeze([
    {
      $match: {
        sourceEventDigest: { $type: "string" },
      },
    },
    {
      $group: {
        _id: {
          sourceSystem: "$sourceSystem",
          sourceEventDigest: "$sourceEventDigest",
        },
        count: { $sum: 1 },
      },
    },
    { $match: { count: { $gt: 1 } } },
    { $count: "count" },
  ]),
})

export async function readProfileAuthorityInventory(
  db: Db
): Promise<ProfileAuthorityInventory> {
  const statusEntries = await Promise.all(
    PROFILE_AUTHORITY_PROOF_COLLECTIONS.map(
      async (collection) =>
        [
          collection,
          (await collectionExists(db, collection)) ? "EXISTS" : "ABSENT",
        ] as const
    )
  )
  const collections = Object.freeze(
    Object.fromEntries(statusEntries) as Record<
      ProfileAuthorityProofCollection,
      ProfileAuthorityCollectionStatus
    >
  )

  const [userRow, identityLinkRow, profileRow, authCallbackRow, auditRow] =
    await Promise.all([
      readFacetCounts(db, "users", collections.users === "EXISTS", USER_FACETS),
      readFacetCounts(
        db,
        "identity_links",
        collections.identity_links === "EXISTS",
        IDENTITY_LINK_FACETS
      ),
      readFacetCounts(
        db,
        "profiles",
        collections.profiles === "EXISTS",
        PROFILE_FACETS
      ),
      readFacetCounts(
        db,
        "auth_callback_idempotency",
        collections.auth_callback_idempotency === "EXISTS",
        AUTH_CALLBACK_FACETS
      ),
      readFacetCounts(
        db,
        "audit_events",
        collections.audit_events === "EXISTS",
        AUDIT_EVENT_FACETS
      ),
    ])

  const profileCounters = profileRow
    ? {
        total: countFromFacet(profileRow, "total"),
        corrupt: countFromFacet(profileRow, "corrupt"),
        orphan: countFromFacet(profileRow, "orphan"),
        duplicateOwners: countFromFacet(profileRow, "duplicateOwners"),
        duplicateHandles: countFromFacet(profileRow, "duplicateHandles"),
      }
    : EMPTY_PROFILE_COUNTERS
  const authCallbackCounters = authCallbackRow
    ? {
        total: countFromFacet(authCallbackRow, "total"),
        corrupt: countFromFacet(authCallbackRow, "corrupt"),
        duplicatePrincipals: countFromFacet(
          authCallbackRow,
          "duplicatePrincipals"
        ),
      }
    : EMPTY_AUTH_CALLBACK_COUNTERS
  const auditCounters = auditRow
    ? {
        total: countFromFacet(auditRow, "total"),
        corrupt: countFromFacet(auditRow, "corrupt"),
        duplicateSources: countFromFacet(auditRow, "duplicateSources"),
      }
    : EMPTY_AUDIT_COUNTERS

  return Object.freeze({
    collections,
    counters: Object.freeze({
      usersTotal: countFromFacet(userRow, "total"),
      identityLinksTotal: countFromFacet(identityLinkRow, "total"),
      activeIdentityLinks: countFromFacet(identityLinkRow, "active"),
      usersMissingProfile: countFromFacet(userRow, "missingProfile"),
      eligibleMissingProfileOwners: countFromFacet(
        userRow,
        "eligibleMissingProfile"
      ),
      profilesTotal: profileCounters.total,
      corruptProfiles: profileCounters.corrupt,
      orphanProfiles: profileCounters.orphan,
      duplicateProfileOwners: profileCounters.duplicateOwners,
      duplicateProfileHandles: profileCounters.duplicateHandles,
      authCallbackIdempotencyTotal: authCallbackCounters.total,
      corruptAuthCallbackIdempotency: authCallbackCounters.corrupt,
      duplicateAuthCallbackPrincipals: authCallbackCounters.duplicatePrincipals,
      auditEventsTotal: auditCounters.total,
      corruptAuditEvents: auditCounters.corrupt,
      duplicateAuditSources: auditCounters.duplicateSources,
    }),
    piiOutput: false,
    secretOutput: false,
    databaseMutationPerformed: false,
  })
}
