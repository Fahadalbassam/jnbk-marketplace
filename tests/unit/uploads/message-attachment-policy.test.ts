import { describe, expect, it } from "vitest"

import {
  MESSAGE_ATTACHMENT_MAX_PER_MESSAGE,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
  isMessageAttachmentAllowedDeclaredMime,
} from "@/lib/uploads/message-attachment-policy"
import {
  getApprovedUploadPurposePolicy,
  getUploadPurposePolicy,
  RUNTIME_ENABLED_UPLOAD_PURPOSES,
} from "@/lib/uploads/policy"
import {
  getApprovedUploadEvidenceRetentionPolicy,
  getApprovedUploadRetentionPolicy,
} from "@/lib/uploads/retention"
import { installMessageAttachmentObjectReadSeam } from "@/lib/uploads/message-attachment-object-read-seam"
import { createMessageAttachmentTestAuthority } from "@/lib/uploads/message-attachment-test-authority"

describe("message_attachment purpose policy", () => {
  it("matches upload contract maxima", () => {
    expect(MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES).toBe(25 * 1024 * 1024)
    expect(MESSAGE_ATTACHMENT_MAX_PER_MESSAGE).toBe(5)
    expect(isMessageAttachmentAllowedDeclaredMime("image/jpeg")).toBe(true)
    expect(isMessageAttachmentAllowedDeclaredMime("image/png")).toBe(true)
    expect(isMessageAttachmentAllowedDeclaredMime("image/webp")).toBe(true)
    expect(isMessageAttachmentAllowedDeclaredMime("application/pdf")).toBe(true)
    expect(isMessageAttachmentAllowedDeclaredMime("text/html")).toBe(false)
  })

  it("keeps production purpose and retention authority hard-off", () => {
    expect(getApprovedUploadPurposePolicy("message_attachment")).toBeNull()
    expect(getUploadPurposePolicy("message_attachment")).toBeNull()
    expect(getApprovedUploadRetentionPolicy("message_attachment")).toBeNull()
    expect(
      getApprovedUploadEvidenceRetentionPolicy("message_attachment")
    ).toBeNull()
    expect(RUNTIME_ENABLED_UPLOAD_PURPOSES).not.toContain("message_attachment")
  })

  it("constructs authority only inside an explicit test process", () => {
    const authority = createMessageAttachmentTestAuthority()
    expect(authority.purposePolicy.purpose).toBe("message_attachment")
    expect(authority.purposePolicy.runtimeEnabled).toBe(true)
    expect(
      authority.purposePolicy.requiredDecisions.map((item) => item.decisionType)
    ).toEqual(["MALWARE_SCAN", "MEDIA_INTEGRITY"])
    expect(authority.retentionPolicy.retentionClass).toMatch(/^test-only-/u)
  })

  it("makes the private object seam impossible outside the explicit test process", () => {
    const mutableEnv = process.env as Record<string, string | undefined>
    const previousNodeEnv = process.env.NODE_ENV
    const previousAppEnv = process.env.APP_ENV
    try {
      mutableEnv.NODE_ENV = "production"
      mutableEnv.APP_ENV = "production"
      expect(() => createMessageAttachmentTestAuthority()).toThrow(
        "requires APP_ENV=test"
      )
      expect(() => installMessageAttachmentObjectReadSeam()).toThrow(
        "requires APP_ENV=test"
      )

      mutableEnv.NODE_ENV = "development"
      mutableEnv.APP_ENV = "development"
      expect(() => installMessageAttachmentObjectReadSeam()).toThrow(
        "requires APP_ENV=test"
      )
    } finally {
      if (previousNodeEnv === undefined) delete mutableEnv.NODE_ENV
      else mutableEnv.NODE_ENV = previousNodeEnv
      if (previousAppEnv === undefined) delete mutableEnv.APP_ENV
      else mutableEnv.APP_ENV = previousAppEnv
    }
  })
})
