import { createHash } from "node:crypto"
import { runInNewContext } from "node:vm"
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3"
import { describe, expect, it } from "vitest"

import {
  buildServiceMediaR2DerivativeObjectKey,
  digestServiceMediaR2DerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"
import {
  buildImmutableObjectProofFromR2Receipt,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  digestVariantTransformAuthority,
  type UploadTargetObjectManifestV2,
} from "@/lib/uploads/governance-work"
import {
  buildServiceMediaProductionTargetManifestV2,
  buildServiceMediaProductionTargetSetV2,
} from "@/lib/uploads/manifest"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"
import {
  buildDerivativeContentMd5Base64,
  createServiceMediaR2DerivativeStore,
  createServiceMediaR2SourceReader,
  isLocallyAuthorizedR2DerivativeTargetV1,
  type AuthorizedR2DerivativeTargetV1,
  type CanonicalR2DerivativeSourceV1,
  type ExactPrivateSourceAuthority,
  type ExactR2DerivativeIdentity,
  type ExactR2DerivativeSlot,
  type ServiceMediaR2AuthorizedWriteInputV1,
  type S3ClientLike,
} from "@/lib/uploads/storage/r2-service-media"

const HMAC_SECRET = Buffer.alloc(32, 4).toString("base64url")
const NOW = new Date("2026-08-31T00:00:00.000Z")
const DECODER_FINGERPRINT = "d".repeat(64)
const DERIVATIVE_SOURCE: CanonicalR2DerivativeSourceV1 = Object.freeze({
  sourceManifestDigest: "a".repeat(64),
  sourceObjectVersion: "sha256-" + "b".repeat(64),
  sourceSha256: "b".repeat(64),
})
const EXACT_DERIVATIVE_SLOTS = Object.freeze([
  Object.freeze({
    technicalVariant: "THUMBNAIL" as const,
    targetMaximumWidth: 480 as const,
  }),
  Object.freeze({
    technicalVariant: "PREVIEW" as const,
    targetMaximumWidth: 960 as const,
  }),
  Object.freeze({
    technicalVariant: "PRIMARY" as const,
    targetMaximumWidth: 1600 as const,
  }),
])

type StoreRecord = {
  body: Uint8Array
  etag: string
  metadata: Record<string, string>
  contentType: string
}

type FakeControls = Readonly<{
  putError?: unknown
  persistBeforePutError?: boolean
  persistedPutRecord?: (record: StoreRecord) => StoreRecord
  headErrors?: ReadonlyMap<number, unknown>
  getErrors?: ReadonlyMap<number, unknown>
  headResponse?: (
    response: Record<string, unknown>,
    call: number
  ) => Record<string, unknown>
  getResponse?: (
    response: Record<string, unknown>,
    call: number
  ) => Record<string, unknown>
  bodyFactory?: (record: StoreRecord) => unknown
}>

function s3Error(name: string, status: number): Error {
  const error = new Error("provider-sentinel")
  error.name = name
  ;(error as Error & { $metadata: { httpStatusCode: number } }).$metadata = {
    httpStatusCode: status,
  }
  return error
}

function defaultBody(bytes: Uint8Array): unknown {
  const owned = Uint8Array.from(bytes)
  return {
    async *[Symbol.asyncIterator]() {
      yield owned
    },
    destroy() {},
  }
}

function fakeS3(
  initial: Record<string, StoreRecord> = {},
  controls: FakeControls = {}
): Readonly<{
  client: S3ClientLike
  commands: Array<HeadObjectCommand | GetObjectCommand | PutObjectCommand>
}> {
  const objects = new Map(Object.entries(initial))
  const commands: Array<
    HeadObjectCommand | GetObjectCommand | PutObjectCommand
  > = []
  let headCalls = 0
  let getCalls = 0

  const persistPut = (command: PutObjectCommand) => {
    const body = command.input.Body
    if (!(body instanceof Uint8Array)) throw new Error("unexpected body")
    const record: StoreRecord = {
      body: Uint8Array.from(body),
      etag: "new-etag-1",
      metadata: { ...(command.input.Metadata ?? {}) },
      contentType: command.input.ContentType ?? "application/octet-stream",
    }
    objects.set(
      command.input.Key!,
      controls.persistedPutRecord?.(record) ?? record
    )
  }

  const client: S3ClientLike = {
    async send(command) {
      commands.push(command)
      if (command instanceof HeadObjectCommand) {
        headCalls += 1
        const configuredError = controls.headErrors?.get(headCalls)
        if (configuredError) throw configuredError
        const record = objects.get(command.input.Key!)
        if (!record) throw s3Error("NoSuchKey", 404)
        if (
          command.input.IfMatch &&
          command.input.IfMatch !== `"${record.etag}"`
        ) {
          throw s3Error("PreconditionFailed", 412)
        }
        const response: Record<string, unknown> = {
          $metadata: { httpStatusCode: 200 },
          ETag: `"${record.etag}"`,
          ContentLength: record.body.byteLength,
          ContentType: record.contentType,
          Metadata: { ...record.metadata },
        }
        return controls.headResponse?.(response, headCalls) ?? response
      }
      if (command instanceof GetObjectCommand) {
        getCalls += 1
        const configuredError = controls.getErrors?.get(getCalls)
        if (configuredError) throw configuredError
        const record = objects.get(command.input.Key!)
        if (!record) throw s3Error("NoSuchKey", 404)
        if (
          command.input.IfMatch &&
          command.input.IfMatch !== `"${record.etag}"`
        ) {
          throw s3Error("PreconditionFailed", 412)
        }
        const response: Record<string, unknown> = {
          $metadata: { httpStatusCode: 200 },
          ETag: `"${record.etag}"`,
          ContentLength: record.body.byteLength,
          ContentType: record.contentType,
          Metadata: { ...record.metadata },
          Body: controls.bodyFactory?.(record) ?? defaultBody(record.body),
        }
        return controls.getResponse?.(response, getCalls) ?? response
      }
      if (command instanceof PutObjectCommand) {
        if (controls.putError) {
          if (controls.persistBeforePutError) persistPut(command)
          throw controls.putError
        }
        if (
          command.input.IfNoneMatch === "*" &&
          objects.has(command.input.Key!)
        ) {
          throw s3Error("PreconditionFailed", 412)
        }
        persistPut(command)
        return {
          $metadata: { httpStatusCode: 200 },
          ETag: '"new-etag-1"',
        }
      }
      throw new Error("Unsupported command")
    },
  }
  return { client, commands }
}

function sourceAuthority(bytes: Uint8Array): ExactPrivateSourceAuthority {
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  return Object.freeze({
    storageProvider: "R2",
    logicalBucketCode: "quarantine",
    objectKey: `p3.service-media.source.${"e".repeat(64)}`,
    sourceManifestDigest: "a".repeat(64),
    applicationObjectVersion: `sha256-${sha256}`,
    expectedSha256: sha256,
    expectedSizeBytes: bytes.byteLength,
    expectedContentType: "image/webp",
  })
}

function sourceRecord(
  authority: ExactPrivateSourceAuthority,
  bytes: Uint8Array
): StoreRecord {
  return {
    body: Uint8Array.from(bytes),
    etag: "source-etag",
    contentType: authority.expectedContentType,
    metadata: {
      "jnbk-schema": "service-media-source-v1",
      "jnbk-object-version": authority.applicationObjectVersion,
      "jnbk-sha256": authority.expectedSha256,
    },
  }
}

function derivativeIdentity(bytes: Uint8Array): ExactR2DerivativeIdentity {
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const sourceManifestDigest = "a".repeat(64)
  const sourceObjectVersion = "sha256-" + "b".repeat(64)
  const sourceSha256 = "b".repeat(64)
  const transformParametersDigest = "c".repeat(64)
  const objectIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
    sourceManifestDigest,
    sourceObjectVersion,
    sourceSha256,
    transformParametersDigest,
    variant: "THUMBNAIL",
    targetMaximumWidth: 480,
  })
  const objectKey = buildServiceMediaR2DerivativeObjectKey({
    objectIdentityDigest,
    hmacSecretBase64Url: HMAC_SECRET,
  })
  const variantTransformAuthorityDigest = digestVariantTransformAuthority({
    sourceManifestDigest,
    sourceObjectVersion,
    sourceSha256,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest,
    technicalVariant: "THUMBNAIL",
    targetMaximumWidth: 480,
    relationshipType: "THUMBNAIL_DERIVATIVE",
  })
  return Object.freeze({
    storageProvider: "R2",
    logicalBucketCode: "public_derivative",
    objectKey,
    objectIdentityDigest,
    applicationObjectVersion: `sha256-${sha256}`,
    expectedSizeBytes: bytes.byteLength,
    expectedSha256: sha256,
    expectedContentType: "image/webp",
    sourceManifestDigest,
    sourceObjectVersion,
    sourceSha256,
    transformParametersDigest,
    variantTransformAuthorityDigest,
    technicalVariant: "THUMBNAIL",
    targetMaximumWidth: 480,
  })
}

