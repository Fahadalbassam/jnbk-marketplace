import { describe, expect, it } from "vitest"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  mapProfileToPrivateResponse,
  mapProfileToPublicResponse,
  type ProfilePublicProjection,
  type ProfileSelfProjection,
} from "@/lib/db/repositories/profile-document"

const fixedTime = new Date("2026-08-01T00:00:00.000Z")
const userId = "11111111-1111-4111-8111-111111111111" as InternalUserId

describe("profile response presentation safety", () => {
  it("removes the compatibility display name from private and public DTOs", () => {
    const privateProfile: ProfileSelfProjection = Object.freeze({
      _id: "profile-id",
      userId,
      displayName: "  Member  ",
      bio: "Saved biography",
      avatarUploadId: null,
      locale: "en",
      state: "active",
      createdAt: fixedTime,
      updatedAt: fixedTime,
      version: 1,
    })
    const publicProfile: ProfilePublicProjection = Object.freeze({
      userId,
      displayName: "Member",
      bio: privateProfile.bio,
      avatarUploadId: null,
      locale: privateProfile.locale,
      createdAt: fixedTime,
    })

    const privateResponse = mapProfileToPrivateResponse(privateProfile)
    expect(privateResponse.displayName).toBe("")
    expect(privateResponse).not.toHaveProperty("userId")
    const publicResponse = mapProfileToPublicResponse(publicProfile)
    expect(publicResponse.displayName).toBe("")
    expect(publicResponse).not.toHaveProperty("userId")
  })

  it("removes legacy email-shaped display names from response DTOs", () => {
    const privateProfile: ProfileSelfProjection = Object.freeze({
      _id: "profile-id",
      userId,
      displayName: "owner@example.com",
      bio: "Saved biography",
      avatarUploadId: null,
      locale: "en",
      state: "active",
      createdAt: fixedTime,
      updatedAt: fixedTime,
      version: 1,
    })
    const publicProfile: ProfilePublicProjection = Object.freeze({
      userId,
      displayName: privateProfile.displayName,
      bio: privateProfile.bio,
      avatarUploadId: null,
      locale: privateProfile.locale,
      createdAt: fixedTime,
    })

    expect(mapProfileToPrivateResponse(privateProfile).displayName).toBe("")
    expect(mapProfileToPublicResponse(publicProfile).displayName).toBe("")
  })
})
