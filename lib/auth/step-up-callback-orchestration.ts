import "server-only"

import { randomUUID } from "node:crypto"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import { NextResponse } from "next/server"
import type { Db } from "mongodb"

import { createStepUpSecurityEventRequest } from "@/lib/auth/account-security-events"
import { CallbackProvisioningFailure } from "@/lib/auth/auth-errors"
import type { Auth0CallbackContext } from "@/lib/auth/auth0-hooks"
import { sessionUserToTrustedClaims } from "@/lib/auth/callback-orchestration"
import { resolvePrincipal } from "@/lib/auth/principal-resolution"
import {
  parseStepUpTechnicalReturnTo,
  stepUpTechnicalLocaleToFinalTarget,
} from "@/lib/auth/step-up-auth0"
import {
  digestWebSessionRef,
  generateWebSessionRef,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import { validateWebSessionAuthority } from "@/lib/auth/web-session-authority"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { loadConfig } from "@/lib/config"
import { connectMongo } from "@/lib/db/client"
import { AccountSecurityEventRepository } from "@/lib/db/repositories/account-security-event.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { StepUpChallengeRepository } from "@/lib/db/repositories/step-up-challenge.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import { runRequiredTransaction } from "@/lib/db/run-with-transaction"
import { issueStepUpEvidence, type StepUpAuthority } from "@/lib/security/step-up/application"
import {
  createConfiguredStepUpAuthority,
  getStepUpChallengeRepository,
} from "@/lib/security/step-up/configured-authority"
import {
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  type StepUpFinalTarget,
} from "@/lib/security/step-up/challenge"
import { setStepUpEvidenceCookie } from "@/lib/security/step-up/evidence-cookie"
import { normalizeAuthenticationMethods } from "@/lib/security/step-up/evidence"
import {
  STEP_UP_CLOCK_SKEW_MS,
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
} from "@/lib/security/step-up/types"

export const STEP_UP_CALLBACK_MAX_ACR_LENGTH = 256

const JNBK_FRESH_OIDC_AUTHENTICATION_METHODS = Object.freeze([
  "auth0_oidc_fresh_login",
] as const)

const SYSTEM_ACTOR_USER_ID = parseInternalUserId(
  "00000000-0000-4000-8000-000000000000"
)

export type StepUpCallbackTransactionValue = Readonly<{
  evidenceToken: string
  evidenceExpiresAt: Date
  finalTarget: StepUpFinalTarget
  successorWebSessionRef: string
}>

export type StepUpCallbackDeps = Readonly<{
  config: EnabledAuth0Config
  appConfig: ReturnType<typeof loadConfig>
  db: Db
  challengeRepository: StepUpChallengeRepository
  evidenceAuthority: StepUpAuthority
  securityEvents: AccountSecurityEventRepository
  webSessions: WebSessionRepository
  identityLinks: IdentityLinkRepository
  users: UserRepository
  runTransaction: <T>(
    context: RepositoryContext,
    run: (
      context: RepositoryContext & {
        session: import("mongodb").ClientSession
      }
    ) => Promise<
      import("@/lib/db/repositories/repository.types").RepositoryResult<T>
    >
  ) => Promise<
    import("@/lib/db/run-with-transaction").RequiredTransactionOutcome<T>
  >
  getPredecessorSession: () => Promise<SessionData | null>
  now?: () => Date
}>

let injectableDepsFactory: ((config: EnabledAuth0Config) => Promise<StepUpCallbackDeps>) | null =
  null

export function setStepUpCallbackDepsFactoryForTests(
  factory: ((config: EnabledAuth0Config) => Promise<StepUpCallbackDeps>) | null
): void {
  injectableDepsFactory = factory
}

async function defaultDepsFactory(
  config: EnabledAuth0Config
): Promise<StepUpCallbackDeps> {
  const appConfig = loadConfig()
  const client = await connectMongo()
  const db = client.db(appConfig.mongodb.dbName)
  const authority = createConfiguredStepUpAuthority(appConfig, db)
  if (!authority.available) {
    throw new Error("Step-up authority unavailable")
  }

  return Object.freeze({
    config,
    appConfig,
    db,
    challengeRepository: getStepUpChallengeRepository(authority.challengeAuthority),
    evidenceAuthority: authority.evidenceAuthority,
    securityEvents: new AccountSecurityEventRepository({ db }),
    webSessions: new WebSessionRepository({ db }),
    identityLinks: new IdentityLinkRepository({ db }),
    users: new UserRepository({ db }),
    runTransaction: (context, run) =>
      runRequiredTransaction(client, context, run),
    getPredecessorSession: async () => {
      const { createAuth0Client } = await import("@/lib/auth/auth0-client")
      return createAuth0Client(config).getSession()
    },
  })
}

function createPrePrincipalStepUpCallbackContext(): RepositoryContext {
  return Object.freeze({
    requestId: randomUUID(),
    correlationId: randomUUID(),
    actorUserId: SYSTEM_ACTOR_USER_ID,
    securityVersion: 1,
  })
}

function createExactPrincipalStepUpCallbackContext(
  context: RepositoryContext,
  actorUserId: RepositoryContext["actorUserId"],
  securityVersion: number
): RepositoryContext {
  return Object.freeze({
    requestId: context.requestId,
    correlationId: context.correlationId,
    actorUserId,
    securityVersion,
  })
}

function finiteDateMs(value: unknown): number | null {
  try {
    const valueMs = Date.prototype.getTime.call(value)
    return Number.isFinite(valueMs) ? valueMs : null
  } catch {
    return null
  }
}

function validateAuthTime(value: unknown, now: Date): Date | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return null
  }
  const nowMs = finiteDateMs(now)
  if (nowMs === null) {
    return null
  }
  const authTime = new Date(value * 1_000)
  const authMs = finiteDateMs(authTime)
  if (authMs === null) {
    return null
  }
  if (authMs > nowMs + STEP_UP_CLOCK_SKEW_MS) {
    return null
  }
  if (authMs < nowMs - STEP_UP_MAX_HIGH_RISK_AGE_MS) {
    return null
  }
  return authTime
}

