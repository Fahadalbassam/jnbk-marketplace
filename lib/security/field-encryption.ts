import "server-only"

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto"

export type FieldEncryptionEnvelopeV1 = Readonly<{
  format: "jnbk-field-v1"
  keyVersion: 1
  iv: string
  ciphertext: string
  tag: string
}>

export const FIELD_PROTECTION_FAILURE_CODES = Object.freeze([
  "ENCRYPTION_CONFIGURATION_INVALID",
  "DECRYPTION_FAILED",
  "PII_ENVELOPE_INVALID",
  "FINGERPRINT_CONFIGURATION_INVALID",
] as const)

export type FieldProtectionFailureCode =
  (typeof FIELD_PROTECTION_FAILURE_CODES)[number]

export class FieldProtectionError extends Error {
  constructor(readonly code: FieldProtectionFailureCode) {
    super(code)
    this.name = "FieldProtectionError"
  }
}

export type FieldEncryptionContext = Readonly<{
  documentKind: string
  schemaVersion: number
  addressId: string
  ownerUserId: string
  purpose: string
  addressVersion: number
  fieldPurpose: string
}>

export type FingerprintContext = Readonly<{
  domain: string
  digestVersion: number
}>

const ENCRYPTION_KEY_ENV = "JNBK_FIELD_ENCRYPTION_KEY_V1"
const HMAC_KEY_ENV = "JNBK_FIELD_HMAC_KEY_V1"
const ENVELOPE_FORMAT = "jnbk-field-v1" as const
const KEY_VERSION = 1 as const
const IV_BYTES = 12
const TAG_BYTES = 16

function isTestRuntime(): boolean {
  return process.env.APP_ENV === "test" || process.env.NODE_ENV === "test"
}

function decodeKeyMaterial(
  envName: string,
  failureCode: Extract<
    FieldProtectionFailureCode,
    "ENCRYPTION_CONFIGURATION_INVALID" | "FINGERPRINT_CONFIGURATION_INVALID"
  >
): Buffer {
  const encoded = process.env[envName]
  if (!encoded) {
    if (isTestRuntime()) {
      return createHmac("sha256", `jnbk-test-${envName}`).digest()
    }
    throw new FieldProtectionError(failureCode)
  }

  const key = Buffer.from(encoded, "base64")
  const normalizedInput = encoded.replace(/=+$/u, "")
  const normalizedDecoded = key.toString("base64").replace(/=+$/u, "")
  if (key.length !== 32 || normalizedInput !== normalizedDecoded) {
    throw new FieldProtectionError(failureCode)
  }
  return key
}

function encryptionKey(): Buffer {
  return decodeKeyMaterial(
    ENCRYPTION_KEY_ENV,
    "ENCRYPTION_CONFIGURATION_INVALID"
  )
}

function hmacKey(): Buffer {
  return decodeKeyMaterial(HMAC_KEY_ENV, "FINGERPRINT_CONFIGURATION_INVALID")
}

function aadForEnvelope(
  envelope: Pick<FieldEncryptionEnvelopeV1, "format" | "keyVersion">
): Buffer {
  return Buffer.from(`${envelope.format}:${envelope.keyVersion}`, "utf8")
}

function contextualAad(
  envelope: Pick<FieldEncryptionEnvelopeV1, "format" | "keyVersion">,
  context: FieldEncryptionContext
): Buffer {
  return Buffer.from(
    JSON.stringify([
      envelope.format,
      envelope.keyVersion,
      context.documentKind,
      context.schemaVersion,
      context.addressId,
      context.ownerUserId,
      context.purpose,
      context.addressVersion,
      context.fieldPurpose,
    ]),
    "utf8"
  )
}

function assertContext(context: FieldEncryptionContext): void {
  if (
    !context.documentKind ||
    !Number.isSafeInteger(context.schemaVersion) ||
    context.schemaVersion < 1 ||
    !context.addressId ||
    !context.ownerUserId ||
    !context.purpose ||
    !Number.isSafeInteger(context.addressVersion) ||
    context.addressVersion < 1 ||
    !context.fieldPurpose
  ) {
    throw new FieldProtectionError("PII_ENVELOPE_INVALID")
  }
}

