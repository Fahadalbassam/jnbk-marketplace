import "server-only"

import { randomUUID } from "node:crypto"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { getRealtimeRuntime } from "@/lib/realtime/runtime-port"
import { socketSessionRateKey } from "@/lib/security/socket-rate-limit"

export async function handleSocketTicket(request: Request): Promise<Response> {
  const requestId = randomUUID()
  try {
    const runtime = getRealtimeRuntime()
    if (runtime.isDraining()) throw new Error("Realtime draining")
    if (!runtime.validOrigin(request.headers))
      return apiV1Error(
        requestId,
        "ORIGIN_DENIED",
        "The request origin is not permitted.",
        403
      )
    const guard = await runBrowserCookieMutationGuard(
      request,
      {
        actionId: "socket.ticket",
        allowedTargetOrigins: runtime.allowedOrigins,
        deriveCredentialKey: (auth) =>
          socketSessionRateKey(
            {
              userId: auth.principal.userId,
              sessionId: auth.webSession.sessionId,
              securityVersion: auth.securityVersion,
            },
            auth.config.requestSecurity.rateLimitKeyMaterial
          ),
        jsonLimits: {
          maxBytes: 256,
          maxDepth: 1,
          maxNodes: 2,
          maxKeysPerObject: 0,
          maxArrayLength: 0,
          maxStringLength: 0,
          maxNumericTokenLength: 1,
        },
      },
      { rateLimitAdapter: runtime.ticketLimiter },
      requestId
    )
    if (!guard.ok) return guard.response
    if (!runtime.allowedOrigins.includes(request.headers.get("origin") ?? ""))
      return apiV1Error(
        requestId,
        "ORIGIN_DENIED",
        "The request origin is not permitted.",
        403
      )
    if (!guard.body || Object.keys(guard.body).length)
      return apiV1Error(
        requestId,
        "VALIDATION_FAILED",
        "Request validation failed.",
        400
      )
    return apiV1Success(requestId, {
      ticket: await runtime.mint(guard.auth),
      expiresInSeconds: 60,
    })
  } catch (error) {
    if (error instanceof Error && error.message === "SOCKET_TICKET_INVALID")
      return apiV1Error(
        requestId,
        "AUTHENTICATION_REQUIRED",
        "Authentication is required.",
        401
      )
    return apiV1Error(
      requestId,
      "DEPENDENCY_UNAVAILABLE",
      "A required service is temporarily unavailable.",
      503
    )
  }
}
