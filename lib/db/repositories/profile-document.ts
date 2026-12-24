import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import { toProfileDisplayNameInputValue } from "@/lib/profile/display-name"

export type ProfileState = "draft" | "active" | "restricted" | "archived"

export type ProfileDocument = Readonly<{
  _id: string
  userId: InternalUserId
  displayName: string
  bio: string
  avatarUploadId: string | null
  locale: string
  state: ProfileState
  publicHandleKey: string | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ProfileSelfProjection = Readonly<{
  _id: string
  userId: InternalUserId
  displayName: string
  bio: string
  avatarUploadId: string | null
  locale: string
  state: ProfileState
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ProfileBaseAuthorityProjection = ProfileSelfProjection &
  Readonly<{
    publicHandleKey: string | null
  }>

export type ProfilePublicProjection = Readonly<{
  userId: InternalUserId
  displayName: string
  bio: string
  avatarUploadId: string | null
  locale: string
  createdAt: Date
}>

export type ProfileAdminProjection = Readonly<{
  _id: string
  userId: InternalUserId
  displayName: string
  state: ProfileState
  locale: string
  version: number
  updatedAt: Date
}>

export const PROFILE_SELF_PROJECTION = {
  _id: 1,
  userId: 1,
  displayName: 1,
  bio: 1,
  avatarUploadId: 1,
  locale: 1,
  state: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof ProfileSelfProjection, 1>

export const PROFILE_BASE_AUTHORITY_PROJECTION = {
  ...PROFILE_SELF_PROJECTION,
  publicHandleKey: 1,
} as const satisfies Record<keyof ProfileBaseAuthorityProjection, 1>

const PROFILE_STATES: readonly ProfileState[] = [
  "draft",
  "active",
  "restricted",
  "archived",
]

export const PROFILE_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const PROFILE_DISPLAY_NAME_MAX_LENGTH = 80
export const PROFILE_BIO_MAX_LENGTH = 500
export const PROFILE_AVATAR_UPLOAD_ID_MAX_LENGTH = 128
export const PROFILE_LOCALE_MAX_LENGTH = 16

function isFiniteDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function unicodeCodePointLength(value: string): number {
  return Array.from(value).length
}

export function isValidProfileSelfProjection(
  value: unknown
): value is ProfileSelfProjection {
  if (typeof value !== "object" || value === null) return false
  const profile = value as Record<string, unknown>
  return (
    typeof profile._id === "string" &&
    PROFILE_UUID_PATTERN.test(profile._id) &&
    typeof profile.userId === "string" &&
    PROFILE_UUID_PATTERN.test(profile.userId) &&
    typeof profile.displayName === "string" &&
    profile.displayName.trim().length > 0 &&
    unicodeCodePointLength(profile.displayName) <=
      PROFILE_DISPLAY_NAME_MAX_LENGTH &&
    typeof profile.bio === "string" &&
    unicodeCodePointLength(profile.bio) <= PROFILE_BIO_MAX_LENGTH &&
    (profile.avatarUploadId === null ||
      (typeof profile.avatarUploadId === "string" &&
        unicodeCodePointLength(profile.avatarUploadId) > 0 &&
        unicodeCodePointLength(profile.avatarUploadId) <=
          PROFILE_AVATAR_UPLOAD_ID_MAX_LENGTH)) &&
    typeof profile.locale === "string" &&
    unicodeCodePointLength(profile.locale) > 0 &&
    unicodeCodePointLength(profile.locale) <= PROFILE_LOCALE_MAX_LENGTH &&
    PROFILE_STATES.includes(profile.state as ProfileState) &&
    isFiniteDate(profile.createdAt) &&
    isFiniteDate(profile.updatedAt) &&
    profile.updatedAt.getTime() >= profile.createdAt.getTime() &&
    Number.isSafeInteger(profile.version) &&
    (profile.version as number) > 0
  )
}

export function isValidProfileBaseAuthorityProjection(
  value: unknown
): value is ProfileBaseAuthorityProjection {
  if (!isValidProfileSelfProjection(value)) return false
  const publicHandleKey = (value as Record<string, unknown>).publicHandleKey
  return publicHandleKey === null || typeof publicHandleKey === "string"
}

export const PROFILE_PUBLIC_PROJECTION = {
  userId: 1,
  displayName: 1,
  bio: 1,
  avatarUploadId: 1,
  locale: 1,
  createdAt: 1,
} as const satisfies Record<keyof ProfilePublicProjection, 1>

export const PROFILE_ADMIN_PROJECTION = {
  _id: 1,
  userId: 1,
  displayName: 1,
  state: 1,
  locale: 1,
  version: 1,
  updatedAt: 1,
} as const satisfies Record<keyof ProfileAdminProjection, 1>

export type AllowedProfilePatch = Readonly<{
  displayName?: string
  bio?: string
  avatarUploadId?: string | null
  locale?: string
  state?: ProfileState
}>

export type CreateProfileInput = Readonly<{
  profileId: string
  userId: InternalUserId
  displayName: string
  locale: string
}>

export type PrivateProfileResponseV1 = Readonly<{
  displayName: string
  bio: string
  avatarUrl: string | null
  locale: string
  createdAt: string
  updatedAt: string
  version: number
}>

export type PublicProfileResponseV1 = Readonly<{
  displayName: string
  bio: string
  avatarUrl: string | null
}>

export type AdminProfileResponseV1 = Readonly<{
  profileId: string
  userId: string
  displayName: string
  state: ProfileState
  locale: string
  version: number
  updatedAt: string
}>

export function mapProfileToPrivateResponse(
  profile: ProfileSelfProjection,
  avatarUrl: string | null = null
): PrivateProfileResponseV1 {
  return Object.freeze({
    displayName: toProfileDisplayNameInputValue(profile.displayName),
    bio: profile.bio,
    avatarUrl,
    locale: profile.locale,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
    version: profile.version,
  })
}

export function mapProfileToPublicResponse(
  profile: ProfilePublicProjection,
  avatarUrl: string | null = null
): PublicProfileResponseV1 {
  return Object.freeze({
    displayName: toProfileDisplayNameInputValue(profile.displayName),
    bio: profile.bio,
    avatarUrl,
  })
}

export function mapProfileToAdminResponse(
  profile: ProfileAdminProjection
): AdminProfileResponseV1 {
  return Object.freeze({
    profileId: profile._id,
    userId: profile.userId,
    displayName: profile.displayName,
    state: profile.state,
    locale: profile.locale,
    version: profile.version,
    updatedAt: profile.updatedAt.toISOString(),
  })
}