function isCanonicalBase64(value: unknown, expectedBytes?: number): boolean {
  if (typeof value !== "string" || value.length === 0) return false
  try {
    const decoded = Buffer.from(value, "base64")
    return (
      (expectedBytes === undefined || decoded.length === expectedBytes) &&
      decoded.toString("base64").replace(/=+$/u, "") ===
        value.replace(/=+$/u, "")
    )
  } catch {
    return false
  }
}

function assertEnvelope(envelope: FieldEncryptionEnvelopeV1): void {
  if (
    typeof envelope !== "object" ||
    envelope === null ||
    envelope.format !== ENVELOPE_FORMAT ||
    envelope.keyVersion !== KEY_VERSION ||
    !isCanonicalBase64(envelope.iv, IV_BYTES) ||
    !isCanonicalBase64(envelope.tag, TAG_BYTES) ||
    !isCanonicalBase64(envelope.ciphertext)
  ) {
    throw new FieldProtectionError("PII_ENVELOPE_INVALID")
  }
}

export function encryptFieldValue(
  plaintext: string
): FieldEncryptionEnvelopeV1 {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv, {
    authTagLength: TAG_BYTES,
  })
  const envelopeHeader = {
    format: ENVELOPE_FORMAT,
    keyVersion: KEY_VERSION,
  } as const
  cipher.setAAD(aadForEnvelope(envelopeHeader))
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()

  return Object.freeze({
    format: ENVELOPE_FORMAT,
    keyVersion: KEY_VERSION,
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: tag.toString("base64"),
  })
}

export function decryptFieldValue(envelope: FieldEncryptionEnvelopeV1): string {
  if (
    envelope.format !== ENVELOPE_FORMAT ||
    envelope.keyVersion !== KEY_VERSION
  ) {
    throw new Error("Unsupported field encryption envelope")
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(envelope.iv, "base64"),
    { authTagLength: TAG_BYTES }
  )
  decipher.setAAD(aadForEnvelope(envelope))
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"))

  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final(),
  ])

  return plaintext.toString("utf8")
}

export function fingerprintFieldValue(value: string): string {
  return createHmac("sha256", hmacKey()).update(value, "utf8").digest("hex")
}

export function encryptFieldValueWithContext(
  plaintext: string,
  context: FieldEncryptionContext
): FieldEncryptionEnvelopeV1 {
  assertContext(context)
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv, {
    authTagLength: TAG_BYTES,
  })
  const envelopeHeader = {
    format: ENVELOPE_FORMAT,
    keyVersion: KEY_VERSION,
  } as const
  cipher.setAAD(contextualAad(envelopeHeader, context))
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()

  return Object.freeze({
    format: ENVELOPE_FORMAT,
    keyVersion: KEY_VERSION,
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: tag.toString("base64"),
  })
}

export function decryptFieldValueWithContext(
  envelope: FieldEncryptionEnvelopeV1,
  context: FieldEncryptionContext
): string {
  assertContext(context)
  assertEnvelope(envelope)

  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      Buffer.from(envelope.iv, "base64"),
      { authTagLength: TAG_BYTES }
    )
    decipher.setAAD(contextualAad(envelope, context))
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"))
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8")
  } catch (error) {
    if (
      error instanceof FieldProtectionError &&
      error.code === "ENCRYPTION_CONFIGURATION_INVALID"
    ) {
      throw error
    }
    throw new FieldProtectionError("DECRYPTION_FAILED")
  }
}

export function fingerprintFieldValueWithContext(
  value: string,
  context: FingerprintContext
): string {
  if (
    !context.domain ||
    !Number.isSafeInteger(context.digestVersion) ||
    context.digestVersion < 1
  ) {
    throw new FieldProtectionError("FINGERPRINT_CONFIGURATION_INVALID")
  }

  return createHmac("sha256", hmacKey())
    .update(
      JSON.stringify([context.domain, context.digestVersion, value]),
      "utf8"
    )
    .digest("hex")
}

export function resetFieldEncryptionKeysForTests(): void {
  void isTestRuntime
}
