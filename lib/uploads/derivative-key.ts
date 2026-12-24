import { createHash, createHmac } from "node:crypto"

import { canonicalDigest, UPLOAD_DIGEST_DOMAINS } from "@/lib/uploads/canonical"
import type { UploadTargetVariant } from "@/lib/uploads/contracts"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
} from "@/lib/uploads/policy"

const TEST_FAKE_DERIVATIVE_KEY_SECRET = "test-fake-derivative-key-v1"

export type ServiceMediaDerivativeSlot = Readonly<{
  variant: UploadTargetVariant
  targetMaximumWidth: 480 | 960 | 1600
}>

type ServiceMediaDerivativeObjectIdentityInput = Readonly<{
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  transformParametersDigest: string
  variant: UploadTargetVariant
  targetMaximumWidth: 480 | 960 | 1600
  storageProvider: "TEST_FAKE" | "R2"
}>

function digestDerivativeObjectIdentityForStorage(
  input: ServiceMediaDerivativeObjectIdentityInput
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.IMMUTABLE_OBJECT_PROOF, 1, {
    domain: "SERVICE_MEDIA_DERIVATIVE_OBJECT_IDENTITY",
    storageProvider: input.storageProvider,
    sourceManifestDigest: input.sourceManifestDigest,
    sourceObjectVersion: input.sourceObjectVersion,
    sourceSha256: input.sourceSha256,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest: input.transformParametersDigest,
    variant: input.variant,
    targetMaximumWidth: input.targetMaximumWidth,
  })
}

export function digestServiceMediaDerivativeObjectIdentity(
  input: Omit<ServiceMediaDerivativeObjectIdentityInput, "storageProvider"> &
    Readonly<{ storageProvider: "TEST_FAKE" }>
): string {
  if (input.storageProvider !== "TEST_FAKE") {
    throw new TypeError("Invalid fake derivative storage authority")
  }
  return digestDerivativeObjectIdentityForStorage(input)
}

export function buildServiceMediaDerivativeObjectKey(
  input: Readonly<{
    objectIdentityDigest: string
  }>
): string {
  if (!/^[0-9a-f]{64}$/u.test(input.objectIdentityDigest)) {
    throw new TypeError("Invalid derivative object identity digest")
  }
  const opaqueKeyDigest = createHmac("sha256", TEST_FAKE_DERIVATIVE_KEY_SECRET)
    .update("service-media-derivative-key-v1\0", "utf8")
    .update(input.objectIdentityDigest, "utf8")
    .digest("hex")
  return `d/v1/${opaqueKeyDigest}`
}

export function digestServiceMediaR2DerivativeObjectIdentity(
  input: Omit<ServiceMediaDerivativeObjectIdentityInput, "storageProvider">
): string {
  return digestDerivativeObjectIdentityForStorage({
    ...input,
    storageProvider: "R2",
  })
}

export function buildServiceMediaR2DerivativeObjectKey(
  input: Readonly<{
    objectIdentityDigest: string
    hmacSecretBase64Url: string
  }>
): string {
  if (!/^[0-9a-f]{64}$/u.test(input.objectIdentityDigest)) {
    throw new TypeError("Invalid derivative object identity digest")
  }
  if (!/^[A-Za-z0-9_-]{43}$/u.test(input.hmacSecretBase64Url)) {
    throw new TypeError("Invalid derivative object key HMAC secret")
  }
  const keyMaterial = Buffer.from(input.hmacSecretBase64Url, "base64url")
  if (
    keyMaterial.length !== 32 ||
    keyMaterial.toString("base64url") !== input.hmacSecretBase64Url
  ) {
    throw new TypeError("Invalid derivative object key HMAC secret")
  }
  const opaqueKeyDigest = createHmac("sha256", keyMaterial)
    .update("service-media-r2-derivative-key-v1\0", "utf8")
    .update(input.objectIdentityDigest, "utf8")
    .digest("hex")
  return `d/v1/${opaqueKeyDigest}`
}

export function buildServiceMediaDerivativeObjectVersion(
  sha256: string
): string {
  if (!/^[0-9a-f]{64}$/u.test(sha256)) {
    throw new TypeError("Invalid derivative object version digest")
  }
  return `sha256-${sha256}`
}

export function digestDerivativeContentBinding(
  bytes: Buffer,
  transformParametersDigest: string
): string {
  return createHash("sha256")
    .update(
      canonicalDigest(UPLOAD_DIGEST_DOMAINS.IMMUTABLE_OBJECT_PROOF, 1, {
        transformParametersDigest,
        byteLength: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }),
      "utf8"
    )
    .digest("hex")
}
