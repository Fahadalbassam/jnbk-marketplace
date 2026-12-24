import "server-only"

import { createHash } from "node:crypto"

import type { UploadStorageProvider } from "@/lib/uploads/contracts"

const SLOT = Symbol.for("jnbk.test.public-service-media-object-read.v1")
const AUTHORITY = Symbol.for(
  "jnbk.test.public-service-media-object-read.authority.v1"
)

/** Deterministic 1×1 WebP raster used by browser and unit proof. */
export const PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES = Buffer.from(
  "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAQAcJaQAA3AA/v/uGA==",
  "base64"
)

export type PublicServiceMediaObjectReadKey = Readonly<{
  storageProvider: UploadStorageProvider
  objectKey: string
  objectVersion: string
  checksumDigest: string
}>

export type PublicServiceMediaObjectReadResult = Readonly<{
  body: Buffer
  contentType: "image/webp"
  contentLength: number
}>

type InstalledObject = Readonly<{
  body: Buffer
  contentType: "image/webp"
}>

type ObjectReadSeam = Readonly<{
  authority: symbol
  objects: ReadonlyMap<string, InstalledObject>
}>

type GlobalWithObjectReadSeam = typeof globalThis & {
  [SLOT]?: ObjectReadSeam
}

function testProcessOwnsAuthority(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.APP_ENV === "test"
}

function objectKeyFor(input: PublicServiceMediaObjectReadKey): string {
  return `${input.storageProvider}:${input.objectKey}:${input.objectVersion}:${input.checksumDigest}`
}

/**
 * Installs deterministic object bytes for the public Service media delivery
 * route. There is no environment-variable or request-controlled activation path.
 */
export function installPublicServiceMediaObjectReadSeam(
  objects: Readonly<
    Record<
      string,
      Readonly<{ body?: Buffer; contentType?: "image/webp" }> | undefined
    >
  > = {}
): () => void {
  if (!testProcessOwnsAuthority()) {
    throw new Error(
      "Public Service media object-read authority requires APP_ENV=test"
    )
  }

  const scope = globalThis as GlobalWithObjectReadSeam
  if (scope[SLOT] !== undefined) {
    throw new Error("Public Service media object-read authority is already installed")
  }

  const table = new Map<string, InstalledObject>()
  for (const [key, value] of Object.entries(objects)) {
    table.set(key, {
      body: value?.body ?? PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES,
      contentType: "image/webp",
    })
  }

  const installed = Object.freeze({
    authority: AUTHORITY,
    objects: table,
  })
  scope[SLOT] = installed

  return () => {
    if (scope[SLOT] === installed) delete scope[SLOT]
  }
}

export function registerPublicServiceMediaObjectRead(
  key: PublicServiceMediaObjectReadKey,
  body: Buffer = PUBLIC_SERVICE_MEDIA_PROOF_WEBP_BYTES
): void {
  if (!testProcessOwnsAuthority()) return
  if (key.storageProvider !== "TEST_FAKE") return
  const slot = (globalThis as GlobalWithObjectReadSeam)[SLOT]
  if (slot?.authority !== AUTHORITY) return
  ;(slot.objects as Map<string, InstalledObject>).set(objectKeyFor(key), {
    body,
    contentType: "image/webp",
  })
}

export function resolvePublicServiceMediaObjectRead(
  key: PublicServiceMediaObjectReadKey
): PublicServiceMediaObjectReadResult | null {
  if (!testProcessOwnsAuthority()) return null
  if (key.storageProvider !== "TEST_FAKE") return null
  const slot = (globalThis as GlobalWithObjectReadSeam)[SLOT]
  if (slot?.authority !== AUTHORITY) return null
  const installed = slot.objects.get(objectKeyFor(key))
  if (!installed) return null
  if (
    createHash("sha256").update(installed.body).digest("hex") !==
    key.checksumDigest
  ) {
    return null
  }
  return Object.freeze({
    body: installed.body,
    contentType: installed.contentType,
    contentLength: installed.body.byteLength,
  })
}
