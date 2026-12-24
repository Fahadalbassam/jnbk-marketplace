import "server-only"

import { randomUUID } from "node:crypto"
import type { Db, MongoClient } from "mongodb"
import { z } from "zod"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { runMobileBearerRequestGuard } from "@/lib/api/v1/api-mobile-request-guard"
import type {
  MobileBearerPrincipalContext,
  MobileProtectedRouteContext,
} from "@/lib/api/v1/mobile-route-context"
import {
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import type { InternalUserId } from "@/lib/db/object-id"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  MOBILE_SELF_READ_POLICIES,
  UPLOAD_INTENT_POLICIES,
} from "@/lib/security/rate-limit/policies"
import { DEFAULT_STRICT_JSON_LIMITS } from "@/lib/api/v1/strict-json-object"
import {
  digestObjectManifest,
  digestUploadIdempotencyKey,
  digestUploadSourceBindCommand,
} from "@/lib/uploads/canonical"
import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import {
  mapUploadStateToServiceMediaOwnerStatus,
  type CompleteServiceMediaUploadRequest,
  type CreateServiceMediaIntentRequest,
  type CreateServiceMediaIntentResponse,
  type ServiceMediaUploadStatusDto,
} from "@/lib/uploads/dto"
import {
  normalizeUploadFilename,
  parseUploadIntentClientInput,
} from "@/lib/uploads/input"
import {
  createRuntimeEnabledPurposePolicy,
  getApprovedUploadPurposePolicy,
  isApprovedUploadPurposePolicy,
  isServiceMediaAllowedDeclaredMime,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
} from "@/lib/uploads/policy"
import {
  createRuntimeEnabledRetentionPolicy,
  getApprovedUploadEvidenceRetentionPolicy,
  isApprovedUploadRetentionPolicy,
  isExactUploadEvidenceRetentionPolicy,
} from "@/lib/uploads/retention"
import { resolveServiceMediaParent } from "@/lib/uploads/service-media-parent-authority"
import type { UploadRuntimeAuthority } from "@/lib/uploads/runtime-boundary"
import {
  findFakeUploadCompletion,
  findFakeUploadTransfer,
  issueFakeUploadTransferCapability,
  markFakeUploadCompleted,
  toUploadTransferOwnerDto,
  type FakeUploadTransferStore,
} from "@/lib/uploads/transfer"
import {
  createUploadCoordinator,
  type UploadCoordinator,
} from "@/lib/uploads/coordinator"

export const SERVICE_MEDIA_UPLOAD_INTENT_ACTION = "service-media-upload-intent"
export const SERVICE_MEDIA_UPLOAD_COMPLETE_ACTION =
  "service-media-upload-complete"
export const SERVICE_MEDIA_UPLOAD_STATUS_ACTION = "service-media-upload-status"

export const SERVICE_MEDIA_UPLOAD_JSON_LIMITS = Object.freeze({
  ...DEFAULT_STRICT_JSON_LIMITS,
  maxBytes: 4096,
  maxDepth: 4,
  maxKeysPerObject: 16,
  maxStringLength: 512,
})

export type ServiceMediaUploadFailureCode =
  | "FEATURE_UNAVAILABLE"
  | "VALIDATION_FAILED"
  | "AUTHORIZATION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "VERSION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "DEPENDENCY_UNAVAILABLE"
  | "INTERNAL_ERROR"

export type ServiceMediaUploadResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: ServiceMediaUploadFailureCode }>

type FakeCompletionAttempt = Readonly<{
  idempotencyKeyDigest: string
  commandDigest: string
  result: Promise<
    ServiceMediaUploadResult<{ uploadId: string; version: number }>
  >
}>

const fakeCompletionAttempts = new WeakMap<
  FakeUploadTransferStore,
  Map<string, FakeCompletionAttempt>
>()

