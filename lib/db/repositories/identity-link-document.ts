import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

export type IdentityLinkStatus = "active" | "revoked" | "superseded" | "tombstoned"

export type IdentityLinkDocument = Readonly<{
  _id: string
  userId: InternalUserId
  issuer: string
  subject: string
  connection: string
  status: IdentityLinkStatus
  firstLinkedAt: Date
  lastAuthenticatedAt: Date
  revokedAt?: Date
  tombstoneReason?: string
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type IdentityLinkLookupProjection = Readonly<{
  _id: string
  userId: InternalUserId
  issuer: string
  subject: string
  connection: string
  status: IdentityLinkStatus
  version: number
  tombstoneReason?: string
}>

export const IDENTITY_LINK_LOOKUP_PROJECTION = {
  _id: 1,
  userId: 1,
  issuer: 1,
  subject: 1,
  connection: 1,
  status: 1,
  version: 1,
  tombstoneReason: 1,
} as const satisfies Record<keyof IdentityLinkLookupProjection, 1>

export type AllowedIdentityLinkDocumentPatch = Readonly<{
  status?: IdentityLinkStatus
  lastAuthenticatedAt?: Date
  revokedAt?: Date
  tombstoneReason?: string
  version?: number
}>

export type CreateIdentityLinkInput = Readonly<{
  linkId: string
  userId: InternalUserId
  issuer: string
  subject: string
  connection: string
}>

export type PrincipalLookup = Readonly<{
  issuer: string
  subject: string
}>