function derivativeRecord(
  identity: ExactR2DerivativeIdentity,
  bytes: Uint8Array
): StoreRecord {
  return {
    body: Uint8Array.from(bytes),
    etag: "derivative-etag",
    contentType: "image/webp",
    metadata: {
      "jnbk-schema": "service-media-derivative-v1",
      "jnbk-object-version": identity.applicationObjectVersion,
      "jnbk-sha256": identity.expectedSha256,
      "jnbk-object-identity": identity.objectIdentityDigest,
      "jnbk-source-manifest": identity.sourceManifestDigest,
      "jnbk-transform-parameters": identity.transformParametersDigest,
      "jnbk-variant-authority": identity.variantTransformAuthorityDigest,
      "jnbk-technical-variant": identity.technicalVariant,
      "jnbk-target-width": String(identity.targetMaximumWidth),
    },
  }
}

function derivativeStore(
  client: S3ClientLike,
  now: () => Date = () => NOW
) {
  return createServiceMediaR2DerivativeStore({
    bucket: "derivative-bucket",
    client,
    hmacSecretBase64Url: HMAC_SECRET,
    now,
  })
}

function authorizedWriteInput(
  bytes: Uint8Array,
  slot: ExactR2DerivativeSlot
): ServiceMediaR2AuthorizedWriteInputV1 {
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    slot.technicalVariant,
    {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: DECODER_FINGERPRINT,
    }
  )
  return Object.freeze({
    source: DERIVATIVE_SOURCE,
    decoderFingerprintDigest: DECODER_FINGERPRINT,
    transformParametersDigest,
    variantTransformAuthorityDigest: digestVariantTransformAuthority({
      sourceManifestDigest: DERIVATIVE_SOURCE.sourceManifestDigest,
      sourceObjectVersion: DERIVATIVE_SOURCE.sourceObjectVersion,
      sourceSha256: DERIVATIVE_SOURCE.sourceSha256,
      transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
      transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
      transformParametersDigest,
      technicalVariant: slot.technicalVariant,
      targetMaximumWidth: slot.targetMaximumWidth,
      relationshipType:
        slot.technicalVariant === "THUMBNAIL"
          ? "THUMBNAIL_DERIVATIVE"
          : "SANITIZED_DERIVATIVE",
    }),
    slot,
    bytes,
  })
}

