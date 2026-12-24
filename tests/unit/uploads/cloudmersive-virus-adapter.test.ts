import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"

import {
  CLOUDMERSIVE_MAX_RESPONSE_BYTES,
  SERVICE_MEDIA_SOURCE_MAX_BYTES,
  loadServiceMediaGovernanceRuntimeConfig,
} from "@/lib/config/service-media-governance-runtime"
import * as cloudmersiveVirusExports from "@/lib/uploads/providers/cloudmersive-virus"
import {
  CLOUDMERSIVE_VIRUS_SCAN_URL,
  createCloudmersiveMalwareAdapter,
  type CloudmersiveVirusFetch,
  type MalwareEvidenceLineageV1,
} from "@/lib/uploads/providers/cloudmersive-virus"
import {
  P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  digestNormalizedGovernanceEvidence,
  validateNormalizedGovernanceEvidence,
  type NormalizedMalwareEvidenceV1,
} from "@/lib/uploads/governance-work"
import type { VerifiedPrivateSourceBytesV1 } from "@/lib/uploads/storage/r2-service-media"

const HMAC_PLACEHOLDER = Buffer.alloc(32, 9).toString("base64url")
const OBSERVED_AT = new Date("2026-08-31T00:00:00.000Z")
const MALWARE_API_KEY_ENV_NAME =
  "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_" + "KEY"
const SOURCE_ACCESS_KEY_ENV_NAME =
  "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_" + "ID"
const SOURCE_SECRET_KEY_ENV_NAME =
  "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_" + "KEY"
const DERIVATIVE_ACCESS_KEY_ENV_NAME =
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_" + "ID"
const DERIVATIVE_SECRET_KEY_ENV_NAME =
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_" + "KEY"
const DERIVATIVE_HMAC_ENV_NAME =
  "SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_" + "SECRET"
type ResponseBody = NonNullable<Response["body"]>

function malwareCredential() {
  return loadServiceMediaGovernanceRuntimeConfig({
    [MALWARE_API_KEY_ENV_NAME]: "api-key-test",
    SERVICE_MEDIA_R2_ACCOUNT_ID: "abcd1234abcd1234",
    SERVICE_MEDIA_R2_SOURCE_BUCKET: "jnbk-source-quarantine",
    SERVICE_MEDIA_R2_DERIVATIVE_BUCKET: "jnbk-public-derivative",
    [SOURCE_ACCESS_KEY_ENV_NAME]: "source-read-key",
    [SOURCE_SECRET_KEY_ENV_NAME]: "source-read-secret",
    [DERIVATIVE_ACCESS_KEY_ENV_NAME]: "derivative-write-key",
    [DERIVATIVE_SECRET_KEY_ENV_NAME]: "derivative-write-secret",
    [DERIVATIVE_HMAC_ENV_NAME]: HMAC_PLACEHOLDER,
  }).cloudmersiveMalwareCredential!
}

function sourceBytes(
  input?: Readonly<{
    bytes?: Uint8Array
    authority?: Partial<VerifiedPrivateSourceBytesV1["authority"]>
    receipt?: Partial<Omit<VerifiedPrivateSourceBytesV1, "authority" | "bytes">>
  }>
): VerifiedPrivateSourceBytesV1 {
  const bytes = input?.bytes ?? Uint8Array.from([0x89, 0x50, 0x4e, 0x47])
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const authority = Object.freeze({
    storageProvider: "R2" as const,
    logicalBucketCode: "quarantine" as const,
    objectKey: `p3.service-media.source.${"d".repeat(64)}`,
    sourceManifestDigest: "a".repeat(64),
    applicationObjectVersion: `sha256-${sha256}`,
    expectedSha256: sha256,
    expectedSizeBytes: bytes.byteLength,
    expectedContentType: "image/png" as const,
    ...input?.authority,
  })
  return Object.freeze({
    authority,
    storageEntityTag: "etag-1",
    bytes,
    recomputedSha256: sha256,
    recomputedSizeBytes: bytes.byteLength,
    verifiedAt: new Date(OBSERVED_AT.getTime()),
    ...input?.receipt,
  }) as VerifiedPrivateSourceBytesV1
}

