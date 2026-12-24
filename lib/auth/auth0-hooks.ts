import "server-only"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import { NextResponse } from "next/server"

import { createCallbackOrchestrationDeps } from "@/lib/auth/callback-runtime"
import { resolveAuthCallbackDestination } from "@/lib/auth/auth-callback-destination"
import { extractConnectionClaim } from "@/lib/auth/auth0-claims"
import {
  createCallbackRepositoryContext,
  orchestrateAuthCallback,
  sessionUserToTrustedClaims,
} from "@/lib/auth/callback-orchestration"
import {
  classifyCallbackCatchError,
  classifyOrchestrationResult,
  logCallbackDiagnostic,
} from "@/lib/auth/callback-diagnostic"
import { CallbackProvisioningFailure } from "@/lib/auth/auth-errors"
import { minimizeAuth0Session } from "@/lib/auth/session-minimization"
import {
  isStepUpCallbackContext,
  orchestrateStepUpCallbackFailure,
  orchestrateStepUpCallbackSuccess,
} from "@/lib/auth/step-up-callback-orchestration"
import { isStepUpTechnicalSentinel } from "@/lib/auth/step-up-auth0"
import { setJnbkSessionMetadata } from "@/lib/auth/web-session-reference"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"

export type Auth0CallbackContext = Readonly<{
  appBaseUrl?: string
  returnTo?: string
}>

export function createCallbackFailureResponse(
  appBaseUrl: string
): NextResponse {
  return NextResponse.redirect(
    new URL("/?auth=callback-failed", appBaseUrl),
    302
  )
}

export function createAuth0BeforeSessionSavedHook(config: EnabledAuth0Config) {
  return async (session: SessionData): Promise<SessionData> => {
    return minimizeAuth0Session(session, config.connectionClaimNamespace)
  }
}

export function createAuth0OnCallbackHook(config: EnabledAuth0Config) {
  return async (
    error: Error | null,
    context: Auth0CallbackContext,
    session: SessionData | null
  ): Promise<NextResponse> => {
    const appBaseUrl = config.appBaseUrl

    if (isStepUpCallbackContext(context) || isStepUpTechnicalSentinel(context.returnTo)) {
      if (error || !session?.user) {
        return orchestrateStepUpCallbackFailure(config, context, error)
      }
      return orchestrateStepUpCallbackSuccess(config, context, session)
    }

    if (error) {
      logCallbackDiagnostic("auth0_callback_error")
      throw new CallbackProvisioningFailure(
        new URL("/?auth=callback-failed", appBaseUrl).toString()
      )
    }

    if (!session?.user) {
      logCallbackDiagnostic("session_user_missing")
      throw new CallbackProvisioningFailure(
        new URL("/?auth=callback-failed", appBaseUrl).toString()
      )
    }

    const sessionUser = session.user as Record<string, unknown>
    const connectionClaim = extractConnectionClaim(
      sessionUser,
      config.connectionClaimNamespace
    )
    const claims = sessionUserToTrustedClaims(sessionUser, config)
    let destination: string

    try {
      const orchestrationDeps = createCallbackOrchestrationDeps(config)
      const result = await orchestrateAuthCallback(
        createCallbackRepositoryContext(),
        orchestrationDeps,
        claims
      )

      if (!result.ok) {
        logCallbackDiagnostic(
          classifyOrchestrationResult(result, connectionClaim)
        )
        throw new CallbackProvisioningFailure(
          new URL("/?auth=callback-failed", appBaseUrl).toString()
        )
      }

      setJnbkSessionMetadata(session, result.webSessionRef)
      destination = resolveAuthCallbackDestination({
        returnTo: context.returnTo,
        onboardingState: result.onboardingState,
        defaultLocale: result.defaultLocale,
      })
    } catch (caught) {
      if (caught instanceof CallbackProvisioningFailure) {
        throw caught
      }
      logCallbackDiagnostic(classifyCallbackCatchError(caught), {
        error: caught,
      })
      throw new CallbackProvisioningFailure(
        new URL("/?auth=callback-failed", appBaseUrl).toString()
      )
    }

    return NextResponse.redirect(new URL(destination, appBaseUrl), 302)
  }
}
