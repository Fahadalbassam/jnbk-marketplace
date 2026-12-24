import { describe, expect, it } from "vitest"

import {
  profileIdentityAvatarClassName,
  profileIdentityAvatarFallbackIconClassName,
} from "@/lib/profile/profile-identity-avatar"

describe("profile identity avatar sizing", () => {
  it("exports a 96px shared class contract without shadcn lg size token", () => {
    expect(profileIdentityAvatarClassName).toContain("!size-24")
    expect(profileIdentityAvatarClassName).not.toContain("size-10")
    expect(profileIdentityAvatarFallbackIconClassName).toBe("size-12")
  })
})
