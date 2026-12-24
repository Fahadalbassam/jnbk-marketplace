import "server-only"

import { createHash } from "node:crypto"

import type { UploadStorageProvider } from "@/lib/uploads/contracts"

const SLOT = Symbol.for("jnbk.test.message-attachment-object-read.v1")
const AUTHORITY = Symbol.for(
  "jnbk.test.message-attachment-object-read.authority.v1"
)

export type MessageAttachmentObjectReadKey = Readonly<{
  storageProvider: UploadStorageProvider
  objectKey: string
  objectVersion: string
  checksumDigest: string
}>

export type MessageAttachmentObjectReadResult = Readonly<{
  body: Buffer
  contentType: string
  contentLength: number
}>

type InstalledObject = Readonly<{
  body: Buffer
  contentType: string
}>

type ObjectReadSeam = Readonly<{
  authority: symbol
  objects: Map<string, InstalledObject>
}>

type GlobalWithObjectReadSeam = typeof globalThis & {
  [SLOT]?: ObjectReadSeam
}

function testProcessOwnsAuthority(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.APP_ENV === "test"
}

function objectKeyFor(input: MessageAttachmentObjectReadKey): string {
  return `${input.storageProvider}:${input.objectKey}:${input.objectVersion}:${input.checksumDigest}`
}

export type MessageAttachmentObjectReadTestController = Readonly<{
  put: (
    key: MessageAttachmentObjectReadKey,
    value: Readonly<{ body: Buffer; contentType: string }>
  ) => void
  remove: (key: MessageAttachmentObjectReadKey) => void
  dispose: () => void
}>

export function installMessageAttachmentObjectReadSeam(): MessageAttachmentObjectReadTestController {
  if (!testProcessOwnsAuthority()) {
    throw new Error(
      "Message attachment object-read authority requires APP_ENV=test"
    )
  }

  const scope = globalThis as GlobalWithObjectReadSeam
  if (scope[SLOT] !== undefined) {
    throw new Error(
      "Message attachment object-read authority is already installed"
    )
  }

  const table = new Map<string, InstalledObject>()

  scope[SLOT] = Object.freeze({
    authority: AUTHORITY,
    objects: table,
  })

  return Object.freeze({
    put: (key, value) => {
      if (!testProcessOwnsAuthority() || scope[SLOT]?.authority !== AUTHORITY) {
        throw new Error(
          "Message attachment object-read authority is unavailable"
        )
      }
      table.set(
        objectKeyFor(key),
        Object.freeze({
          body: Buffer.from(value.body),
          contentType: value.contentType,
        })
      )
    },
    remove: (key) => {
      if (!testProcessOwnsAuthority() || scope[SLOT]?.authority !== AUTHORITY) {
        throw new Error(
          "Message attachment object-read authority is unavailable"
        )
      }
      table.delete(objectKeyFor(key))
    },
    dispose: () => {
      if (scope[SLOT]?.authority === AUTHORITY) delete scope[SLOT]
    },
  })
}

export function readMessageAttachmentObject(
  input: MessageAttachmentObjectReadKey
): MessageAttachmentObjectReadResult | null {
  if (!testProcessOwnsAuthority()) return null
  const scope = globalThis as GlobalWithObjectReadSeam
  const seam = scope[SLOT]
  if (!seam || seam.authority !== AUTHORITY) return null
  const installed = seam.objects.get(objectKeyFor(input))
  if (!installed) return null
  const body = Buffer.from(installed.body)
  const checksum = createHash("sha256").update(body).digest("hex")
  if (checksum !== input.checksumDigest) return null
  return Object.freeze({
    body,
    contentType: installed.contentType,
    contentLength: body.length,
  })
}