type StepUpAuthenticationMethodsResult =
  | Readonly<{
      ok: true
      methods: readonly string[]
      source: "AUTH0_AMR" | "JNBK_FRESH_OIDC_CONTEXT"
    }>
  | Readonly<{
      ok: false
      reason: "AMR_MALFORMED"
    }>

function validateStepUpAuthenticationMethods(
  value: unknown
): StepUpAuthenticationMethodsResult {
  if (value === undefined) {
    return Object.freeze({
      ok: true,
      methods: JNBK_FRESH_OIDC_AUTHENTICATION_METHODS,
      source: "JNBK_FRESH_OIDC_CONTEXT",
    })
  }
  if (!Array.isArray(value) || value.length === 0) {
    return Object.freeze({ ok: false, reason: "AMR_MALFORMED" })
  }
  for (const entry of value) {
    if (typeof entry !== "string") {
      return Object.freeze({ ok: false, reason: "AMR_MALFORMED" })
    }
  }
  const methods = normalizeAuthenticationMethods(value)
  return methods
    ? Object.freeze({ ok: true, methods, source: "AUTH0_AMR" })
    : Object.freeze({ ok: false, reason: "AMR_MALFORMED" })
}

function validateAcr(value: unknown): string | null | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > STEP_UP_CALLBACK_MAX_ACR_LENGTH
  ) {
    return null
  }
  return value
}

async function appendStepUpFailed(
  deps: StepUpCallbackDeps,
  ctx: RepositoryContext,
  actorUserId: string | undefined,
  reasonCode: string,
  now: Date
): Promise<void> {
  if (!actorUserId) {
    return
  }
  try {
    await deps.securityEvents.appendStepUpEvent(
      ctx,
      createStepUpSecurityEventRequest({
        eventType: "step_up_failed",
        correlationId: ctx.correlationId,
        requestId: ctx.requestId,
        actorUserId,
        actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
        reasonCode,
        occurredAt: now,
      })
    )
  } catch {
    // Best effort for denied flows.
  }
}

export function isStepUpCallbackContext(context: Auth0CallbackContext): boolean {
  return parseStepUpTechnicalReturnTo(context.returnTo).ok
}

