import "server-only"

import { NextResponse } from "next/server"
import type { MongoClient } from "mongodb"

import {
  bindSettlementBeneficiaryTransactionRunner,
  executeCreateInitialSettlementBeneficiary,
  type SettlementBeneficiaryApplicationDependencies,
  type SettlementStepUpVerifiedCredential,
} from "@/lib/account/settlement-beneficiary/application"
import { normalizeBeneficiaryName } from "@/lib/account/settlement-beneficiary/policy"
import { evaluateAccountPrimaryPhoneReadiness } from "@/lib/account/phone-verification/readiness"
import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
  type AuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import {
  runBrowserCookieMutationGuard,
  type BrowserMutationGuardDependencies,
} from "@/lib/api/v1/api-browser-mutation-guard"
import {
  readIdempotencyKey,
  fingerprintIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import type { StrictJsonLimits } from "@/lib/api/v1/strict-json-object"
import { settlementBeneficiaryCreateSchema } from "@/lib/contracts/account-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import { mapSettlementBeneficiaryToV1 } from "@/lib/db/repositories/settlement-beneficiary-document"
import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"
import { normalizeSaudiIban } from "@/lib/finance/iban"
import { isLocale } from "@/lib/i18n/locales"
import { verifyStepUpEvidence } from "@/lib/security/step-up/application"
import {
  createConfiguredStepUpAuthority,
  type ConfiguredStepUpAuthorityResult,
} from "@/lib/security/step-up/configured-authority"
import {
  clearStepUpEvidenceCookie,
  readStepUpEvidenceCookie,
  type StepUpEvidenceCookieReadResult,
} from "@/lib/security/step-up/evidence-cookie"
import type { StepUpEvidenceVerificationFailureReason } from "@/lib/security/step-up/types"
import { SETTLEMENT_BENEFICIARY_WRITE_POLICIES } from "@/lib/security/rate-limit/policies"

export const SETTLEMENT_BENEFICIARY_CREATE_ACTION =
  "account.settlement-beneficiary.create" as const

export const SETTLEMENT_BENEFICIARY_POST_JSON_LIMITS: StrictJsonLimits =
  Object.freeze({
    maxBytes: 2048,
    maxDepth: 2,
    maxNodes: 4,
    maxKeysPerObject: 3,
    maxArrayLength: 0,
    maxStringLength: 120,
    maxNumericTokenLength: 16,
  })

export type SettlementBeneficiaryRouteHandlerDependencies = Readonly<{
  guard?: BrowserMutationGuardDependencies
  requestId?: () => string
  now?: () => Date
  cookieReader?: () => Promise<StepUpEvidenceCookieReadResult>
  stepUpAuthorityLoader?: (
    auth: AuthenticatedAccountApiContext
  ) => Promise<ConfiguredStepUpAuthorityResult>
  evaluatePhoneReadiness?: typeof evaluateAccountPrimaryPhoneReadiness
  connectMongo?: () => Promise<MongoClient>
  applicationDependencies?: Partial<SettlementBeneficiaryApplicationDependencies>
}>

const STEP_UP_CLEAR_COOKIE_READ_REASONS = new Set<
  Exclude<StepUpEvidenceCookieReadResult, Readonly<{ ok: true }>>["reason"]
>(["duplicate", "malformed"])

const STEP_UP_CLEAR_VERIFICATION_REASONS =
  new Set<StepUpEvidenceVerificationFailureReason>([
    "malformed",
    "unsupported_schema",
    "unsupported_action_family",
    "unsupported_authentication_context",
    "unknown_field",
    "invalid_signature",
    "wrong_user",
    "wrong_identity_link",
    "wrong_web_session",
    "wrong_security_version",
    "wrong_action_family",
    "future_auth_time",
    "stale_auth_time",
    "future_issued_at",
    "invalid_lifetime",
    "expired",
    "evidence_too_old",
  ])

function idempotencyError(
  requestId: string,
  code:
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
    | typeof API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
  status: 400
) {
  const messages = {
    IDEMPOTENCY_KEY_REQUIRED: "Idempotency-Key is required.",
    IDEMPOTENCY_KEY_INVALID: "Idempotency-Key is not valid.",
  } as const
  return apiV1Error(requestId, code, messages[code], status)
}

function stepUpRequiredResponse(
  requestId: string,
  clearCookie: boolean
): Response {
  const response = apiV1Error(
    requestId,
    API_ERROR_CODES.STEP_UP_REQUIRED,
    "Recent step-up authentication is required.",
    403
  )
  if (clearCookie) {
    applyStepUpEvidenceCookieClear(response)
  }
  return response
}

function applyStepUpEvidenceCookieClear(response: NextResponse): void {
  clearStepUpEvidenceCookie({
    set: (name, value, options) => {
      response.cookies.set(name, value, options)
    },
  })
}

async function readProductionStepUpEvidenceCookie(): Promise<StepUpEvidenceCookieReadResult> {
  const cookieStore = await (await import("next/headers")).cookies()
  return readStepUpEvidenceCookie({
    getAll: (name) =>
      cookieStore.getAll(name).map((cookie) => ({
        name: cookie.name,
        value: cookie.value,
      })),
  })
}

async function loadProductionStepUpAuthority(
  auth: AuthenticatedAccountApiContext
): Promise<ConfiguredStepUpAuthorityResult> {
  const client = await connectMongo()
  return createConfiguredStepUpAuthority(
    auth.config,
    client.db(auth.config.mongodb.dbName)
  )
}

async function runSettlementMutationGuard(
  request: Request,
  dependencies: SettlementBeneficiaryRouteHandlerDependencies
) {
  if (!dependencies.guard && !dependencies.requestId) {
    return runBrowserCookieMutationGuard(request, {
      actionId: SETTLEMENT_BENEFICIARY_CREATE_ACTION,
      additionalRateLimitPolicies: SETTLEMENT_BENEFICIARY_WRITE_POLICIES,
      jsonLimits: SETTLEMENT_BENEFICIARY_POST_JSON_LIMITS,
    })
  }
  return runBrowserCookieMutationGuard(
    request,
    {
      actionId: SETTLEMENT_BENEFICIARY_CREATE_ACTION,
      additionalRateLimitPolicies: SETTLEMENT_BENEFICIARY_WRITE_POLICIES,
      jsonLimits: SETTLEMENT_BENEFICIARY_POST_JSON_LIMITS,
    },
    dependencies.guard,
    dependencies.requestId?.()
  )
}

async function verifySettlementStepUpEvidence(
  requestId: string,
  auth: AuthenticatedAccountApiContext,
  dependencies: SettlementBeneficiaryRouteHandlerDependencies,
  now: Date
): Promise<
  | Readonly<{ ok: true; credential: SettlementStepUpVerifiedCredential }>
  | Readonly<{ ok: false; response: Response }>
> {
  const cookieReader =
    dependencies.cookieReader ?? readProductionStepUpEvidenceCookie
  let cookie: StepUpEvidenceCookieReadResult
  try {
    cookie = await cookieReader()
  } catch {
    return {
      ok: false,
      response: accountApiDependencyUnavailableResponse(requestId),
    }
  }
  if (!cookie.ok) {
    if (cookie.reason === "missing") {
      return {
        ok: false,
        response: stepUpRequiredResponse(requestId, false),
      }
    }
    if (cookie.reason === "unavailable") {
      return {
        ok: false,
        response: accountApiDependencyUnavailableResponse(requestId),
      }
    }
    return {
      ok: false,
      response: stepUpRequiredResponse(
        requestId,
        STEP_UP_CLEAR_COOKIE_READ_REASONS.has(cookie.reason)
      ),
    }
  }

  const authorityLoader =
    dependencies.stepUpAuthorityLoader ?? loadProductionStepUpAuthority
  let authority: ConfiguredStepUpAuthorityResult
  try {
    authority = await authorityLoader(auth)
  } catch {
    return {
      ok: false,
      response: accountApiDependencyUnavailableResponse(requestId),
    }
  }
  if (!authority.available) {
    return {
      ok: false,
      response: accountApiDependencyUnavailableResponse(requestId),
    }
  }

  const bindings = {
    userId: auth.principal.userId.toString(),
    identityLinkId: auth.principal.identityLinkId,
    webSessionId: auth.webSession.sessionId,
    actionFamily: "settlement_beneficiary_write" as const,
    securityVersion: auth.securityVersion,
  }
  const verified = verifyStepUpEvidence(
    authority.evidenceAuthority,
    cookie.token,
    bindings,
    now
  )
  if (!verified.ok) {
    return {
      ok: false,
      response: stepUpRequiredResponse(
        requestId,
        STEP_UP_CLEAR_VERIFICATION_REASONS.has(verified.reason)
      ),
    }
  }

  return {
    ok: true,
    credential: Object.freeze({
      token: cookie.token,
      authority: authority.evidenceAuthority,
      bindings,
    }),
  }
}

export async function handleSettlementBeneficiaryGet(): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let beneficiary
  try {
    beneficiary = await repositories.settlementBeneficiaries.findActiveByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId }
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!beneficiary.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!beneficiary.value) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      "The requested resource is not available.",
      404
    )
  }

  return apiV1Success(
    repositoryContext.requestId,
    mapSettlementBeneficiaryToV1(beneficiary.value)
  )
}

