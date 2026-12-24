// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MongoClient } from "mongodb"
const owned = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("@/lib/db/browser-proof-client-seam", () => ({
  resolveBrowserProofMongoClient: () => owned.client,
}))
import {
  installMessageAttachmentCommandSeam,
  resolveMessageAttachmentCommandSeam,
} from "@/lib/uploads/message-attachment-command-seam"
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  owned.client = null
  vi.unstubAllEnvs()
})
describe("process-owned attachment command proof boundary", () => {
  it("requires the exact installed disposable client and cannot be activated by environment alone", () => {
    vi.stubEnv("APP_ENV", "test")
    vi.stubEnv("NODE_ENV", "test")
    const client = {} as MongoClient
    expect(() => installMessageAttachmentCommandSeam(client)).toThrow()
    expect(resolveMessageAttachmentCommandSeam(client)).toBe(false)
    owned.client = client
    dispose = installMessageAttachmentCommandSeam(client)
    expect(resolveMessageAttachmentCommandSeam(client)).toBe(true)
    expect(resolveMessageAttachmentCommandSeam({} as MongoClient)).toBe(false)
    expect(() => installMessageAttachmentCommandSeam(client)).toThrow()
    vi.stubEnv("NODE_ENV", "production")
    expect(resolveMessageAttachmentCommandSeam(client)).toBe(false)
    expect(() => installMessageAttachmentCommandSeam(client)).toThrow()
    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("APP_ENV", "development")
    expect(resolveMessageAttachmentCommandSeam(client)).toBe(false)
  })
})
