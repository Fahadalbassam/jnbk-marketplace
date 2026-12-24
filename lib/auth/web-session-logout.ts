import "server-only"

import { randomUUID } from "node:crypto"

import { getAuthenticatedAccountApiContextForSession } from "@/lib/api/v1/account-route-context"
import { createAuth0Client } from "@/lib/auth/auth0-client"
import { loadConfig } from "@/lib/config"

export type CurrentWebSessionRevocationStatus =
  "revoked" | "not_present" | "already_inactive" | "invalid" | "unavailable"

export async function revokeCurrentWebSessionForRequest(
  request: Request
): Promise<CurrentWebSessionRevocationStatus> {
  try {
    const config = loadConfig()
    if (!config.auth0.enabled) return "unavailable"

    const sdkSession = await createAuth0Client(config.auth0).getSession(
      request as never
    )
    if (!sdkSession) return "not_present"

    const auth = await getAuthenticatedAccountApiContextForSession(
      sdkSession,
      randomUUID()
    )
    if (!auth.ok) {
      if (auth.code === "DEPENDENCY_UNAVAILABLE") return "unavailable"
      if (auth.code === "AUTHENTICATION_INVALID") return "invalid"
      return "already_inactive"
    }

    const revoked = await auth.repositories.webSessions.revokeCurrent(
      auth.repositoryContext,
      auth.webSession,
      new Date()
    )
    if (!revoked.ok) {
      return revoked.code === "NOT_FOUND" ? "already_inactive" : "unavailable"
    }
    return revoked.value.status === "revoked" ? "revoked" : "already_inactive"
  } catch {
    return "unavailable"
  }
}