const lineage = Object.freeze({
  attemptId: "11111111-1111-4111-8111-111111111111",
  leaseId: "22222222-2222-4222-8222-222222222222",
  leaseOwnerId: "worker-run-00000001",
  claimReceiptDigest: "e".repeat(64),
  rootVersionAtClaim: 1,
  governanceEpochAtClaim: 1,
  scanPolicyDigest: "f".repeat(64),
}) satisfies MalwareEvidenceLineageV1

function streamResponse(
  input: Readonly<{
    chunks: readonly Uint8Array[]
    status?: number
    contentType?: string | null
    onCancel?: () => void
  }>
): Readonly<{
  response: Pick<Response, "status" | "headers" | "body">
  body: ResponseBody
}> {
  let chunkIndex = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = input.chunks[chunkIndex]
      if (!chunk) {
        controller.close()
        return
      }
      chunkIndex += 1
      controller.enqueue(chunk)
    },
    cancel() {
      input.onCancel?.()
    },
  }) as ResponseBody
  const headers = new Headers()
  if (input.contentType !== null) {
    headers.set("content-type", input.contentType ?? "application/json")
  }
  return Object.freeze({
    response: {
      status: input.status ?? 200,
      headers,
      body,
    },
    body,
  })
}

function textResponse(
  bodyText: string,
  input?: Readonly<{
    status?: number
    contentType?: string | null
    onCancel?: () => void
  }>
) {
  return streamResponse({
    chunks: [new TextEncoder().encode(bodyText)],
    status: input?.status,
    contentType: input?.contentType,
    onCancel: input?.onCancel,
  })
}

function jsonResponse(
  body: unknown,
  input?: Readonly<{
    status?: number
    contentType?: string | null
    onCancel?: () => void
  }>
) {
  return textResponse(JSON.stringify(body), input)
}

function adapterFor(
  fetchImpl: CloudmersiveVirusFetch,
  input?: Readonly<{ requestTimeoutMs?: number; maximumResponseBytes?: number }>
) {
  return createCloudmersiveMalwareAdapter({
    credential: malwareCredential(),
    fetchImpl,
    now: () => new Date(OBSERVED_AT.getTime()),
    ...input,
  })
}

