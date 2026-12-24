import "server-only"

import { z } from "zod"

import type {
  PhoneVerificationCommandContext,
  StartPhoneVerificationResult,
  VerifyPhoneVerificationResult,
} from "@/lib/account/phone-verification/application"
import type { MongoClient } from "mongodb"

import type {
  AccountPhoneVerificationRuntime,
  AccountPhoneVerificationRuntimeDependencies,
} from "@/lib/account/phone-verification/runtime"
import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { accountApiDependencyUnavailableResponse } from "@/lib/api/v1/account-route-context"
import type { StrictJsonLimits } from "@/lib/api/v1/strict-json-object"
import {
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import {
  apiV1Error,
  createApiV1Meta,
} from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import { createAccountPhoneVerificationRuntime } from "@/lib/account/phone-verification/runtime"
import { NextResponse } from "next/server"

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const

export const PHONE_VERIFICATION_SEND_ACTION =
  "account.phone-verification.send" as const
export const PHONE_VERIFICATION_VERIFY_ACTION =
  "account.phone-verification.verify" as const

export const PHONE_SEND_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: 256,
  maxDepth: 2,
  maxNodes: 2,
  maxKeysPerObject: 1,
  maxArrayLength: 0,
  maxStringLength: 32,
  maxNumericTokenLength: 16,
})

export const PHONE_VERIFY_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: 384,
  maxDepth: 2,
  maxNodes: 3,
  maxKeysPerObject: 2,
  maxArrayLength: 0,
  maxStringLength: 128,
  maxNumericTokenLength: 16,
})

export const accountPhoneVerificationSendSchema = z
  .object({ phone: z.string().min(1).max(32) })
  .strict()

export const accountPhoneVerificationVerifySchema = z
  .object({
    challengeId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u),
    code: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[\x21-\x7E]+$/u),
  })
  .strict()

export type AccountPhoneVerificationRuntimeLoaderDependencies = Readonly<{
  /** Mongo client leaf; production uses the shared connected client. */
  connectMongo?: () => Promise<MongoClient>
  /** Runtime leaf dependencies; production constructs every default. */
  runtime?: AccountPhoneVerificationRuntimeDependencies
}>

export async function loadAccountPhoneVerificationRuntime(
  auth: AuthenticatedAccountApiContext,
  dependencies: AccountPhoneVerificationRuntimeLoaderDependencies = {}
): Promise<AccountPhoneVerificationRuntime> {
  const client = await (dependencies.connectMongo ?? connectMongo)()
  return createAccountPhoneVerificationRuntime(
    {
      client,
      db: client.db(auth.config.mongodb.dbName),
      config: auth.config,
      repositoryContext: auth.repositoryContext,
      webSessionRef: auth.webSessionRef,
      users: auth.repositories.users,
      idempotency: auth.repositories.unsafeCommandIdempotency,
    },
    dependencies.runtime
  )
}

export function createPhoneVerificationCommandContext(
  auth: AuthenticatedAccountApiContext,
  runtime: AccountPhoneVerificationRuntime,
  networkDigest: string,
  now: Date,
  idempotencyKeyFingerprint?: string
): PhoneVerificationCommandContext {
  return Object.freeze({
    ownerUserId: auth.principal.userId,
    requestId: auth.repositoryContext.requestId,
    correlationId: auth.repositoryContext.correlationId,
    networkDigest,
    credentialBinding: runtime.credentialBinding,
    ...(idempotencyKeyFingerprint ? { idempotencyKeyFingerprint } : {}),
    now,
  })
}

export function readPhoneVerificationSendIdempotency(
  headers: Headers,
  auth: AuthenticatedAccountApiContext
):
  | Readonly<{ ok: true; keyFingerprint: string }>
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
    return Object.freeze({
      ok: true,
      keyFingerprint: fingerprintIdempotencyKey(key.key, auth.config),
    })
  } catch {
    return Object.freeze({
      ok: false,
      response: accountApiDependencyUnavailableResponse(
        auth.repositoryContext.requestId
      ),
    })
  }
}

type PhoneCommandFailure = Extract<
  StartPhoneVerificationResult | VerifyPhoneVerificationResult,
  Readonly<{ ok: false }>
>