function expectFailureCode(
  result: { kind: string; failure?: { failureCode: string } },
  code: string
) {
  expect(result.kind).toBe("FAILED")
  if (result.kind === "FAILED") expect(result.failure?.failureCode).toBe(code)
}

describe("r2 service media adapters", () => {
  it("reads source with HEAD plus conditional bounded GET and full fact proof", async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const authority = sourceAuthority(bytes)
    const crossRealmBytes = runInNewContext(
      "new Uint8Array([1, 2, 3, 4])"
    ) as Uint8Array
    expect(crossRealmBytes).not.toBeInstanceOf(Uint8Array)
    const fake = fakeS3(
      { [authority.objectKey]: sourceRecord(authority, bytes) },
      {
        bodyFactory: () => ({
          async *[Symbol.asyncIterator]() {
            yield crossRealmBytes
          },
          destroy() {},
        }),
      }
    )
    const result = await createServiceMediaR2SourceReader({
      bucket: "quarantine-bucket",
      client: fake.client,
      now: () => NOW,
    }).readPrivate(authority, new AbortController().signal)

    expect(result.kind).toBe("VERIFIED")
    expect(fake.commands).toHaveLength(2)
    expect(fake.commands[0]).toBeInstanceOf(HeadObjectCommand)
    expect((fake.commands[1] as GetObjectCommand).input.IfMatch).toBe(
      '"source-etag"'
    )
    if (result.kind === "VERIFIED") {
      expect(result.source.bytes).toEqual(bytes)
      expect(result.source.verifiedAt).not.toBe(NOW)
    }
  })

  it("maps source absence before or after HEAD to the terminal missing tuple", async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const authority = sourceAuthority(bytes)
    const absent = fakeS3()
    const disappears = fakeS3(
      { [authority.objectKey]: sourceRecord(authority, bytes) },
      { getErrors: new Map([[1, s3Error("NoSuchKey", 404)]]) }
    )
    for (const client of [absent.client, disappears.client]) {
      const result = await createServiceMediaR2SourceReader({
        bucket: "quarantine-bucket",
        client,
        now: () => NOW,
      }).readPrivate(authority, new AbortController().signal)
      expectFailureCode(result, "R2_SOURCE_MISSING")
      if (result.kind === "FAILED") {
        expect(result.failure).toEqual({
          normalizedFailure: "INTEGRITY_MISMATCH",
          failureClass: "INTEGRITY_MISMATCH",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
          failureCode: "R2_SOURCE_MISSING",
        })
      }
    }
  })

  it.each([
    {
      label: "412",
      error: s3Error("PreconditionFailed", 412),
      code: "R2_SOURCE_ETAG_RACE",
    },
    {
      label: "auth",
      error: s3Error("AccessDenied", 403),
      code: "R2_SOURCE_AUTH_FAILURE",
    },
    {
      label: "missing bucket",
      error: s3Error("NoSuchBucket", 404),
      code: "R2_SOURCE_NO_SUCH_BUCKET",
    },
  ])(
    "maps SOURCE_GET $label without collapsing its phase",
    async ({ error, code }) => {
      const bytes = Uint8Array.from([1, 2, 3, 4])
      const authority = sourceAuthority(bytes)
      const fake = fakeS3(
        { [authority.objectKey]: sourceRecord(authority, bytes) },
        { getErrors: new Map([[1, error]]) }
      )
      const result = await createServiceMediaR2SourceReader({
        bucket: "quarantine-bucket",
        client: fake.client,
        now: () => NOW,
      }).readPrivate(authority, new AbortController().signal)
      expectFailureCode(result, code)
    }
  )

  it("rejects source GET metadata drift even when HEAD was exact", async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const authority = sourceAuthority(bytes)
    const fake = fakeS3(
      { [authority.objectKey]: sourceRecord(authority, bytes) },
      {
        getResponse: (response) => ({
          ...response,
          Metadata: {
            ...(response.Metadata as Record<string, string>),
            unexpected: "field",
          },
        }),
      }
    )
    const result = await createServiceMediaR2SourceReader({
      bucket: "quarantine-bucket",
      client: fake.client,
      now: () => NOW,
    }).readPrivate(authority, new AbortController().signal)
    expectFailureCode(result, "R2_SOURCE_METADATA_MISMATCH")
  })

  it("stops at expected plus one byte and cannot hang on hostile cancellation", async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const authority = sourceAuthority(bytes)
    let reads = 0
    let cancelCalled = false
    let released = false
    const fake = fakeS3(
      { [authority.objectKey]: sourceRecord(authority, bytes) },
      {
        bodyFactory: () => ({
          getReader: () => ({
            async read() {
              reads += 1
              return reads === 1
                ? { done: false, value: Uint8Array.from([1, 2, 3, 4, 5]) }
                : { done: false, value: Uint8Array.of(6) }
            },
            cancel() {
              cancelCalled = true
              return new Promise<void>(() => undefined)
            },
            releaseLock() {
              released = true
            },
          }),
        }),
      }
    )
    const result = await createServiceMediaR2SourceReader({
      bucket: "quarantine-bucket",
      client: fake.client,
      now: () => NOW,
    }).readPrivate(authority, new AbortController().signal)
    expectFailureCode(result, "R2_SOURCE_OVERFLOW")
    expect(reads).toBe(1)
    expect(cancelCalled).toBe(true)
    expect(released).toBe(true)
  })

  it("distinguishes caller cancellation from a local source timeout", async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const authority = sourceAuthority(bytes)
    const neverClient: S3ClientLike = {
      send: () => new Promise(() => undefined),
    }
    const reader = createServiceMediaR2SourceReader({
      bucket: "quarantine-bucket",
      client: neverClient,
      now: () => NOW,
      headTimeoutMs: 5,
    })
    const timeout = await reader.headPrivate(
      authority,
      new AbortController().signal
    )
    expectFailureCode(timeout, "R2_SOURCE_TIMEOUT")
    const controller = new AbortController()
    controller.abort()
    await expect(
      reader.headPrivate(authority, controller.signal)
    ).resolves.toEqual({
      kind: "CALLER_CANCELLED",
    })
  })

  it.each([
    {
      label: "auth",
      error: s3Error("AccessDenied", 403),
      code: "R2_SOURCE_AUTH_FAILURE",
      disposition: "IMMEDIATE_DEPENDENCY_BLOCK",
    },
    {
      label: "missing bucket",
      error: s3Error("NoSuchBucket", 404),
      code: "R2_SOURCE_NO_SUCH_BUCKET",
      disposition: "IMMEDIATE_DEPENDENCY_BLOCK",
    },
    {
      label: "rate limit",
      error: s3Error("TooManyRequests", 429),
      code: "R2_SOURCE_RATE_LIMITED",
      disposition: "RETRYABLE_TO_MAX_FIVE",
    },
    {
      label: "provider 5xx",
      error: s3Error("ServiceUnavailable", 503),
      code: "R2_SOURCE_INTERNAL_FAILURE",
      disposition: "RETRYABLE_TO_MAX_FIVE",
    },
    {
      label: "network",
      error: Object.assign(new Error("network-sentinel"), {
        code: "ECONNRESET",
      }),
      code: "R2_SOURCE_NETWORK_UNAVAILABLE",
      disposition: "RETRYABLE_TO_MAX_FIVE",
    },
  ])(
    "maps source $label to its closed tuple",
    async ({ error, code, disposition }) => {
      const bytes = Uint8Array.from([1, 2, 3, 4])
      const authority = sourceAuthority(bytes)
      const fake = fakeS3(
        { [authority.objectKey]: sourceRecord(authority, bytes) },
        { headErrors: new Map([[1, error]]) }
      )
      const result = await createServiceMediaR2SourceReader({
        bucket: "quarantine-bucket",
        client: fake.client,
        now: () => NOW,
      }).headPrivate(authority, new AbortController().signal)
      expectFailureCode(result, code)
      if (result.kind === "FAILED") {
        expect(result.failure).toMatchObject({
          normalizedFailure: "SOURCE_READ_FAILURE",
          failureClass: "R2_FAILURE",
          failureDisposition: disposition,
        })
      }
    }
  )

  it("maps source truncation, size, content type, and SHA drift exactly", async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4])
    const authority = sourceAuthority(bytes)
    const cases: Array<
      Readonly<{
        code: string
        fake: ReturnType<typeof fakeS3>
      }>
    > = [
      {
        code: "R2_SOURCE_PREMATURE_EOF",
        fake: fakeS3(
          { [authority.objectKey]: sourceRecord(authority, bytes) },
          {
            bodyFactory: () => defaultBody(bytes.subarray(0, bytes.length - 1)),
          }
        ),
      },
      {
        code: "R2_SOURCE_SIZE_MISMATCH",
        fake: fakeS3(
          { [authority.objectKey]: sourceRecord(authority, bytes) },
          {
            headResponse: (response) => ({
              ...response,
              ContentLength: bytes.byteLength + 1,
            }),
          }
        ),
      },
      {
        code: "R2_SOURCE_CONTENT_TYPE_MISMATCH",
        fake: fakeS3(
          { [authority.objectKey]: sourceRecord(authority, bytes) },
          {
            headResponse: (response) => ({
              ...response,
              ContentType: "image/png",
            }),
          }
        ),
      },
      {
        code: "R2_SOURCE_SHA256_MISMATCH",
        fake: fakeS3({
          [authority.objectKey]: sourceRecord(
            authority,
            Uint8Array.from([4, 3, 2, 1])
          ),
        }),
      },
    ]

    for (const testCase of cases) {
      const result = await createServiceMediaR2SourceReader({
        bucket: "quarantine-bucket",
        client: testCase.fake.client,
        now: () => NOW,
      }).readPrivate(authority, new AbortController().signal)
      expectFailureCode(result, testCase.code)
    }
  })

  it("creates conditionally and proves HEAD, full GET, and final HEAD facts", async () => {
    const bytes = Uint8Array.from([9, 9, 9, 9, 9])
    const identity = derivativeIdentity(bytes)
    const fake = fakeS3()
    const put = await derivativeStore(fake.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )

    expect(put.kind).toBe("VERIFIED")
    expect(fake.commands.map((command) => command.constructor)).toEqual([
      PutObjectCommand,
      HeadObjectCommand,
      GetObjectCommand,
      HeadObjectCommand,
    ])
    const putCommand = fake.commands[0] as PutObjectCommand
    expect(putCommand.input.IfNoneMatch).toBe("*")
    expect(putCommand.input.ContentMD5).toBe(
      buildDerivativeContentMd5Base64(bytes)
    )
    expect((fake.commands[2] as GetObjectCommand).input.IfMatch).toBe(
      '"new-etag-1"'
    )
    expect((fake.commands[3] as HeadObjectCommand).input.IfMatch).toBe(
      '"new-etag-1"'
    )
    if (put.kind === "VERIFIED") {
      expect(put.outcome).toBe("CREATED_PROVEN")
      const proof = buildImmutableObjectProofFromR2Receipt(
        put.receipt,
        HMAC_SECRET
      )
      expect(proof?.storageProvider).toBe("R2")
      expect(proof?.conditionalCreate).toBe(true)
      expect(proof?.postWriteReadVerified).toBe(true)
    }
  })

  it("adopts an exact pre-existing object after 412", async () => {
    const bytes = Uint8Array.from([7, 7, 7])
    const identity = derivativeIdentity(bytes)
    const fake = fakeS3({
      [identity.objectKey]: derivativeRecord(identity, bytes),
    })
    const result = await derivativeStore(fake.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )
    expect(result.kind).toBe("VERIFIED")
    if (result.kind === "VERIFIED") {
      expect(result.outcome).toBe("EXISTING_EXACT_PROVEN")
    }
  })

  it("maps only complete 412 contradictions to immutable conflict", async () => {
    const bytes = Uint8Array.from([7, 7, 7])
    const identity = derivativeIdentity(bytes)
    const conflictRecord = derivativeRecord(identity, bytes)
    conflictRecord.metadata["jnbk-source-manifest"] = "f".repeat(64)
    const conflict = fakeS3({ [identity.objectKey]: conflictRecord })
    const result = await derivativeStore(conflict.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )
    expectFailureCode(result, "R2_IMMUTABLE_CONFLICT")

    const unavailable = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      { headErrors: new Map([[1, s3Error("AccessDenied", 403)]]) }
    )
    const blocked = await derivativeStore(unavailable.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )
    expectFailureCode(blocked, "R2_VERIFY_AUTH_FAILURE")
  })

  it("reconciles defensive 409 as ambiguous and never repeats PUT", async () => {
    const bytes = Uint8Array.from([4, 4, 4])
    const identity = derivativeIdentity(bytes)
    const fake = fakeS3(
      {},
      {
        putError: s3Error("ConditionalRequestConflict", 409),
        persistBeforePutError: true,
      }
    )
    const result = await derivativeStore(fake.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )
    expect(result.kind).toBe("VERIFIED")
    if (result.kind === "VERIFIED") {
      expect(result.outcome).toBe("AMBIGUOUS_WRITE_RECONCILED_EXACT")
    }
    expect(
      fake.commands.filter((command) => command instanceof PutObjectCommand)
    ).toHaveLength(1)
  })

  it("reconciles timeout writes to exact proof or preserves a proven conflict", async () => {
    const bytes = Uint8Array.from([4, 4, 4])
    const identity = derivativeIdentity(bytes)
    const exact = fakeS3(
      {},
      {
        putError: s3Error("TimeoutError", 408),
        persistBeforePutError: true,
      }
    )
    const exactResult = await derivativeStore(exact.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )
    expect(exactResult.kind).toBe("VERIFIED")
    if (exactResult.kind === "VERIFIED") {
      expect(exactResult.outcome).toBe("AMBIGUOUS_WRITE_RECONCILED_EXACT")
    }

    const conflict = fakeS3(
      {},
      {
        putError: s3Error("TimeoutError", 408),
        persistBeforePutError: true,
        persistedPutRecord: (record) => ({
          ...record,
          metadata: {
            ...record.metadata,
            "jnbk-source-manifest": "f".repeat(64),
          },
        }),
      }
    )
    const conflictResult = await derivativeStore(conflict.client).putImmutable(
      {
        identity,
        bytes,
        contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
      },
      new AbortController().signal
    )
    expectFailureCode(conflictResult, "R2_DERIVATIVE_METADATA_MISMATCH")
  })

  it("reports not observed when an ambiguous PUT leaves no object", async () => {
    const bytes = Uint8Array.from([4, 4, 4])
    const identity = derivativeIdentity(bytes)
    for (const error of [
      s3Error("ServiceUnavailable", 503),
      s3Error("TimeoutError", 408),
    ]) {
      const fake = fakeS3({}, { putError: error })
      const result = await derivativeStore(fake.client).putImmutable(
        {
          identity,
          bytes,
          contentMd5Base64: buildDerivativeContentMd5Base64(bytes),
        },
        new AbortController().signal
      )
      expectFailureCode(result, "R2_WRITE_NOT_OBSERVED")
      expect(
        fake.commands.filter((command) => command instanceof PutObjectCommand)
      ).toHaveLength(1)
    }
  })

  it("treats derivative disappearance during GET or final HEAD as an ETag race", async () => {
    const bytes = Uint8Array.from([3, 3, 3])
    const identity = derivativeIdentity(bytes)
    const getMissing = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      { getErrors: new Map([[1, s3Error("NoSuchKey", 404)]]) }
    )
    const finalMissing = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      { headErrors: new Map([[2, s3Error("NoSuchKey", 404)]]) }
    )
    const getPrecondition = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      { getErrors: new Map([[1, s3Error("PreconditionFailed", 412)]]) }
    )
    const finalPrecondition = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      { headErrors: new Map([[2, s3Error("PreconditionFailed", 412)]]) }
    )
    for (const client of [
      getMissing.client,
      finalMissing.client,
      getPrecondition.client,
      finalPrecondition.client,
    ]) {
      const result = await derivativeStore(client).verifyImmutable(
        identity,
        new AbortController().signal
      )
      expectFailureCode(result, "R2_DERIVATIVE_ETAG_RACE")
    }
  })

  it("requires exact GET and final-HEAD facts, not merely a matching ETag", async () => {
    const bytes = Uint8Array.from([3, 3, 3])
    const identity = derivativeIdentity(bytes)
    const getTypeDrift = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      {
        getResponse: (response) => ({
          ...response,
          ContentType: "application/octet-stream",
        }),
      }
    )
    const finalMetadataDrift = fakeS3(
      { [identity.objectKey]: derivativeRecord(identity, bytes) },
      {
        headResponse: (response, call) =>
          call === 2
            ? {
                ...response,
                Metadata: {
                  ...(response.Metadata as Record<string, string>),
                  unexpected: "field",
                },
              }
            : response,
      }
    )
    const getResult = await derivativeStore(
      getTypeDrift.client
    ).verifyImmutable(identity, new AbortController().signal)
    expectFailureCode(getResult, "R2_DERIVATIVE_CONTENT_TYPE_MISMATCH")
    const finalResult = await derivativeStore(
      finalMetadataDrift.client
    ).verifyImmutable(identity, new AbortController().signal)
    expectFailureCode(finalResult, "R2_DERIVATIVE_METADATA_MISMATCH")
  })

  it("detects derivative size and full-body hash drift", async () => {
    const bytes = Uint8Array.from([3, 3, 3])
    const identity = derivativeIdentity(bytes)
    const cases = [
      {
        code: "R2_DERIVATIVE_SIZE_MISMATCH",
        client: fakeS3({
          [identity.objectKey]: derivativeRecord(
            identity,
            Uint8Array.from([3, 3, 3, 3])
          ),
        }).client,
      },
      {
        code: "R2_DERIVATIVE_SHA256_MISMATCH",
        client: fakeS3({
          [identity.objectKey]: derivativeRecord(
            identity,
            Uint8Array.from([3, 3, 4])
          ),
        }).client,
      },
    ]
    for (const testCase of cases) {
      const result = await derivativeStore(testCase.client).verifyImmutable(
        identity,
        new AbortController().signal
      )
      expectFailureCode(result, testCase.code)
    }
  })

  it("rejects wrong HMAC, object identity, and hybrid slot before network", async () => {
    const bytes = Uint8Array.from([8, 8, 8])
    const identity = derivativeIdentity(bytes)
    const cases: Array<
      Readonly<{
        identity: ExactR2DerivativeIdentity
        hmac: string
      }>
    > = [
      {
        identity,
        hmac: Buffer.alloc(32, 5).toString("base64url"),
      },
      {
        identity: {
          ...identity,
          objectIdentityDigest: "f".repeat(64),
        },
        hmac: HMAC_SECRET,
      },
      {
        identity: {
          ...identity,
          technicalVariant: "PREVIEW",
          targetMaximumWidth: 480,
        } as unknown as ExactR2DerivativeIdentity,
        hmac: HMAC_SECRET,
      },
    ]
    for (const testCase of cases) {
      const fake = fakeS3()
      const store = createServiceMediaR2DerivativeStore({
        bucket: "derivative-bucket",
        client: fake.client,
        hmacSecretBase64Url: testCase.hmac,
        now: () => NOW,
      })
      const result = await store.verifyImmutable(
        testCase.identity,
        new AbortController().signal
      )
      expectFailureCode(result, "R2_DERIVATIVE_IDENTITY_MISMATCH")
      expect(fake.commands).toHaveLength(0)
    }
  })

  it("rejects forged variant authority before network access", async () => {
    const bytes = Uint8Array.from([8, 8, 8])
    const identity = derivativeIdentity(bytes)
    const fake = fakeS3()
    const forged = {
      ...identity,
      variantTransformAuthorityDigest: "f".repeat(64),
    } as ExactR2DerivativeIdentity
    const result = await derivativeStore(fake.client).verifyImmutable(
      forged,
      new AbortController().signal
    )
    expectFailureCode(result, "R2_DERIVATIVE_IDENTITY_MISMATCH")
    expect(fake.commands).toHaveLength(0)
  })

  it("owns identity, HMAC, proof, and durable authority in the high-level write", async () => {
    const bytes = Uint8Array.from([3, 1, 4, 1, 5])
    const fake = fakeS3()
    const result = await derivativeStore(fake.client).putAuthorizedDerivative(
      authorizedWriteInput(bytes, EXACT_DERIVATIVE_SLOTS[0]!),
      new AbortController().signal
    )

    expect(result.kind).toBe("PROVEN")
    expect(fake.commands.map((command) => command.constructor)).toEqual([
      PutObjectCommand,
      HeadObjectCommand,
      GetObjectCommand,
      HeadObjectCommand,
    ])
    if (result.kind === "PROVEN") {
      expect(result.reconciliationOutcome).toBe("CREATED_PROVEN")
      expect(result.authority.storageProvider).toBe("R2")
      expect(result.authority.storageContractVersion).toBe(
        "service-media-r2-immutable-object-v1"
      )
      expect(result.authority.objectKeyVersion).toBe("v1")
      expect(result.authority.authorityDigest).toMatch(/^[0-9a-f]{64}$/u)
      expect(isLocallyAuthorizedR2DerivativeTargetV1(result.authority)).toBe(
        true
      )
      expect(JSON.stringify(result)).not.toContain(HMAC_SECRET)
      expect(result.authority).not.toHaveProperty("reconciliationOutcome")
    }
  })

  it("covers fresh proof and binding variance while identical facts stay deterministic", async () => {
    const bytes = Uint8Array.from([3, 1, 4, 1, 5])
    const fake = fakeS3()
    let observedAt = new Date(NOW)
    const store = derivativeStore(fake.client, () => new Date(observedAt))
    const input = authorizedWriteInput(bytes, EXACT_DERIVATIVE_SLOTS[0]!)
    const first = await store.putAuthorizedDerivative(
      input,
      new AbortController().signal
    )
    observedAt = new Date(NOW.getTime() + 1_000)
    const refreshed = await store.putAuthorizedDerivative(
      input,
      new AbortController().signal
    )
    if (first.kind !== "PROVEN" || refreshed.kind !== "PROVEN") {
      throw new Error("expected proven targets")
    }

    expect(refreshed.authority.objectIdentityDigest).toBe(
      first.authority.objectIdentityDigest
    )
    expect(refreshed.authority.objectKey).toBe(first.authority.objectKey)
    expect(refreshed.authority.immutableObjectProof.verifiedAt).toEqual(
      observedAt
    )
    expect(refreshed.authority.immutableObjectProof.proofDigest).not.toBe(
      first.authority.immutableObjectProof.proofDigest
    )
    expect(refreshed.authority.authorityDigest).not.toBe(
      first.authority.authorityDigest
    )

    const source = {
      manifestDigest: DERIVATIVE_SOURCE.sourceManifestDigest,
      objectVersion: DERIVATIVE_SOURCE.sourceObjectVersion,
      checksumDigest: DERIVATIVE_SOURCE.sourceSha256,
      actualSizeBytes: 123,
    }
    const manifestInput = {
      source,
      authority: first.authority,
      decoderFingerprintDigest: DECODER_FINGERPRINT,
      manifestId: "11111111-1111-4111-8111-111111111111",
      boundAt: new Date(NOW.getTime() + 2_000),
    } as const
    const manifest = buildServiceMediaProductionTargetManifestV2(manifestInput)
    expect(buildServiceMediaProductionTargetManifestV2(manifestInput)).toEqual(
      manifest
    )
    expect(
      buildServiceMediaProductionTargetManifestV2({
        ...manifestInput,
        authority: refreshed.authority,
      }).manifestDigest
    ).not.toBe(manifest.manifestDigest)
    expect(
      buildServiceMediaProductionTargetManifestV2({
        ...manifestInput,
        manifestId: "22222222-2222-4222-8222-222222222222",
        boundAt: new Date(NOW.getTime() + 3_000),
      }).manifestDigest
    ).not.toBe(manifest.manifestDigest)
  })

  it("keeps restart-loaded targets inert even when forged public digests recompute", async () => {
    const bytes = Uint8Array.from([2, 7, 1, 8])
    const fake = fakeS3()
    const store = derivativeStore(fake.client)
    const written = await store.putAuthorizedDerivative(
      authorizedWriteInput(bytes, EXACT_DERIVATIVE_SLOTS[0]!),
      new AbortController().signal
    )
    if (written.kind !== "PROVEN") throw new Error("expected proven target")

    const persisted = structuredClone(
      buildServiceMediaProductionTargetManifestV2({
        source: {
          manifestDigest: DERIVATIVE_SOURCE.sourceManifestDigest,
          objectVersion: DERIVATIVE_SOURCE.sourceObjectVersion,
          checksumDigest: DERIVATIVE_SOURCE.sourceSha256,
          actualSizeBytes: 123,
        },
        authority: written.authority,
        decoderFingerprintDigest: DECODER_FINGERPRINT,
        manifestId: "11111111-1111-4111-8111-111111111111",
        boundAt: NOW,
      })
    )
    expect(persisted.schemaVersion).toBe(2)
    expect(isLocallyAuthorizedR2DerivativeTargetV1(persisted)).toBe(false)
    const commandCount = fake.commands.length
    expectFailureCode(
      store.reauthorizePersistedTarget(
        DERIVATIVE_SOURCE,
        DECODER_FINGERPRINT,
        EXACT_DERIVATIVE_SLOTS[0]!,
        persisted
      ),
      "R2_DERIVATIVE_IDENTITY_MISMATCH"
    )
    expect(fake.commands).toHaveLength(commandCount)

    const { manifestDigest: ignoredManifestDigest, ...manifestFacts } =
      persisted
    void ignoredManifestDigest
    const forgedSha256 = "f".repeat(64)
    const forgedSizeBytes = persisted.actualSizeBytes + 1
    const forgedVerifiedAt = new Date(
      persisted.immutableObjectProof.verifiedAt.getTime() - 1
    )
    const {
      proofDigest: ignoredProofDigest,
      ...persistedProofFacts
    } = persisted.immutableObjectProof
    void ignoredProofDigest
    const forgedProofFacts = {
      ...persistedProofFacts,
      applicationObjectVersion: `sha256-${forgedSha256}`,
      storageEntityTag: "forged-etag",
      exactSizeBytes: forgedSizeBytes,
      sha256: forgedSha256,
      verifiedAt: forgedVerifiedAt,
    }
    const forgedProof = {
      ...forgedProofFacts,
      proofDigest: digestImmutableObjectProof(forgedProofFacts),
    }
    const forgedManifestFacts = {
      ...manifestFacts,
      objectVersion: `sha256-${forgedSha256}`,
      checksumDigest: forgedSha256,
      actualSizeBytes: forgedSizeBytes,
      immutableObjectProof: forgedProof,
    }
    const forged = {
      ...forgedManifestFacts,
      manifestDigest: digestServiceMediaTargetManifestV2(forgedManifestFacts),
    } as UploadTargetObjectManifestV2
    const rejected = store.reauthorizePersistedTarget(
      DERIVATIVE_SOURCE,
      DECODER_FINGERPRINT,
      EXACT_DERIVATIVE_SLOTS[0]!,
      forged
    )
    expectFailureCode(rejected, "R2_DERIVATIVE_IDENTITY_MISMATCH")
    expect(forged.objectKey).toBe(persisted.objectKey)
    expect(forged.manifestDigest).not.toBe(persisted.manifestDigest)
    expect(forged.immutableObjectProof.proofDigest).not.toBe(
      persisted.immutableObjectProof.proofDigest
    )
    expectFailureCode(
      store.reauthorizePersistedTarget(
        DERIVATIVE_SOURCE,
        "e".repeat(64),
        EXACT_DERIVATIVE_SLOTS[0]!,
        persisted
      ),
      "R2_DERIVATIVE_IDENTITY_MISMATCH"
    )
    expectFailureCode(
      store.reauthorizePersistedTarget(
        DERIVATIVE_SOURCE,
        DECODER_FINGERPRINT,
        EXACT_DERIVATIVE_SLOTS[1]!,
        persisted
      ),
      "R2_DERIVATIVE_IDENTITY_MISMATCH"
    )
    expectFailureCode(
      store.reauthorizePersistedTarget(
        {
          ...DERIVATIVE_SOURCE,
          sourceObjectVersion: `sha256-${"c".repeat(64)}`,
        },
        DECODER_FINGERPRINT,
        EXACT_DERIVATIVE_SLOTS[0]!,
        persisted
      ),
      "R2_DERIVATIVE_IDENTITY_MISMATCH"
    )
    expect(fake.commands).toHaveLength(commandCount)
  })

  it("composes injected production manifests and an exact deterministic 480/960/1600 set", async () => {
    const fake = fakeS3()
    const store = derivativeStore(fake.client)
    const manifestIds = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333",
    ] as const
    const targets = []
    for (const [index, slot] of EXACT_DERIVATIVE_SLOTS.entries()) {
      const bytes = Uint8Array.from([index + 1, index + 2, index + 3])
      const written = await store.putAuthorizedDerivative(
        authorizedWriteInput(bytes, slot),
        new AbortController().signal
      )
      if (written.kind !== "PROVEN") throw new Error("expected proven target")
      const target = buildServiceMediaProductionTargetManifestV2({
        source: {
          manifestDigest: DERIVATIVE_SOURCE.sourceManifestDigest,
          objectVersion: DERIVATIVE_SOURCE.sourceObjectVersion,
          checksumDigest: DERIVATIVE_SOURCE.sourceSha256,
          actualSizeBytes: 123,
        },
        authority: written.authority,
        decoderFingerprintDigest: DECODER_FINGERPRINT,
        manifestId: manifestIds[index]!,
        boundAt: NOW,
      })
      expect(
        buildServiceMediaProductionTargetManifestV2({
          source: {
            manifestDigest: DERIVATIVE_SOURCE.sourceManifestDigest,
            objectVersion: DERIVATIVE_SOURCE.sourceObjectVersion,
            checksumDigest: DERIVATIVE_SOURCE.sourceSha256,
            actualSizeBytes: 123,
          },
          authority: written.authority,
          decoderFingerprintDigest: DECODER_FINGERPRINT,
          manifestId: manifestIds[index]!,
          boundAt: NOW,
        })
      ).toEqual(target)
      targets.push(target)
    }

    const source = {
      manifestDigest: DERIVATIVE_SOURCE.sourceManifestDigest,
      objectVersion: DERIVATIVE_SOURCE.sourceObjectVersion,
      checksumDigest: DERIVATIVE_SOURCE.sourceSha256,
      actualSizeBytes: 123,
    }
    const targetSet = buildServiceMediaProductionTargetSetV2({
      source,
      targets: [...targets].reverse(),
      decoderFingerprintDigest: DECODER_FINGERPRINT,
    })
    expect(
      targetSet.targets.map((target) => target.targetMaximumWidth)
    ).toEqual([480, 960, 1600])
    expect(
      buildServiceMediaProductionTargetSetV2({
        source,
        targets: targetSet.targets,
        decoderFingerprintDigest: DECODER_FINGERPRINT,
      }).targetSetDigest
    ).toBe(targetSet.targetSetDigest)

    const structuralClone = structuredClone(targets[0]!)
    expect(() =>
      buildServiceMediaProductionTargetManifestV2({
        source,
        authority: structuralClone as unknown as AuthorizedR2DerivativeTargetV1,
        decoderFingerprintDigest: DECODER_FINGERPRINT,
        manifestId: manifestIds[0],
        boundAt: NOW,
      })
    ).toThrow("Invalid derivative staging authority")
  })
})