export function createSettlementBeneficiaryPostHandler(
  dependencies: SettlementBeneficiaryRouteHandlerDependencies = {}
): (request: Request) => Promise<Response> {
  return async function settlementBeneficiaryPostHandler(request: Request) {
    const guarded = await runSettlementMutationGuard(request, dependencies)
    if (!guarded.ok) {
      return guarded.response
    }

    const requestId = guarded.requestId
    const auth = guarded.auth
    const now = (dependencies.now ?? (() => new Date()))()

    const keyResult = readIdempotencyKey(request.headers)
    if (!keyResult.ok) {
      return idempotencyError(
        requestId,
        keyResult.reason === "missing"
          ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
          : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
        400
      )
    }

    const parsed = settlementBeneficiaryCreateSchema.safeParse(guarded.body)
    if (!parsed.success) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }

    const normalizedBeneficiaryName = normalizeBeneficiaryName(
      parsed.data.beneficiaryName
    )
    if (!normalizedBeneficiaryName) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    }

    const stepUpResult = await verifySettlementStepUpEvidence(
      requestId,
      auth,
      dependencies,
      now
    )
    if (!stepUpResult.ok) {
      return stepUpResult.response
    }

    const evaluatePhoneReadiness =
      dependencies.evaluatePhoneReadiness ??
      evaluateAccountPrimaryPhoneReadiness
    let phoneReadiness
    try {
      phoneReadiness = await evaluatePhoneReadiness(
        auth.repositoryContext,
        { ownerUserId: auth.principal.userId, now },
        {
          evidenceRepository: auth.repositories.phoneVerificationEvidence,
        }
      )
    } catch {
      return accountApiDependencyUnavailableResponse(requestId)
    }
    if (!phoneReadiness.ready) {
      if (phoneReadiness.reason === "NOT_VERIFIED") {
        return apiV1Error(
          requestId,
          API_ERROR_CODES.PHONE_VERIFICATION_REQUIRED,
          "Verified phone readiness is required.",
          403
        )
      }
      return accountApiDependencyUnavailableResponse(requestId)
    }

    const ibanResult = normalizeSaudiIban(parsed.data.iban)
    if (!ibanResult.ok) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES[ibanResult.code],
        ibanResult.message,
        422
      )
    }

    const bank = lookupSaudiBankByCode(ibanResult.value.bankCode)
    if (!bank) {
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IBAN_BANK_UNKNOWN,
        "Bank code is not in reviewed registry.",
        422
      )
    }

    let keyFingerprint: string
    try {
      keyFingerprint = fingerprintIdempotencyKey(keyResult.key, auth.config)
    } catch {
      return accountApiDependencyUnavailableResponse(requestId)
    }

    if (!isLocale(auth.principal.locale)) {
      return accountApiDependencyUnavailableResponse(requestId)
    }
    const beneficiaryLocale = auth.principal.locale

    const connect = dependencies.connectMongo ?? connectMongo
    let mongoClient: MongoClient
    try {
      mongoClient = await connect()
    } catch {
      return accountApiDependencyUnavailableResponse(requestId)
    }

    const applicationDeps: SettlementBeneficiaryApplicationDependencies = {
      settlementBeneficiaries: auth.repositories.settlementBeneficiaries,
      unsafeCommandIdempotency: auth.repositories.unsafeCommandIdempotency,
      accountSecurityEvents: auth.repositories.accountSecurityEvents,
      notifications: auth.repositories.settlementBeneficiaryNotifications,
      runTransaction: bindSettlementBeneficiaryTransactionRunner(mongoClient),
      now: dependencies.now ?? (() => new Date()),
      ...dependencies.applicationDependencies,
    }

    const commandResult = await executeCreateInitialSettlementBeneficiary(
      {
        ownerUserId: auth.principal.userId,
        identityLinkId: auth.principal.identityLinkId,
        locale: beneficiaryLocale,
        repositoryContext: auth.repositoryContext,
      },
      {
        normalizedIban: ibanResult.value.iban,
        normalizedBeneficiaryName,
        ownerAttestationAccepted: true,
        idempotencyKeyFingerprint: keyFingerprint,
        stepUpCredential: stepUpResult.credential,
      },
      applicationDeps
    )

    if (!commandResult.ok) {
      const statusByCode = {
        BENEFICIARY_ALREADY_EXISTS: 409,
        IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST: 409,
        IDEMPOTENCY_OPERATION_IN_PROGRESS: 409,
        WRITE_OUTCOME_UNCERTAIN: 409,
        STEP_UP_REQUIRED: 403,
        DEPENDENCY_UNAVAILABLE: 503,
        INTERNAL_ERROR: 500,
      } as const
      const messageByCode = {
        BENEFICIARY_ALREADY_EXISTS:
          "A settlement beneficiary already exists for this account.",
        IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST:
          "Idempotency key was reused with a different request.",
        IDEMPOTENCY_OPERATION_IN_PROGRESS:
          "An idempotent operation is already in progress.",
        WRITE_OUTCOME_UNCERTAIN:
          "Write outcome is uncertain. Retry with the original idempotency key.",
        STEP_UP_REQUIRED: "Recent step-up authentication is required.",
        DEPENDENCY_UNAVAILABLE:
          "A required dependency is temporarily unavailable.",
        INTERNAL_ERROR: "An internal error occurred.",
      } as const
      const response = apiV1Error(
        requestId,
        API_ERROR_CODES[commandResult.code],
        messageByCode[commandResult.code],
        statusByCode[commandResult.code]
      )
      if (commandResult.code === "STEP_UP_REQUIRED") {
        applyStepUpEvidenceCookieClear(response)
      }
      if (
        commandResult.retryAfterSeconds !== undefined &&
        commandResult.code === "IDEMPOTENCY_OPERATION_IN_PROGRESS"
      ) {
        response.headers.set(
          "Retry-After",
          String(commandResult.retryAfterSeconds)
        )
      }
      return response
    }

    const successResponse = apiV1Success(
      requestId,
      commandResult.value,
      commandResult.statusCode
    )
    applyStepUpEvidenceCookieClear(successResponse)
    return successResponse
  }
}

export const handleSettlementBeneficiaryPost =
  createSettlementBeneficiaryPostHandler()
