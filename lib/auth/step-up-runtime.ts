import "server-only"

import { randomUUID } from "node:crypto"

import type { Auth0Client } from "@auth0/nextjs-auth0/server"
import type { Db, MongoClient } from "mongodb"

import { createAuth0Client } from "@/lib/auth/auth0-client"
import { createStepUpSecurityEventRequest } from "@/lib/auth/account-security-events"
import {
  buildStepUpAuthorizationUrlResponse,
  encodeStepUpTechnicalReturnTo,
  extractAuthorizationUrlFromSdkResponse,
  STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS,
  type StepUpTechnicalTargetLocale,
} from "@/lib/auth/step-up-auth0"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { loadConfig } from "@/lib/config"
import { connectMongo } from "@/lib/db/client"
import { AccountSecurityEventRepository } from "@/lib/db/repositories/account-security-event.repository"
import { StepUpChallengeRepository } from "@/lib/db/repositories/step-up-challenge.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { runRequiredTransaction } from "@/lib/db/run-with-transaction"
import {
  createConfiguredStepUpAuthority,
  getStepUpChallengeRepository,
} from "@/lib/security/step-up/configured-authority"
import {
  createStepUpChallengeSnapshot,
  generateStepUpChallengeHandle,
  isAllowedStepUpFinalTarget,
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  type StepUpFinalTarget,
} from "@/lib/security/step-up/challenge"

export type StepUpStartRuntime = Readonly<{
  config: ReturnType<typeof loadConfig>
  auth0Config: EnabledAuth0Config
  db: Db
  challengeRepository: StepUpChallengeRepository
  securityEvents: AccountSecurityEventRepository
  runTransaction: (
    context: RepositoryContext,
    run: Parameters<typeof runRequiredTransaction>[2]
  ) => ReturnType<typeof runRequiredTransaction>
  createAuth0Client: () => Auth0Client
}>

export type StepUpStartInput = Readonly<{
  userId: string
  identityLinkId: string
  webSessionId: string
  securityVersion: number
  finalTarget: StepUpFinalTarget
  repositoryContext: RepositoryContext
  requestId: string
  now: Date
}>

export type StepUpStartResult =
  | Readonly<{ ok: true; response: Response }>
  | Readonly<{ ok: false; response: Response }>

export type StepUpInteractiveLoginStarter = (
  options: Readonly<{
    returnTo: string
    authorizationParameters: Readonly<{
      prompt: string
      max_age: number
    }>
  }>
) => Promise<Response>

export async function loadStepUpStartRuntime(): Promise<
  StepUpStartRuntime | { ok: false }
> {
  const config = loadConfig()
  if (!config.auth0.enabled || !config.auth0.loginEnabled) {
    return { ok: false }
  }

  const client = await connectMongo()
  const db = client.db(config.mongodb.dbName)
  const authority = createConfiguredStepUpAuthority(config, db)
  if (!authority.available) {
    return { ok: false }
  }

  return Object.freeze({
    config,
    auth0Config: config.auth0,
    db,
    challengeRepository: getStepUpChallengeRepository(authority.challengeAuthority),
    securityEvents: new AccountSecurityEventRepository({ db }),
    runTransaction: <T,>(
      context: RepositoryContext,
      run: Parameters<typeof runRequiredTransaction<T>>[2]
    ) => runRequiredTransaction(client as MongoClient, context, run),
    createAuth0Client: () => createAuth0Client(config.auth0),
  })
}

function targetLocaleFromFinalTarget(
  finalTarget: StepUpFinalTarget
): StepUpTechnicalTargetLocale {
  return finalTarget.startsWith("/ar/") ? "ar" : "en"
}