export async function orchestrateStepUpCallbackFailure(
  config: EnabledAuth0Config,
  context: Auth0CallbackContext,
  error: Error | null
): Promise<NextResponse> {
  const parsed = parseStepUpTechnicalReturnTo(context.returnTo)
  const deps = await (injectableDepsFactory ?? defaultDepsFactory)(config)
  const now = (deps.now ?? (() => new Date()))()
  const repositoryContext = createPrePrincipalStepUpCallbackContext()

  let redirectTarget = new URL("/?auth=callback-failed", config.appBaseUrl)
  let failureAuthority: StepUpFailureAuthority | null = null
  if (parsed.ok) {
    failureAuthority = await burnChallengeWhenPossible(
      deps,
      repositoryContext,
      parsed.value,
      now
    )
    if (failureAuthority?.finalTarget) {
      redirectTarget = new URL(failureAuthority.finalTarget, config.appBaseUrl)
    }
  }

  const reasonCode = error ? "PROVIDER_ERROR" : "PROVIDER_CANCEL"
  await appendStepUpFailed(
    deps,
    failureAuthority?.repositoryContext ?? repositoryContext,
    failureAuthority?.actorUserId,
    reasonCode,
    now
  )

  return NextResponse.redirect(redirectTarget, 302)
}

type StepUpFailureAuthority = Readonly<{
  actorUserId: string
  repositoryContext: RepositoryContext
  finalTarget?: StepUpFinalTarget
}>

async function burnChallengeWhenPossible(
  deps: StepUpCallbackDeps,
  ctx: RepositoryContext,
  continuation: Readonly<{
    handle: string
    challengeCreatedAtMs: number
    targetLocale: "en" | "ar"
  }>,
  now: Date
): Promise<StepUpFailureAuthority | null> {
  const predecessorSdkSession = await deps.getPredecessorSession()
  if (!predecessorSdkSession) {
    return null
  }

  const claims = sessionUserToTrustedClaims(
    predecessorSdkSession.user as Record<string, unknown>,
    deps.config
  )
  const principalResult = await resolvePrincipal(
    ctx,
    {
      identityLinks: deps.identityLinks,
      users: deps.users,
      expectedIssuer: deps.config.issuerBaseUrl,
      connectionClaimNamespace: deps.config.connectionClaimNamespace,
      allowedConnections: deps.config.allowedConnections,
    },
    { claims, authenticatedAt: now }
  )
  if (!principalResult.ok) {
    return null
  }

  const exactContext = createExactPrincipalStepUpCallbackContext(
    ctx,
    principalResult.principal.userId,
    principalResult.securityVersion
  )

  const predecessorAuthority = await validateWebSessionAuthority({
    sdkSession: predecessorSdkSession,
    principal: principalResult.principal,
    currentSecurityVersion: principalResult.securityVersion,
    repositoryContext: exactContext,
    webSessions: deps.webSessions,
    sessionConfig: deps.appConfig.session,
    now,
    touch: false,
  })
  if (!predecessorAuthority.ok) {
    return null
  }

  const finalTarget = stepUpTechnicalLocaleToFinalTarget(continuation.targetLocale)
  const digests = deps.challengeRepository.bindingDigests({
    actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
    userId: principalResult.principal.userId.toString(),
    identityLinkId: principalResult.principal.identityLinkId,
    webSessionId: predecessorAuthority.session.sessionId,
    securityVersion: principalResult.securityVersion,
    finalTarget,
    createdAtMs: continuation.challengeCreatedAtMs,
    expiresAtMs: 0,
    purgeAfterMs: 0,
  })

  try {
    const consumed = await deps.challengeRepository.consume(exactContext, {
      handle: continuation.handle,
      actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
      userBindingDigest: digests.userBindingDigest,
      identityLinkBindingDigest: digests.identityLinkBindingDigest,
      sessionBindingDigest: digests.sessionBindingDigest,
      securityVersion: principalResult.securityVersion,
      finalTarget,
      challengeCreatedAtMs: continuation.challengeCreatedAtMs,
      evaluatedAt: now,
    })
    if (
      consumed.ok &&
      consumed.value.outcome === "consumed"
    ) {
      return Object.freeze({
        actorUserId: principalResult.principal.userId.toString(),
        repositoryContext: exactContext,
        finalTarget: consumed.value.record.finalTarget as StepUpFinalTarget,
      })
    }
  } catch {
    // Best-effort burn.
  }
  return Object.freeze({
    actorUserId: principalResult.principal.userId.toString(),
    repositoryContext: exactContext,
  })
}