async function scanEvidence(
  input: Readonly<{
    fetchImpl: CloudmersiveVirusFetch
    source?: VerifiedPrivateSourceBytesV1
    evidenceLineage?: MalwareEvidenceLineageV1
    requestTimeoutMs?: number
    maximumResponseBytes?: number
  }>
): Promise<NormalizedMalwareEvidenceV1> {
  const adapter = adapterFor(input.fetchImpl, {
    requestTimeoutMs: input.requestTimeoutMs,
    maximumResponseBytes: input.maximumResponseBytes,
  })
  const result = await adapter.scanExact(
    {
      source: input.source ?? sourceBytes(),
      evidenceLineage: input.evidenceLineage ?? lineage,
    },
    new AbortController().signal
  )
  if (result.kind !== "EVIDENCE") {
    throw new Error("Expected normalized evidence")
  }
  return result.evidence
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function wrappedTransportError(message: string, code?: string): TypeError {
  const cause = Object.assign(new Error(message), code ? { code } : {})
  return new TypeError("fetch failed", { cause })
}

describe("cloudmersive malware adapter", () => {
  it("keeps raw observations and the production evidence conversion private", () => {
    expect(cloudmersiveVirusExports).not.toHaveProperty(
      "mapCloudmersiveMalwareObservationToEvidence"
    )
    expect(cloudmersiveVirusExports).not.toHaveProperty(
      "mapCloudmersiveMalwareFailure"
    )
  })

  it("uses only the fixed POST endpoint and exact neutral multipart request", async () => {
    const calls: string[] = []
    const response = jsonResponse({ CleanResult: true })
    const evidence = await scanEvidence({
      fetchImpl: async (url, init) => {
        calls.push(url)
        expect(url).toBe(CLOUDMERSIVE_VIRUS_SCAN_URL)
        expect(init.method).toBe("POST")
        expect(init.redirect).toBe("error")
        expect(init.headers.get("Apikey")).toBe("api-key-test")
        expect(init.headers.get("Accept")).toBe("application/json")
        expect(init.headers.has("content-type")).toBe(false)
        expect([...init.body.keys()]).toEqual(["inputFile"])
        const file = init.body.get("inputFile")
        expect(file).toBeInstanceOf(Blob)
        expect((file as File).name).toBe("source.png")
        expect((file as File).type).toBe("image/png")
        expect((file as File).size).toBe(sourceBytes().bytes.byteLength)
        return response.response
      },
    })
    expect(evidence.failureCode).toBe(null)
    expect(evidence.result).toBe("SAFE")
    expect(calls).toEqual([CLOUDMERSIVE_VIRUS_SCAN_URL])
    expect(response.body.locked).toBe(false)
  })

  it.each([
    ["absent detections", { CleanResult: true }],
    ["null detections", { CleanResult: true, FoundViruses: null }],
    ["empty detections", { CleanResult: true, FoundViruses: [] }],
  ])("maps clean responses with %s", async (_label, body) => {
    const evidence = await scanEvidence({
      fetchImpl: async () => jsonResponse(body).response,
    })
    expect(evidence.result).toBe("SAFE")
    expect(evidence.detectionCount).toBe(0)
    expect(evidence.providerCode).toBe(
      P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode
    )
    expect(
      validateNormalizedGovernanceEvidence({
        kind: "MALWARE_RESULT",
        evidence,
      })
    ).toBe(true)
  })

  it("binds the exact production registry, source generation, claim lineage, and digest", async () => {
    const source = sourceBytes()
    const evidence = await scanEvidence({
      source,
      fetchImpl: async () => jsonResponse({ CleanResult: true }).response,
    })
    expect(evidence).toMatchObject({
      schemaVersion: 1,
      decisionType: "MALWARE_SCAN",
      ...P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
      scanPolicyDigest: lineage.scanPolicyDigest,
      sourceManifestDigest: source.authority.sourceManifestDigest,
      sourceObjectVersion: source.authority.applicationObjectVersion,
      sourceSha256: source.recomputedSha256,
      sourceSizeBytes: source.recomputedSizeBytes,
      attemptId: lineage.attemptId,
      leaseId: lineage.leaseId,
      leaseOwnerId: lineage.leaseOwnerId,
      claimReceiptDigest: lineage.claimReceiptDigest,
      rootVersionAtClaim: lineage.rootVersionAtClaim,
      governanceEpochAtClaim: lineage.governanceEpochAtClaim,
      observedAt: OBSERVED_AT,
      result: "SAFE",
      detectionCount: 0,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
    })
    expect(evidence.evidenceDigest).toBe(
      digestNormalizedGovernanceEvidence({
        kind: "MALWARE_RESULT",
        evidence,
      })
    )
  })

  it.each([
    ["absent detections", { CleanResult: false }, 0],
    ["empty detections", { CleanResult: false, FoundViruses: [] }, 0],
    [
      "bounded detections",
      {
        CleanResult: false,
        FoundViruses: [
          { FileName: "private-name", VirusName: "private-virus" },
        ],
      },
      1,
    ],
  ])("maps infected responses with %s", async (_label, body, count) => {
    const evidence = await scanEvidence({
      fetchImpl: async () => jsonResponse(body).response,
    })
    expect(evidence.result).toBe("MALWARE_DETECTED")
    expect(evidence.detectionCount).toBe(count)
  })

  it("accepts the exact 256-detection boundary", async () => {
    const evidence = await scanEvidence({
      fetchImpl: async () =>
        jsonResponse({
          CleanResult: false,
          FoundViruses: Array.from({ length: 256 }, () => ({})),
        }).response,
    })
    expect(evidence.result).toBe("MALWARE_DETECTED")
    expect(evidence.detectionCount).toBe(256)
  })

  it.each([
    [401, "CLOUDMERSIVE_AUTH_FAILURE", "IMMEDIATE_DEPENDENCY_BLOCK"],
    [403, "CLOUDMERSIVE_AUTH_FAILURE", "IMMEDIATE_DEPENDENCY_BLOCK"],
    [408, "CLOUDMERSIVE_HTTP_TIMEOUT", "RETRYABLE_TO_MAX_FIVE"],
    [413, "CLOUDMERSIVE_SIZE_OR_PLAN_REJECTED", "IMMEDIATE_DEPENDENCY_BLOCK"],
    [429, "CLOUDMERSIVE_RATE_LIMITED", "RETRYABLE_TO_MAX_FIVE"],
    [500, "CLOUDMERSIVE_INTERNAL_FAILURE", "RETRYABLE_TO_MAX_FIVE"],
    [502, "CLOUDMERSIVE_INTERNAL_FAILURE", "RETRYABLE_TO_MAX_FIVE"],
    [503, "CLOUDMERSIVE_INTERNAL_FAILURE", "RETRYABLE_TO_MAX_FIVE"],
    [504, "CLOUDMERSIVE_INTERNAL_FAILURE", "RETRYABLE_TO_MAX_FIVE"],
    [
      302,
      "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED",
      "IMMEDIATE_DEPENDENCY_BLOCK",
    ],
    [
      418,
      "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED",
      "IMMEDIATE_DEPENDENCY_BLOCK",
    ],
    [201, "CLOUDMERSIVE_UNDOCUMENTED_SUCCESS_STATUS", "RETRYABLE_TO_MAX_FIVE"],
  ])(
    "maps HTTP %i to %s and cancels its unused response body",
    async (status, failureCode, failureDisposition) => {
      let cancellationCount = 0
      const response = jsonResponse(
        { rawProviderError: "must-not-be-read" },
        {
          status,
          onCancel: () => {
            cancellationCount += 1
          },
        }
      )
      const evidence = await scanEvidence({
        fetchImpl: async () => response.response,
      })
      expect(evidence.result).toBe("ERROR")
      expect(evidence.failureCode).toBe(failureCode)
      expect(evidence.failureDisposition).toBe(failureDisposition)
      expect(cancellationCount).toBe(1)
      expect(response.body.locked).toBe(false)
    }
  )

  it("classifies native Undici redirect rejection through the nested cause", async () => {
    const evidence = await scanEvidence({
      fetchImpl: async () => {
        throw wrappedTransportError("unexpected redirect")
      },
    })
    expect(evidence.failureCode).toBe(
      "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED"
    )
    expect(evidence.failureDisposition).toBe("IMMEDIATE_DEPENDENCY_BLOCK")
  })

  it("rejects every out-of-vocabulary production failure code or tuple even with a valid digest", async () => {
    const validEvidence = await scanEvidence({
      fetchImpl: async () => jsonResponse({}, { status: 401 }).response,
    })
    expect(
      validateNormalizedGovernanceEvidence({
        kind: "MALWARE_RESULT",
        evidence: validEvidence,
      })
    ).toBe(true)
    const forbiddenTuples = [
      {
        failureClass: "DEPENDENCY_UNAVAILABLE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        failureCode: "CLOUDMERSIVE_FORGED_FAILURE",
      },
      {
        failureClass: "PROVIDER_TIMEOUT" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        failureCode: "CLOUDMERSIVE_AUTH_FAILURE",
      },
    ]
    for (const forbiddenTuple of forbiddenTuples) {
      const evidenceWithoutDigest = {
        ...validEvidence,
        ...forbiddenTuple,
        evidenceDigest: "0".repeat(64),
      }
      const evidence = Object.freeze({
        ...evidenceWithoutDigest,
        evidenceDigest: digestNormalizedGovernanceEvidence({
          kind: "MALWARE_RESULT",
          evidence: evidenceWithoutDigest,
        }),
      })
      expect(
        validateNormalizedGovernanceEvidence({
          kind: "MALWARE_RESULT",
          evidence,
        })
      ).toBe(false)
    }
  })

  it.each([
    [
      "ERR_TLS_CERT_ALTNAME_INVALID",
      "Hostname/IP does not match certificate's altnames",
    ],
    ["CERT_HAS_EXPIRED", "certificate has expired"],
    ["DEPTH_ZERO_SELF_SIGNED_CERT", "self-signed certificate"],
    [
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "unable to verify the first certificate",
    ],
  ])(
    "classifies permanent TLS failure %s as an immediate origin block",
    async (code, message) => {
      const evidence = await scanEvidence({
        fetchImpl: async () => {
          throw wrappedTransportError(message, code)
        },
      })
      expect(evidence.failureCode).toBe("CLOUDMERSIVE_TLS_ORIGIN_REJECTED")
      expect(evidence.failureDisposition).toBe("IMMEDIATE_DEPENDENCY_BLOCK")
    }
  )

  it.each([
    ["ENOTFOUND", "getaddrinfo ENOTFOUND api.cloudmersive.com"],
    ["ECONNRESET", "Client network socket disconnected during TLS handshake"],
  ])("keeps generic transport outage %s retryable", async (code, message) => {
    const evidence = await scanEvidence({
      fetchImpl: async () => {
        throw wrappedTransportError(message, code)
      },
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_NETWORK_UNAVAILABLE")
    expect(evidence.failureDisposition).toBe("RETRYABLE_TO_MAX_FIVE")
  })

  it.each([
    [
      "contradictory clean verdict",
      JSON.stringify({ CleanResult: true, FoundViruses: [{}] }),
    ],
    ["malformed JSON", "{"],
    ["duplicate top-level key", '{"CleanResult":true,"CleanResult":false}'],
    [
      "duplicate nested key",
      '{"CleanResult":false,"FoundViruses":[{"VirusName":"a","VirusName":"b"}]}',
    ],
    ["missing verdict", JSON.stringify({ FoundViruses: [] })],
    ["non-Boolean verdict", JSON.stringify({ CleanResult: "true" })],
    [
      "non-array detections",
      JSON.stringify({ CleanResult: false, FoundViruses: {} }),
    ],
    [
      "null detections with a non-clean verdict",
      JSON.stringify({ CleanResult: false, FoundViruses: null }),
    ],
    [
      "too many detections",
      JSON.stringify({
        CleanResult: false,
        FoundViruses: Array.from({ length: 257 }, () => ({})),
      }),
    ],
    [
      "non-object detection",
      JSON.stringify({ CleanResult: false, FoundViruses: [null] }),
    ],
    [
      "unknown detection field",
      JSON.stringify({
        CleanResult: false,
        FoundViruses: [{ Signature: "raw" }],
      }),
    ],
    [
      "wrong detection field type",
      JSON.stringify({ CleanResult: false, FoundViruses: [{ VirusName: 7 }] }),
    ],
    [
      "unexpected top-level schema",
      JSON.stringify({ CleanResult: true, Successful: true }),
    ],
  ])("fails closed for %s", async (_label, bodyText) => {
    const evidence = await scanEvidence({
      fetchImpl: async () => textResponse(bodyText).response,
    })
    expect(evidence.result).toBe("ERROR")
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_MALFORMED_RESPONSE")
  })

  it("treats fatal UTF-8 decoding failure as a malformed provider response", async () => {
    const evidence = await scanEvidence({
      fetchImpl: async () =>
        streamResponse({ chunks: [Uint8Array.from([0xc3, 0x28])] }).response,
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_MALFORMED_RESPONSE")
  })

  it.each([
    null,
    "text/html",
    "application/xml",
    "application/json; charset=iso-8859-1",
  ])("rejects and cancels unsupported content type %s", async (contentType) => {
    let cancellationCount = 0
    const response = jsonResponse(
      { CleanResult: true },
      {
        contentType,
        onCancel: () => {
          cancellationCount += 1
        },
      }
    )
    const evidence = await scanEvidence({
      fetchImpl: async () => response.response,
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_MALFORMED_RESPONSE")
    expect(cancellationCount).toBe(1)
    expect(response.body.locked).toBe(false)
  })

  it.each(["Application/JSON; Charset=UTF-8", 'text/json; charset="utf-8"'])(
    "accepts the documented JSON media type form %s",
    async (contentType) => {
      const evidence = await scanEvidence({
        fetchImpl: async () =>
          jsonResponse({ CleanResult: true }, { contentType }).response,
      })
      expect(evidence.result).toBe("SAFE")
    }
  )

  it("cancels and unlocks an oversized provider response immediately", async () => {
    let cancellationCount = 0
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(CLOUDMERSIVE_MAX_RESPONSE_BYTES + 1))
      },
      cancel() {
        cancellationCount += 1
        return new Promise<void>(() => undefined)
      },
    }) as ResponseBody
    const evidence = await scanEvidence({
      fetchImpl: async () => ({
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        body,
      }),
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_MALFORMED_RESPONSE")
    expect(cancellationCount).toBe(1)
    expect(body.locked).toBe(false)
  })

  it("maps a response-body transport error to a retryable network failure", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(wrappedTransportError("socket reset", "ECONNRESET"))
      },
    }) as ResponseBody
    const evidence = await scanEvidence({
      fetchImpl: async () => ({
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        body,
      }),
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_NETWORK_UNAVAILABLE")
  })

  it("returns caller cancellation before transport without evidence", async () => {
    const controller = new AbortController()
    controller.abort(new Error("owner cancelled"))
    let callCount = 0
    const adapter = adapterFor(async () => {
      callCount += 1
      return jsonResponse({ CleanResult: true }).response
    })
    const result = await adapter.scanExact(
      { source: sourceBytes(), evidenceLineage: lineage },
      controller.signal
    )
    expect(result).toEqual({ kind: "CALLER_CANCELLED" })
    expect(callCount).toBe(0)
  })

  it("returns caller cancellation during fetch even when transport throws a generic abort", async () => {
    const started = deferred<void>()
    const controller = new AbortController()
    const adapter = adapterFor(async (_url, init) => {
      started.resolve()
      return await new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          "abort",
          () =>
            reject(
              new DOMException("The operation was aborted.", "AbortError")
            ),
          { once: true }
        )
      })
    })
    const resultPromise = adapter.scanExact(
      { source: sourceBytes(), evidenceLineage: lineage },
      controller.signal
    )
    await started.promise
    controller.abort(new Error("owner cancelled"))
    await expect(resultPromise).resolves.toEqual({ kind: "CALLER_CANCELLED" })
  })

  it("maps the local deadline during fetch to timeout evidence", async () => {
    const evidence = await scanEvidence({
      requestTimeoutMs: 5,
      fetchImpl: async (_url, init) =>
        await new Promise((_resolve, reject) => {
          init.signal.addEventListener(
            "abort",
            () =>
              reject(
                new DOMException("The operation was aborted.", "AbortError")
              ),
            { once: true }
          )
        }),
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_TIMEOUT")
    expect(evidence.failureClass).toBe("PROVIDER_TIMEOUT")
  })

  it("returns caller cancellation during response-body read and cancels the reader", async () => {
    const readStarted = deferred<void>()
    const controller = new AbortController()
    let cancellationCount = 0
    const body = new ReadableStream<Uint8Array>({
      pull() {
        readStarted.resolve()
        return new Promise<void>(() => undefined)
      },
      cancel() {
        cancellationCount += 1
      },
    }) as ResponseBody
    const adapter = adapterFor(async () => ({
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      body,
    }))
    const resultPromise = adapter.scanExact(
      { source: sourceBytes(), evidenceLineage: lineage },
      controller.signal
    )
    await readStarted.promise
    controller.abort(new Error("owner cancelled"))
    await expect(resultPromise).resolves.toEqual({ kind: "CALLER_CANCELLED" })
    expect(cancellationCount).toBe(1)
    expect(body.locked).toBe(false)
  })

  it("maps the deadline during response-body read to timeout and cancels the reader", async () => {
    let cancellationCount = 0
    const body = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise<void>(() => undefined)
      },
      cancel() {
        cancellationCount += 1
      },
    }) as ResponseBody
    const evidence = await scanEvidence({
      requestTimeoutMs: 5,
      fetchImpl: async () => ({
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        body,
      }),
    })
    expect(evidence.failureCode).toBe("CLOUDMERSIVE_TIMEOUT")
    expect(cancellationCount).toBe(1)
    expect(body.locked).toBe(false)
  })

  it("enforces one in-flight transport call per adapter", async () => {
    const started = deferred<void>()
    const firstController = new AbortController()
    const adapter = adapterFor(async (_url, init) => {
      started.resolve()
      return await new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          "abort",
          () =>
            reject(
              new DOMException("The operation was aborted.", "AbortError")
            ),
          { once: true }
        )
      })
    })
    const first = adapter.scanExact(
      { source: sourceBytes(), evidenceLineage: lineage },
      firstController.signal
    )
    await started.promise
    await expect(
      adapter.scanExact(
        { source: sourceBytes(), evidenceLineage: lineage },
        new AbortController().signal
      )
    ).rejects.toThrow("Cloudmersive adapter concurrency bound exceeded")
    firstController.abort()
    await expect(first).resolves.toEqual({ kind: "CALLER_CANCELLED" })
  })

  it.each([
    [
      "wrong storage provider",
      () =>
        sourceBytes({ authority: { storageProvider: "TEST_FAKE" as "R2" } }),
    ],
    [
      "wrong logical bucket",
      () =>
        sourceBytes({
          authority: { logicalBucketCode: "public_derivative" as "quarantine" },
        }),
    ],
    [
      "caller-selected object key",
      () => sourceBytes({ authority: { objectKey: "owner/path.png" } }),
    ],
    [
      "malformed source manifest digest",
      () =>
        sourceBytes({ authority: { sourceManifestDigest: "not-a-digest" } }),
    ],
    [
      "malformed application object version",
      () =>
        sourceBytes({ authority: { applicationObjectVersion: "bad version" } }),
    ],
    [
      "unsupported content type",
      () =>
        sourceBytes({
          authority: { expectedContentType: "image/gif" as "image/png" },
        }),
    ],
    [
      "declared digest mismatch",
      () => sourceBytes({ authority: { expectedSha256: "b".repeat(64) } }),
    ],
    [
      "declared size mismatch",
      () => sourceBytes({ authority: { expectedSizeBytes: 5 } }),
    ],
    [
      "recomputed size mismatch",
      () => sourceBytes({ receipt: { recomputedSizeBytes: 5 } }),
    ],
    [
      "malformed storage entity tag",
      () => sourceBytes({ receipt: { storageEntityTag: "bad etag" } }),
    ],
    [
      "invalid verification time",
      () => sourceBytes({ receipt: { verifiedAt: new Date(Number.NaN) } }),
    ],
  ])("rejects %s before transport", async (_label, createInvalidSource) => {
    let callCount = 0
    const adapter = adapterFor(async () => {
      callCount += 1
      return jsonResponse({ CleanResult: true }).response
    })
    await expect(
      adapter.scanExact(
        { source: createInvalidSource(), evidenceLineage: lineage },
        new AbortController().signal
      )
    ).rejects.toThrow("Source byte authority mismatch")
    expect(callCount).toBe(0)
  })

  it("rejects empty and self-consistent oversized sources before transport", async () => {
    const oversized = sourceBytes({
      bytes: new Uint8Array(SERVICE_MEDIA_SOURCE_MAX_BYTES + 1),
    })
    let callCount = 0
    const adapter = adapterFor(async () => {
      callCount += 1
      return jsonResponse({ CleanResult: true }).response
    })
    for (const source of [
      sourceBytes({ bytes: new Uint8Array() }),
      oversized,
    ]) {
      await expect(
        adapter.scanExact(
          { source, evidenceLineage: lineage },
          new AbortController().signal
        )
      ).rejects.toThrow("Source byte authority mismatch")
    }
    expect(callCount).toBe(0)
  })

  it("rejects mutated source bytes and malformed claim lineage before transport", async () => {
    const source = sourceBytes()
    source.bytes[0] = 0
    const badLineage = Object.freeze({
      ...lineage,
      attemptId: "not-an-attempt-id",
    }) as MalwareEvidenceLineageV1
    let callCount = 0
    const adapter = adapterFor(async () => {
      callCount += 1
      return jsonResponse({ CleanResult: true }).response
    })
    await expect(
      adapter.scanExact(
        { source, evidenceLineage: lineage },
        new AbortController().signal
      )
    ).rejects.toThrow("Source byte authority mismatch")
    await expect(
      adapter.scanExact(
        { source: sourceBytes(), evidenceLineage: badLineage },
        new AbortController().signal
      )
    ).rejects.toThrow("Source byte authority mismatch")
    expect(callCount).toBe(0)
  })

  it("does not persist raw provider data, source bytes/key, headers, or secrets", async () => {
    const providerSentinel = "RAW_PROVIDER_SENTINEL_923847"
    const sourceByteSentinel = "RAW_SOURCE_BYTES_SENTINEL_194630"
    const source = sourceBytes({
      bytes: new TextEncoder().encode(sourceByteSentinel),
    })
    const infectedResponse = jsonResponse({
      CleanResult: false,
      FoundViruses: [
        { FileName: providerSentinel, VirusName: providerSentinel },
      ],
    })
    infectedResponse.response.headers.set("x-provider-error", providerSentinel)
    const infected = await scanEvidence({
      source,
      fetchImpl: async () => infectedResponse.response,
    })
    const failure = await scanEvidence({
      fetchImpl: async () => {
        throw wrappedTransportError(providerSentinel, "ENOTFOUND")
      },
    })
    for (const evidence of [infected, failure]) {
      const serialized = JSON.stringify(evidence)
      expect(serialized).not.toContain(providerSentinel)
      expect(serialized).not.toContain(sourceByteSentinel)
      expect(serialized).not.toContain(source.authority.objectKey)
      expect(serialized).not.toContain(
        Buffer.from(source.bytes).toString("base64")
      )
      expect(serialized).not.toContain("api-key-test")
      expect(serialized).not.toContain("x-provider-error")
      expect(serialized).not.toContain("fetch failed")
      expect(serialized).not.toContain("FoundViruses")
      expect(serialized).not.toContain("VirusName")
      expect(serialized).not.toContain("FileName")
      expect(
        validateNormalizedGovernanceEvidence({
          kind: "MALWARE_RESULT",
          evidence,
        })
      ).toBe(true)
    }
  })

  it("does not allow test overrides to weaken the locked production bounds", () => {
    const fetchImpl: CloudmersiveVirusFetch = async () =>
      jsonResponse({ CleanResult: true }).response
    expect(() => adapterFor(fetchImpl, { requestTimeoutMs: 60_001 })).toThrow(
      "Cloudmersive request timeout is outside the locked bound"
    )
    expect(() =>
      adapterFor(fetchImpl, {
        maximumResponseBytes: CLOUDMERSIVE_MAX_RESPONSE_BYTES + 1,
      })
    ).toThrow("Cloudmersive response limit is outside the locked bound")
  })
})