const createIntentSchema = z
  .object({
    parent: z
      .object({
        type: z.literal("service_gig"),
        id: z.string().uuid(),
      })
      .strict(),
    purpose: z.literal("service_media"),
    filename: z.string().min(1).max(255),
    declaredMimeType: z.string().min(1).max(128),
    declaredSizeBytes: z
      .number()
      .int()
      .positive()
      .max(SERVICE_MEDIA_MAX_SOURCE_BYTES),
    declaredSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/u)
      .optional(),
  })
  .strict()

const completeSchema = z
  .object({
    expectedUploadVersion: z.number().int().positive(),
  })
  .strict()

const LOWERCASE_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export type ServiceMediaUploadRuntime = Readonly<{
  enabled: boolean
  coordinator: UploadCoordinator
  transferStore: FakeUploadTransferStore
  resolveRuntime: (
    ownerUserId: InternalUserId,
    serviceId: string,
    context: RepositoryContext
  ) => Promise<UploadRuntimeAuthority | null>
}>

export type ServiceMediaUploadRuntimeDependencies = Readonly<{
  client?: MongoClient
  db?: Db
  testOnlyEnabled?: true
  transferStore?: FakeUploadTransferStore
}>

export type ServiceMediaUploadAuthContext =
  | AuthenticatedAccountApiContext
  | MobileBearerPrincipalContext
  | MobileProtectedRouteContext

export async function loadServiceMediaUploadRuntime(
  auth: ServiceMediaUploadAuthContext,
  dependencies: ServiceMediaUploadRuntimeDependencies = {}
): Promise<ServiceMediaUploadRuntime> {
  const client = dependencies.client ?? (await connectMongo())
  const db = dependencies.db ?? client.db(auth.config.mongodb.dbName)
  const serviceRepository = new ServiceGigRepository({
    db,
  })
  const enabled =
    dependencies.testOnlyEnabled === true &&
    dependencies.client !== undefined &&
    dependencies.db !== undefined &&
    dependencies.transferStore !== undefined
  const transferStore = dependencies.transferStore ?? new Map()
  const resolveRuntime: ServiceMediaUploadRuntime["resolveRuntime"] = async (
    ownerUserId,
    serviceId,
    context
  ) => {
    if (!enabled) return null
    const purposePolicy = createRuntimeEnabledPurposePolicy("service_media")
    const retentionPolicy = createRuntimeEnabledRetentionPolicy("service_media")
    const evidenceRetentionPolicy =
      getApprovedUploadEvidenceRetentionPolicy("service_media")
    if (
      !purposePolicy ||
      !retentionPolicy ||
      !evidenceRetentionPolicy ||
      !isApprovedUploadPurposePolicy(
        getApprovedUploadPurposePolicy("service_media")
      ) ||
      !isApprovedUploadRetentionPolicy(retentionPolicy) ||
      !isExactUploadEvidenceRetentionPolicy(evidenceRetentionPolicy)
    ) {
      return null
    }
    const service = await serviceRepository.findOwnedHeadForUploadParent(
      context,
      ownerUserId,
      serviceId
    )
    if (!service.ok || !service.value) return null
    const parent = resolveServiceMediaParent({
      serviceId: service.value.serviceId,
      ownerUserId: service.value.ownerUserId,
      providerProfileId: service.value.providerProfileId,
      createIdempotencyKeyDigest: service.value.createIdempotencyKeyDigest,
      actorUserId: ownerUserId,
    })
    return Object.freeze({
      purposePolicy,
      retentionPolicy,
      evidenceRetentionPolicy,
      parent,
    })
  }
  const coordinator = createUploadCoordinator({
    client,
    db,
    runtimeBoundary: Object.freeze({
      resolveRuntime: async (request) => {
        if (
          request.purpose !== "service_media" ||
          request.parent.parentType !== "service_gig"
        ) {
          return null
        }
        return resolveRuntime(
          request.boundOwnerUserId ?? request.context.actorUserId,
          request.parent.parentId,
          request.context
        )
      },
      fenceRuntime: async (runtime, _boundary, context) => {
        const current = await resolveRuntime(
          runtime.parent.ownerUserId,
          runtime.parent.parentId,
          context
        )
        return Boolean(
          current &&
          current.parent.actorUserId === context.actorUserId &&
          current.parent.ownerUserId === runtime.parent.ownerUserId &&
          current.parent.parentId === runtime.parent.parentId &&
          current.parent.parentVersion === runtime.parent.parentVersion &&
          current.parent.authorityDigest === runtime.parent.authorityDigest &&
          current.purposePolicy.policyDigest ===
            runtime.purposePolicy.policyDigest &&
          current.retentionPolicy.policyDigest ===
            runtime.retentionPolicy.policyDigest &&
          current.evidenceRetentionPolicy.policyDigest ===
            runtime.evidenceRetentionPolicy.policyDigest
        )
      },
      resolveVerifiedSource: async (upload, bindingOperationId, context) => {
        if (!enabled || upload.ownerUserId !== context.actorUserId) return null
        const completion = findFakeUploadCompletion({
          store: transferStore,
          uploadId: upload.uploadId,
          ownerUserId: upload.ownerUserId,
        })
        if (!completion || completion.capabilityId !== bindingOperationId) {
          return null
        }
        const facts: Omit<UploadObjectManifest, "manifestDigest"> =
          Object.freeze({
            schemaVersion: 1,
            manifestId: randomUUID(),
            storageProvider: "TEST_FAKE",
            bucketCode: "quarantine",
            objectKey: completion.proof.objectKey,
            objectVersion: completion.proof.objectVersion,
            checksumAlgorithm: "sha256",
            checksumDigest: completion.proof.checksumDigest,
            actualSizeBytes: completion.proof.actualSizeBytes,
            detectedMimeType: completion.proof.detectedMimeType,
            bindingPolicyId: "service-media-source-bind-v1",
            bindingPolicyVersion: "v1",
            boundAtIso: new Date().toISOString(),
          })
        return Object.freeze({
          bindingOperationId,
          manifest: Object.freeze({
            ...facts,
            manifestDigest: digestObjectManifest(facts),
          }),
        })
      },
    }),
  })
  return Object.freeze({
    enabled,
    coordinator,
    transferStore,
    resolveRuntime,
  })
}