export async function orchestrateStepUpCallbackSuccess(
  config: EnabledAuth0Config,
  context: Auth0CallbackContext,
  session: SessionData
): Promise<NextResponse> {
  const parsed = parseStepUpTechnicalReturnTo(context.returnTo)
  if (!parsed.ok) {
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }

  const deps = await (injectableDepsFactory ?? defaultDepsFactory)(config)
  const now = (deps.now ?? (() => new Date()))()
  const repositoryContext = createPrePrincipalStepUpCallbackContext()
  const sessionUser = session.user as Record<string, unknown>

  const authTime = validateAuthTime(sessionUser.auth_time, now)
  const authenticationMethods = validateStepUpAuthenticationMethods(
    sessionUser.amr
  )
  const acr = validateAcr(sessionUser.acr)
  if (!authTime || !authenticationMethods.ok || acr === null) {
    const failureAuthority = await burnChallengeWhenPossible(
      deps,
      repositoryContext,
      parsed.value,
      now
    )
    await appendStepUpFailed(
      deps,
      failureAuthority?.repositoryContext ?? repositoryContext,
      failureAuthority?.actorUserId,
      "CLAIM_INVALID",
      now
    )
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }
  void acr

  const claims = sessionUserToTrustedClaims(sessionUser, config)
  const principalResult = await resolvePrincipal(
    repositoryContext,
    {
      identityLinks: deps.identityLinks,
      users: deps.users,
      expectedIssuer: config.issuerBaseUrl,
      connectionClaimNamespace: config.connectionClaimNamespace,
      allowedConnections: config.allowedConnections,
    },
    { claims, authenticatedAt: now }
  )

  if (!principalResult.ok) {
    const failureAuthority = await burnChallengeWhenPossible(
      deps,
      repositoryContext,
      parsed.value,
      now
    )
    await appendStepUpFailed(
      deps,
      failureAuthority?.repositoryContext ?? repositoryContext,
      failureAuthority?.actorUserId,
      principalResult.reasonCode,
      now
    )
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }

  const exactPrincipalContext = createExactPrincipalStepUpCallbackContext(
    repositoryContext,
    principalResult.principal.userId,
    principalResult.securityVersion
  )

  const predecessorSdkSession = await deps.getPredecessorSession()
  if (!predecessorSdkSession) {
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }

  const predecessorAuthority = await validateWebSessionAuthority({
    sdkSession: predecessorSdkSession,
    principal: principalResult.principal,
    currentSecurityVersion: principalResult.securityVersion,
    repositoryContext: exactPrincipalContext,
    webSessions: deps.webSessions,
    sessionConfig: deps.appConfig.session,
    now,
    touch: false,
  })

  if (!predecessorAuthority.ok) {
    const failureAuthority = await burnChallengeWhenPossible(
      deps,
      repositoryContext,
      parsed.value,
      now
    )
    await appendStepUpFailed(
      deps,
      failureAuthority?.repositoryContext ?? repositoryContext,
      failureAuthority?.actorUserId,
      predecessorAuthority.code,
      now
    )
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }

  const finalTarget = stepUpTechnicalLocaleToFinalTarget(parsed.value.targetLocale)
  const digests = deps.challengeRepository.bindingDigests({
    actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
    userId: principalResult.principal.userId.toString(),
    identityLinkId: principalResult.principal.identityLinkId,
    webSessionId: predecessorAuthority.session.sessionId,
    securityVersion: principalResult.securityVersion,
    finalTarget,
    createdAtMs: parsed.value.challengeCreatedAtMs,
    expiresAtMs: 0,
    purgeAfterMs: 0,
  })

  const successorWebSessionRef = generateWebSessionRef()
  const successorTokenDigest = digestWebSessionRef(
    deps.appConfig.session.secret,
    successorWebSessionRef
  )

  const transactionResult = await deps.runTransaction<StepUpCallbackTransactionValue>(
    exactPrincipalContext,
    async (txCtx) => {
      const consumed = await deps.challengeRepository.consume(txCtx, {
        handle: parsed.value.handle,
        actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
        userBindingDigest: digests.userBindingDigest,
        identityLinkBindingDigest: digests.identityLinkBindingDigest,
        sessionBindingDigest: digests.sessionBindingDigest,
        securityVersion: principalResult.securityVersion,
        finalTarget,
        challengeCreatedAtMs: parsed.value.challengeCreatedAtMs,
        evaluatedAt: now,
      })

      if (!consumed.ok) {
        return consumed
      }
      if (consumed.value.outcome !== "consumed") {
        return {
          ok: false as const,
          code: "STATE_CONFLICT" as const,
          message: "Step-up challenge replay denied",
        }
      }

      const rotated = await deps.webSessions.rotateForStepUp(txCtx, {
        predecessor: predecessorAuthority.session,
        successorTokenDigest,
        idleSeconds: deps.appConfig.session.idleSeconds,
        absoluteSeconds: deps.appConfig.session.absoluteSeconds,
        now,
      })
      if (!rotated.ok) {
        return rotated
      }

      const evidence = await issueStepUpEvidence(deps.evidenceAuthority, txCtx, {
        bindings: {
          userId: principalResult.principal.userId.toString(),
          identityLinkId: principalResult.principal.identityLinkId,
          webSessionId: rotated.value.successor.sessionId,
          actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
          securityVersion: principalResult.securityVersion,
        },
        authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
        authenticationMethods: authenticationMethods.methods,
        authTime,
        now,
      })
      if (!evidence.ok) {
        return {
          ok: false as const,
          code: "UNAVAILABLE" as const,
          message: "Step-up evidence reservation unavailable",
        }
      }

      const succeeded = await deps.securityEvents.appendStepUpEvent(
        txCtx,
        createStepUpSecurityEventRequest({
          eventType: "step_up_succeeded",
          correlationId: txCtx.correlationId,
          requestId: exactPrincipalContext.requestId,
          actorUserId: principalResult.principal.userId.toString(),
          actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
          reasonCode: "OK",
          occurredAt: now,
        })
      )
      if (!succeeded.ok) {
        return succeeded
      }

      return {
        ok: true as const,
        value: Object.freeze({
          evidenceToken: evidence.token,
          evidenceExpiresAt: new Date(evidence.payload.expiresAt),
          finalTarget: consumed.value.record.finalTarget as StepUpFinalTarget,
          successorWebSessionRef,
        }),
      }
    }
  )

  if (!transactionResult.ok) {
    const challengeReplay =
      transactionResult.code === "BUSINESS_OPERATION_REJECTED" &&
      transactionResult.failure?.code === "STATE_CONFLICT" &&
      transactionResult.failure.message === "Step-up challenge replay denied"
    if (challengeReplay) {
      await appendStepUpFailed(
        deps,
        exactPrincipalContext,
        principalResult.principal.userId.toString(),
        "CHALLENGE_REPLAY",
        now
      )
      throw new CallbackProvisioningFailure(
        new URL("/?auth=callback-failed", config.appBaseUrl).toString()
      )
    }

    if (transactionResult.mayHaveCommitted) {
      throw new CallbackProvisioningFailure(
        new URL("/?auth=callback-failed", config.appBaseUrl).toString()
      )
    }

    const failureAuthority = await burnChallengeWhenPossible(
      deps,
      repositoryContext,
      parsed.value,
      now
    )
    await appendStepUpFailed(
      deps,
      failureAuthority?.repositoryContext ?? exactPrincipalContext,
      failureAuthority?.actorUserId ??
        principalResult.principal.userId.toString(),
      "TRANSACTION_FAILED",
      now
    )
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }

  setJnbkSessionMetadata(session, transactionResult.value.successorWebSessionRef)

  const response = NextResponse.redirect(
    new URL(transactionResult.value.finalTarget, config.appBaseUrl),
    302
  )

  const cookieResult = setStepUpEvidenceCookie(
    response.cookies,
    transactionResult.value.evidenceToken,
    transactionResult.value.evidenceExpiresAt,
    now
  )
  if (!cookieResult.ok) {
    throw new CallbackProvisioningFailure(
      new URL("/?auth=callback-failed", config.appBaseUrl).toString()
    )
  }

  return response
}