export function phoneVerificationFailureResponse(
  requestId: string,
  failure: PhoneCommandFailure,
  options: Readonly<{ includeDevelopmentDiagnostics?: boolean }> = {}
): Response {
  if (failure.code === "PHONE_VERIFICATION_RATE_LIMITED") {
    const response = apiV1Error(
      requestId,
      API_ERROR_CODES.PHONE_VERIFICATION_RATE_LIMITED,
      "Phone verification is temporarily rate limited.",
      429
    )
    response.headers.set("Retry-After", String(failure.retryAfterSeconds))
    return response
  }

  switch (failure.code) {
    case "PHONE_REQUIRED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_REQUIRED,
        "A phone number is required.",
        422
      )
    case "PHONE_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_INVALID,
        "The phone number is not valid.",
        422
      )
    case "PHONE_CHANGE_REQUIRES_STEP_UP":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_CHANGE_REQUIRES_STEP_UP,
        "Changing the verified phone requires fresh authentication.",
        403
      )
    case "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_CHALLENGE_NOT_FOUND,
        "The phone verification challenge is not available.",
        404
      )
    case "PHONE_VERIFICATION_EXPIRED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_EXPIRED,
        "The phone verification challenge has expired.",
        409
      )
    case "PHONE_VERIFICATION_INVALID_CODE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_INVALID_CODE,
        "The verification code is not valid.",
        422
      )
    case "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED,
        "The phone verification challenge can no longer be used.",
        409
      )
    case "PHONE_VERIFICATION_PROVIDER_REJECTED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_PROVIDER_REJECTED,
        "The phone verification request was rejected.",
        422
      )
    case "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_PROVIDER_UNAVAILABLE,
        "Phone verification is temporarily unavailable.",
        503
      )
    case "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR": {
      const body: Record<string, unknown> = {
        error: {
          code: API_ERROR_CODES.PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR,
          message: "Phone verification is temporarily unavailable.",
          requestId,
        },
        meta: createApiV1Meta(requestId),
      }
      if (
        options.includeDevelopmentDiagnostics &&
        "developmentDiagnostic" in failure &&
        failure.developmentDiagnostic
      ) {
        body.development = Object.freeze({
          provider: failure.developmentDiagnostic,
        })
      }
      return NextResponse.json(body, {
        status: 503,
        headers: NO_STORE_HEADERS,
      })
    }
    case "PHONE_VERIFICATION_AMBIGUOUS_RESULT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PHONE_VERIFICATION_AMBIGUOUS_RESULT,
        "The provider result could not be confirmed. Check status before retrying.",
        503
      )
    case "IDEMPOTENCY_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        "The idempotency key was already used for a different request.",
        409
      )
    case "REQUEST_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.REQUEST_INVALID,
        "The request is invalid.",
        400
      )
    case "WRITE_OUTCOME_UNCERTAIN":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        "The result could not be confirmed. Check status before retrying.",
        409
      )
    case "DEPENDENCY_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
  }
}

export function projectPhoneVerificationStartSuccess(
  result: Extract<StartPhoneVerificationResult, Readonly<{ ok: true }>>,
  now: Date
) {
  if (result.outcome === "VERIFIED") {
    return Object.freeze({
      status: "VERIFIED" as const,
      maskedPhone: result.maskedPhone,
      verifiedAt: result.verifiedAt,
      canSend: false as const,
    })
  }
  const retryAfterSeconds = Math.max(
    1,
    Math.min(
      300,
      Math.ceil(
        (new Date(result.challenge.resendAfter).getTime() - now.getTime()) /
          1000
      )
    )
  )
  return Object.freeze({
    status: "PENDING" as const,
    challengeId: result.challenge.challengeId,
    pendingMaskedPhone: result.challenge.maskedPhone,
    canSend: false as const,
    retryAfterSeconds,
    challengeExpiresAt: result.challenge.expiresAt,
  })
}

export function projectPhoneVerificationVerifySuccess(
  result: Extract<VerifyPhoneVerificationResult, Readonly<{ ok: true }>>
) {
  return Object.freeze({
    status: "VERIFIED" as const,
    maskedPhone: result.maskedPhone,
    verifiedAt: result.verifiedAt,
    canSend: false as const,
  })
}
