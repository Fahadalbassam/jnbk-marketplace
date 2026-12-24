import "server-only"

import { randomBytes } from "node:crypto"

const OBJECT_KEY_PATTERN = /^p3\.service-media\.source\.[0-9a-f]{64}$/u

export type UploadObjectKeyFacts = Readonly<{
  purpose: "service_media" | "message_attachment"
  uploadId: string
  bindingOperationId: string
  objectVersion: string
}>

const MESSAGE_ATTACHMENT_OBJECT_KEY_PATTERN =
  /^p5\.message-attachment\.source\.[0-9a-f]{64}$/u

/** Server-owned non-enumerable object locator. Clients never supply or select keys. */
export function generateUploadObjectKey(facts: UploadObjectKeyFacts): string {
  if (
    (facts.purpose !== "service_media" &&
      facts.purpose !== "message_attachment") ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      facts.uploadId
    ) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      facts.bindingOperationId
    ) ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(facts.objectVersion)
  ) {
    throw new TypeError("Upload object key facts are invalid")
  }
  // Validated binding facts authorize minting but never become locator fragments.
  const key =
    facts.purpose === "message_attachment"
      ? `p5.message-attachment.source.${randomBytes(32).toString("hex")}`
      : `p3.service-media.source.${randomBytes(32).toString("hex")}`
  const pattern =
    facts.purpose === "message_attachment"
      ? MESSAGE_ATTACHMENT_OBJECT_KEY_PATTERN
      : OBJECT_KEY_PATTERN
  if (!pattern.test(key)) {
    throw new TypeError("Generated upload object key is invalid")
  }
  return key
}

export function isServerGeneratedUploadObjectKey(
  value: unknown
): value is string {
  return typeof value === "string" && OBJECT_KEY_PATTERN.test(value)
}
