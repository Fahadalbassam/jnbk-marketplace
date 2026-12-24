import { describe, expect, it } from "vitest"

import {
  generateUploadObjectKey,
  isServerGeneratedUploadObjectKey,
} from "@/lib/uploads/object-key"

const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const BINDING_OPERATION_ID = "55555555-5555-4555-8555-555555555555"

describe("server-owned upload object keys", () => {
  it("generates opaque keys from server facts without client-supplied locators", () => {
    const key = generateUploadObjectKey({
      purpose: "service_media",
      uploadId: UPLOAD_ID,
      bindingOperationId: BINDING_OPERATION_ID,
      objectVersion: "fake-v1",
    })
    expect(isServerGeneratedUploadObjectKey(key)).toBe(true)
    expect(key).toMatch(/^p3\.service-media\.source\.[0-9a-f]{64}$/u)
    expect(key).not.toContain(UPLOAD_ID)
    expect(key).not.toContain(BINDING_OPERATION_ID)
    expect(key).not.toContain(UPLOAD_ID.replace(/-/gu, ""))
    expect(key).not.toContain(BINDING_OPERATION_ID.replace(/-/gu, ""))
  })

  it("rejects caller-shaped facts before minting a locator", () => {
    expect(() =>
      generateUploadObjectKey({
        purpose: "service_media",
        uploadId: "not-a-uuid",
        bindingOperationId: BINDING_OPERATION_ID,
        objectVersion: "fake-v1",
      })
    ).toThrow(/invalid/u)
    expect(() =>
      generateUploadObjectKey({
        purpose: "service_media",
        uploadId: UPLOAD_ID,
        bindingOperationId: "bad",
        objectVersion: "fake-v1",
      })
    ).toThrow(/invalid/u)
  })

  it("does not accept client-selected keys as server-generated", () => {
    expect(
      isServerGeneratedUploadObjectKey(
        `quarantine/${UPLOAD_ID}/attacker-selected-key`
      )
    ).toBe(false)
    expect(isServerGeneratedUploadObjectKey("short")).toBe(false)
    expect(isServerGeneratedUploadObjectKey(null)).toBe(false)
  })

  it("includes entropy so repeated facts do not collide", () => {
    const first = generateUploadObjectKey({
      purpose: "service_media",
      uploadId: UPLOAD_ID,
      bindingOperationId: BINDING_OPERATION_ID,
      objectVersion: "fake-v1",
    })
    const second = generateUploadObjectKey({
      purpose: "service_media",
      uploadId: UPLOAD_ID,
      bindingOperationId: BINDING_OPERATION_ID,
      objectVersion: "fake-v1",
    })
    expect(first).not.toBe(second)
  })
})