export function parseCreateServiceMediaIntentBody(
  value: unknown
): ServiceMediaUploadResult<CreateServiceMediaIntentRequest> {
  const parsed = createIntentSchema.safeParse(value)
  if (!parsed.success) {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  if (
    !isServiceMediaAllowedDeclaredMime(
      parsed.data.declaredMimeType.toLowerCase()
    )
  ) {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  try {
    normalizeUploadFilename(parsed.data.filename)
  } catch {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  return Object.freeze({ ok: true, value: parsed.data })
}

export function parseCompleteServiceMediaUploadBody(
  value: unknown
): ServiceMediaUploadResult<CompleteServiceMediaUploadRequest> {
  const parsed = completeSchema.safeParse(value)
  return parsed.success
    ? Object.freeze({ ok: true, value: parsed.data })
    : Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
}

export async function createServiceMediaUploadIntent(
  input: Readonly<{
    auth: ServiceMediaUploadAuthContext
    runtime: ServiceMediaUploadRuntime
    body: CreateServiceMediaIntentRequest
    idempotencyKey: string
  }>
): Promise<ServiceMediaUploadResult<CreateServiceMediaIntentResponse>> {
  if (!input.runtime.enabled) {
    return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
  }
  const context = input.auth.repositoryContext
  const parsed = parseUploadIntentClientInput({
    purpose: "service_media",
    parentType: "service_gig",
    parentId: input.body.parent.id,
    filename: input.body.filename,
    declaredMimeType: input.body.declaredMimeType,
    declaredSizeBytes: input.body.declaredSizeBytes,
    declaredSha256: input.body.declaredSha256 ?? null,
  })
  if (!parsed.ok) {
    return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
  }
  const runtime = await input.runtime.resolveRuntime(
    input.auth.principal.userId,
    input.body.parent.id,
    context
  )
  if (!runtime) {
    return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
  }
  const created = await input.runtime.coordinator.createUploadIntent(context, {
    idempotencyKey: input.idempotencyKey,
    purpose: "service_media",
    parentType: "service_gig",
    parentId: input.body.parent.id,
    filename: parsed.value.metadata.filename,
    declaredMimeType: parsed.value.metadata.declaredMimeType,
    declaredSizeBytes: parsed.value.metadata.declaredSizeBytes,
    declaredSha256: parsed.value.metadata.declaredSha256,
  })
  if (!created.ok) {
    const failureCode = created.failure?.code
    if (failureCode === "FEATURE_INACTIVE") {
      return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
    }
    if (failureCode === "IDEMPOTENCY_CONFLICT") {
      return Object.freeze({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    }
    if (failureCode === "VALIDATION_FAILED") {
      return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
    }
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  const replayTransfer = findFakeUploadTransfer({
    store: input.runtime.transferStore,
    uploadId: created.value.uploadId,
    ownerUserId: input.auth.principal.userId,
  })
  if (replayTransfer) {
    const capability = replayTransfer.entry.capability
    return Object.freeze({
      ok: true,
      value: Object.freeze({
        uploadId: created.value.uploadId,
        state: "INTENT_CREATED",
        expiresAt: capability.expiresAt.toISOString(),
        transfer: toUploadTransferOwnerDto(capability),
      }),
    })
  }
  const now = new Date()
  const capability = issueFakeUploadTransferCapability({
    uploadId: created.value.uploadId,
    ownerUserId: input.auth.principal.userId,
    purpose: "service_media",
    metadata: parsed.value.metadata,
    now,
  })
  input.runtime.transferStore.set(
    capability.capabilityId,
    Object.freeze({
      uploadId: created.value.uploadId,
      ownerUserId: input.auth.principal.userId,
      capability,
      declaredMetadata: parsed.value.metadata,
      bytes: null,
      detectedMimeType: null,
      completionResult: null,
    })
  )
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      uploadId: created.value.uploadId,
      state: "INTENT_CREATED",
      expiresAt: capability.expiresAt.toISOString(),
      transfer: toUploadTransferOwnerDto(capability),
    }),
  })
}

export async function completeServiceMediaUpload(
  input: Readonly<{
    auth: ServiceMediaUploadAuthContext
    runtime: ServiceMediaUploadRuntime
    uploadId: string
    body: CompleteServiceMediaUploadRequest
    idempotencyKey: string
  }>
): Promise<ServiceMediaUploadResult<{ uploadId: string; version: number }>> {
  if (!input.runtime.enabled) {
    return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
  }
  const completion = findFakeUploadCompletion({
    store: input.runtime.transferStore,
    uploadId: input.uploadId,
    ownerUserId: input.auth.principal.userId,
  })
  if (!completion)
    return Object.freeze({ ok: false, code: "RESOURCE_NOT_FOUND" })
  const idempotencyKeyDigest = digestUploadIdempotencyKey(
    `service-media-complete:${input.auth.principal.userId}:${input.uploadId}`,
    input.idempotencyKey
  )
  const commandDigest = digestUploadSourceBindCommand({
    uploadId: input.uploadId,
    expectedUploadVersion: input.body.expectedUploadVersion,
    bindingOperationId: completion.proof.bindingOperationId,
    sourceManifestDigest: completion.proof.checksumDigest,
  })
  if (completion.completionResult) {
    return completion.completionResult.idempotencyKeyDigest ===
      idempotencyKeyDigest &&
      completion.completionResult.commandDigest === commandDigest
      ? Object.freeze({
          ok: true,
          value: Object.freeze({
            uploadId: completion.completionResult.uploadId,
            version: completion.completionResult.version,
          }),
        })
      : Object.freeze({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
  }
  let attempts = fakeCompletionAttempts.get(input.runtime.transferStore)
  if (!attempts) {
    attempts = new Map()
    fakeCompletionAttempts.set(input.runtime.transferStore, attempts)
  }
  const existingAttempt = attempts.get(completion.capabilityId)
  if (existingAttempt) {
    return existingAttempt.idempotencyKeyDigest === idempotencyKeyDigest &&
      existingAttempt.commandDigest === commandDigest
      ? existingAttempt.result
      : Object.freeze({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
  }
  const result = (async (): Promise<
    ServiceMediaUploadResult<{ uploadId: string; version: number }>
  > => {
    const completed = await input.runtime.coordinator.bindUploadSourceObject(
      input.auth.repositoryContext,
      {
        uploadId: input.uploadId,
        expectedUploadVersion: input.body.expectedUploadVersion,
        bindingOperationId: completion.proof.bindingOperationId,
      }
    )
    if (!completed.ok) {
      const failureCode = completed.failure?.code
      if (failureCode === "VERSION_CONFLICT") {
        return Object.freeze({ ok: false, code: "VERSION_CONFLICT" })
      }
      if (failureCode === "FEATURE_INACTIVE") {
        return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
      }
      return Object.freeze({ ok: false, code: "VALIDATION_FAILED" })
    }
    try {
      markFakeUploadCompleted({
        store: input.runtime.transferStore,
        capabilityId: completion.capabilityId,
        result: Object.freeze({
          ...completed.value,
          idempotencyKeyDigest,
          commandDigest,
        }),
      })
    } catch {
      return Object.freeze({ ok: false, code: "INTERNAL_ERROR" })
    }
    return Object.freeze({ ok: true, value: completed.value })
  })()
  const attempt = Object.freeze({ idempotencyKeyDigest, commandDigest, result })
  attempts.set(completion.capabilityId, attempt)
  try {
    return await result
  } finally {
    if (attempts.get(completion.capabilityId) === attempt) {
      attempts.delete(completion.capabilityId)
    }
  }
}

export async function getServiceMediaUploadStatus(
  input: Readonly<{
    auth: ServiceMediaUploadAuthContext
    runtime: ServiceMediaUploadRuntime
    uploadId: string
  }>
): Promise<ServiceMediaUploadResult<ServiceMediaUploadStatusDto>> {
  if (!input.runtime.enabled) {
    return Object.freeze({ ok: false, code: "FEATURE_UNAVAILABLE" })
  }
  const status = await input.runtime.coordinator.getOwnerUpload(
    input.auth.repositoryContext,
    input.uploadId
  )
  if (!status.ok) {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  if (!status.value || status.value.purpose !== "service_media") {
    return Object.freeze({ ok: false, code: "RESOURCE_NOT_FOUND" })
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      ...status.value,
      status: mapUploadStateToServiceMediaOwnerStatus(status.value.state),
    }),
  })
}

export function serviceMediaUploadFailureStatus(
  code: ServiceMediaUploadFailureCode
): number {
  switch (code) {
    case "FEATURE_UNAVAILABLE":
    case "DEPENDENCY_UNAVAILABLE":
      return 503
    case "AUTHORIZATION_DENIED":
      return 403
    case "RESOURCE_NOT_FOUND":
      return 404
    case "VERSION_CONFLICT":
    case "IDEMPOTENCY_CONFLICT":
      return 409
    case "VALIDATION_FAILED":
      return 422
    case "INTERNAL_ERROR":
      return 500
  }
}

export type ServiceMediaUploadRouteHandlerDependencies =
  ServiceMediaUploadRuntimeDependencies

function mapFailureResponse(
  requestId: string,
  code: ServiceMediaUploadFailureCode
): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES[
      code === "FEATURE_UNAVAILABLE"
        ? "FEATURE_UNAVAILABLE"
        : code === "VALIDATION_FAILED"
          ? "VALIDATION_FAILED"
          : code === "AUTHORIZATION_DENIED"
            ? "AUTHORIZATION_DENIED"
            : code === "RESOURCE_NOT_FOUND"
              ? "RESOURCE_NOT_FOUND"
              : code === "VERSION_CONFLICT"
                ? "VERSION_CONFLICT"
                : code === "IDEMPOTENCY_CONFLICT"
                  ? "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
                  : code === "DEPENDENCY_UNAVAILABLE"
                    ? "DEPENDENCY_UNAVAILABLE"
                    : "INTERNAL_ERROR"
    ],
    code === "FEATURE_UNAVAILABLE"
      ? "This feature is temporarily unavailable."
      : code === "VALIDATION_FAILED"
        ? "One or more fields are not valid."
        : code === "AUTHORIZATION_DENIED"
          ? "You are not allowed to access this resource."
          : code === "RESOURCE_NOT_FOUND"
            ? "The upload was not found."
            : code === "VERSION_CONFLICT"
              ? "The upload changed. Refresh and try again."
              : code === "IDEMPOTENCY_CONFLICT"
                ? "The idempotency key was already used for a different request."
                : code === "DEPENDENCY_UNAVAILABLE"
                  ? "This operation is temporarily unavailable."
                  : "An internal error occurred.",
    serviceMediaUploadFailureStatus(code)
  )
}

function readUploadIdempotency(
  headers: Headers,
  auth: ServiceMediaUploadAuthContext
):
  | Readonly<{ ok: true; key: string }>
  | Readonly<{ ok: false; response: Response }> {
  const key = readIdempotencyKey(headers)
  if (!key.ok) {
    return Object.freeze({
      ok: false,
      response: apiV1Error(
        auth.repositoryContext.requestId,
        key.reason === "missing"
          ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
          : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
        key.reason === "missing"
          ? "Idempotency-Key is required."
          : "Idempotency-Key is not valid.",
        400
      ),
    })
  }
  try {
    fingerprintIdempotencyKey(key.key, auth.config)
  } catch {
    return Object.freeze({
      ok: false,
      response: accountApiDependencyUnavailableResponse(
        auth.repositoryContext.requestId
      ),
    })
  }
  return Object.freeze({ ok: true, key: key.key })
}

export function createServiceMediaUploadIntentHandler(
  dependencies: ServiceMediaUploadRouteHandlerDependencies = {}
): (request: Request) => Promise<Response> {
  return async function serviceMediaUploadIntentHandler(request) {
    const guarded = request.headers.has("authorization")
      ? await runMobileBearerRequestGuard(request, {
          actionId: SERVICE_MEDIA_UPLOAD_INTENT_ACTION,
          parseJson: true,
          requireIdempotency: true,
          jsonLimits: SERVICE_MEDIA_UPLOAD_JSON_LIMITS,
          ratePolicies: UPLOAD_INTENT_POLICIES,
        })
      : await runBrowserCookieMutationGuard(request, {
          actionId: SERVICE_MEDIA_UPLOAD_INTENT_ACTION,
          rateLimitCost: 1,
          jsonLimits: SERVICE_MEDIA_UPLOAD_JSON_LIMITS,
          additionalRateLimitPolicies: UPLOAD_INTENT_POLICIES,
        })
    if (!guarded.ok) return guarded.response
    const auth = guarded.auth
    const parsedBody = parseCreateServiceMediaIntentBody(guarded.body)
    if (!parsedBody.ok) {
      return mapFailureResponse(guarded.requestId, parsedBody.code)
    }
    const idempotency = readUploadIdempotency(request.headers, auth)
    if (!idempotency.ok) return idempotency.response
    if (dependencies.testOnlyEnabled !== true) {
      return mapFailureResponse(guarded.requestId, "FEATURE_UNAVAILABLE")
    }
    let runtime: ServiceMediaUploadRuntime
    try {
      runtime = await loadServiceMediaUploadRuntime(auth, dependencies)
    } catch {
      return mapFailureResponse(guarded.requestId, "DEPENDENCY_UNAVAILABLE")
    }
    const result = await createServiceMediaUploadIntent({
      auth,
      runtime,
      body: parsedBody.value,
      idempotencyKey: idempotency.key,
    })
    if (!result.ok) {
      return mapFailureResponse(guarded.requestId, result.code)
    }
    return apiV1Success(guarded.requestId, result.value)
  }
}

export function createServiceMediaUploadCompleteHandler(
  dependencies: ServiceMediaUploadRouteHandlerDependencies = {}
): (
  request: Request,
  context: Readonly<{ params: Promise<{ uploadId: string }> }>
) => Promise<Response> {
  return async function serviceMediaUploadCompleteHandler(request, context) {
    const guarded = request.headers.has("authorization")
      ? await runMobileBearerRequestGuard(request, {
          actionId: SERVICE_MEDIA_UPLOAD_COMPLETE_ACTION,
          parseJson: true,
          requireIdempotency: true,
          jsonLimits: SERVICE_MEDIA_UPLOAD_JSON_LIMITS,
          ratePolicies: UPLOAD_INTENT_POLICIES,
        })
      : await runBrowserCookieMutationGuard(request, {
          actionId: SERVICE_MEDIA_UPLOAD_COMPLETE_ACTION,
          rateLimitCost: 1,
          jsonLimits: SERVICE_MEDIA_UPLOAD_JSON_LIMITS,
          additionalRateLimitPolicies: UPLOAD_INTENT_POLICIES,
        })
    if (!guarded.ok) return guarded.response
    const parsedBody = parseCompleteServiceMediaUploadBody(guarded.body)
    if (!parsedBody.ok) {
      return mapFailureResponse(guarded.requestId, parsedBody.code)
    }
    const idempotency = readUploadIdempotency(request.headers, guarded.auth)
    if (!idempotency.ok) return idempotency.response
    const params = await context.params
    if (!LOWERCASE_UUID_V4_PATTERN.test(params.uploadId)) {
      return mapFailureResponse(guarded.requestId, "VALIDATION_FAILED")
    }
    if (dependencies.testOnlyEnabled !== true) {
      return mapFailureResponse(guarded.requestId, "FEATURE_UNAVAILABLE")
    }
    let runtime: ServiceMediaUploadRuntime
    try {
      runtime = await loadServiceMediaUploadRuntime(guarded.auth, dependencies)
    } catch {
      return mapFailureResponse(guarded.requestId, "DEPENDENCY_UNAVAILABLE")
    }
    const result = await completeServiceMediaUpload({
      auth: guarded.auth,
      runtime,
      uploadId: params.uploadId,
      body: parsedBody.value,
      idempotencyKey: idempotency.key,
    })
    return result.ok
      ? apiV1Success(guarded.requestId, result.value)
      : mapFailureResponse(guarded.requestId, result.code)
  }
}

export function createServiceMediaUploadStatusHandler(
  dependencies: ServiceMediaUploadRouteHandlerDependencies = {}
): (
  request: Request,
  context: Readonly<{ params: Promise<{ uploadId: string }> }>
) => Promise<Response> {
  return async function serviceMediaUploadStatusHandler(request, context) {
    const mobile = request.headers.has("authorization")
      ? await runMobileBearerRequestGuard(request, {
          actionId: SERVICE_MEDIA_UPLOAD_STATUS_ACTION,
          ratePolicies: MOBILE_SELF_READ_POLICIES,
        })
      : null
    if (mobile && !mobile.ok) return mobile.response
    const auth = mobile?.ok
      ? mobile.auth
      : await getAuthenticatedAccountApiContext()
    if (!auth.ok) {
      return accountApiContextFailureResponse(auth)
    }
    const params = await context.params
    if (!LOWERCASE_UUID_V4_PATTERN.test(params.uploadId)) {
      return mapFailureResponse(
        auth.repositoryContext.requestId,
        "RESOURCE_NOT_FOUND"
      )
    }
    if (dependencies.testOnlyEnabled !== true) {
      return mapFailureResponse(
        auth.repositoryContext.requestId,
        "FEATURE_UNAVAILABLE"
      )
    }
    let runtime: ServiceMediaUploadRuntime
    try {
      runtime = await loadServiceMediaUploadRuntime(auth, dependencies)
    } catch {
      return mapFailureResponse(
        auth.repositoryContext.requestId,
        "DEPENDENCY_UNAVAILABLE"
      )
    }
    const result = await getServiceMediaUploadStatus({
      auth,
      runtime,
      uploadId: params.uploadId,
    })
    if (!result.ok) {
      return mapFailureResponse(auth.repositoryContext.requestId, result.code)
    }
    return apiV1Success(auth.repositoryContext.requestId, result.value)
  }
}