export async function startStepUpSettlementBeneficiaryWrite(
  runtime: StepUpStartRuntime,
  input: StepUpStartInput,
  startInteractiveLogin?: StepUpInteractiveLoginStarter
): Promise<StepUpStartResult> {
  if (!isAllowedStepUpFinalTarget(input.finalTarget)) {
    return {
      ok: false,
      response: new Response(null, { status: 400 }),
    }
  }

  const handle = generateStepUpChallengeHandle()
  const snapshot = createStepUpChallengeSnapshot({
    userId: input.userId,
    identityLinkId: input.identityLinkId,
    webSessionId: input.webSessionId,
    securityVersion: input.securityVersion,
    finalTarget: input.finalTarget,
    now: input.now,
  })

  const reserveResult = await runtime.runTransaction(
    input.repositoryContext,
    async (txCtx) => {
      const reserved = await runtime.challengeRepository.reserve(txCtx, {
        recordId: randomUUID(),
        handle,
        snapshot,
      })
      if (!reserved.ok) {
        return reserved
      }

      const event = await runtime.securityEvents.appendStepUpEvent(
        txCtx,
        createStepUpSecurityEventRequest({
          eventType: "step_up_started",
          correlationId: txCtx.correlationId,
          requestId: input.requestId,
          actorUserId: input.userId,
          actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
          reasonCode: "OK",
          occurredAt: input.now,
        })
      )
      if (!event.ok) {
        return event
      }

      return { ok: true as const, value: reserved.value }
    }
  )

  if (!reserveResult.ok) {
    return {
      ok: false,
      response: new Response(null, { status: 503 }),
    }
  }

  const technicalReturnTo = encodeStepUpTechnicalReturnTo({
    handle,
    challengeCreatedAtMs: snapshot.createdAtMs,
    targetLocale: targetLocaleFromFinalTarget(input.finalTarget),
  })

  const starter =
    startInteractiveLogin ??
    ((options) =>
      runtime.createAuth0Client().startInteractiveLogin(options))

  let sdkResponse: Response
  try {
    sdkResponse = await starter({
      returnTo: technicalReturnTo,
      authorizationParameters: STEP_UP_AUTH0_AUTHORIZATION_PARAMETERS,
    })
  } catch {
    await burnStepUpChallenge(runtime, input, handle, snapshot, "SDK_START_FAILED")
    return {
      ok: false,
      response: new Response(null, { status: 503 }),
    }
  }

  const authorizationUrl = extractAuthorizationUrlFromSdkResponse(
    sdkResponse,
    runtime.auth0Config.issuerBaseUrl
  )
  if (!authorizationUrl) {
    await burnStepUpChallenge(
      runtime,
      input,
      handle,
      snapshot,
      "SDK_START_INVALID"
    )
    return {
      ok: false,
      response: new Response(null, { status: 503 }),
    }
  }

  try {
    return {
      ok: true,
      response: buildStepUpAuthorizationUrlResponse(
        sdkResponse,
        authorizationUrl
      ),
    }
  } catch {
    await burnStepUpChallenge(
      runtime,
      input,
      handle,
      snapshot,
      "SDK_START_INVALID"
    )
    return {
      ok: false,
      response: new Response(null, { status: 503 }),
    }
  }
}

async function burnStepUpChallenge(
  runtime: StepUpStartRuntime,
  input: StepUpStartInput,
  handle: string,
  snapshot: ReturnType<typeof createStepUpChallengeSnapshot>,
  reasonCode: string
): Promise<void> {
  const digests = runtime.challengeRepository.bindingDigests(snapshot)
  try {
    await runtime.challengeRepository.consume(input.repositoryContext, {
      handle,
      actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
      userBindingDigest: digests.userBindingDigest,
      identityLinkBindingDigest: digests.identityLinkBindingDigest,
      sessionBindingDigest: digests.sessionBindingDigest,
      securityVersion: snapshot.securityVersion,
      finalTarget: snapshot.finalTarget,
      challengeCreatedAtMs: snapshot.createdAtMs,
      evaluatedAt: input.now,
    })
  } catch {
    // Best-effort burn only.
  }

  try {
    await runtime.securityEvents.appendStepUpEvent(
      input.repositoryContext,
      createStepUpSecurityEventRequest({
        eventType: "step_up_failed",
        correlationId: input.repositoryContext.correlationId,
        requestId: input.requestId,
        actorUserId: input.userId,
        actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
        reasonCode,
        occurredAt: input.now,
      })
    )
  } catch {
    // Failure-event persistence is best effort for an already-denied flow.
  }
}

export function finalTargetFromReturnToPath(
  returnTo: string
): StepUpFinalTarget | null {
  return isAllowedStepUpFinalTarget(returnTo) ? returnTo : null
}
