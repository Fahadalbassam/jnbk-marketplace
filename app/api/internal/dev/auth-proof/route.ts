import "server-only"

import { NextResponse } from "next/server"

import { createAuth0Client } from "@/lib/auth/auth0-client"
import {
  isDevAuthProofEnabled,
  resolveDevAuthProof,
} from "@/lib/auth/dev-auth-proof"
import { loadConfig } from "@/lib/config"
import { connectMongo } from "@/lib/db/client"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { parseInternalUserId } from "@/lib/db/object-id"

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const

function notFound(): NextResponse {
  return new NextResponse(null, { status: 404, headers: NO_STORE_HEADERS })
}

function unauthorized(): NextResponse {
  return new NextResponse(null, { status: 401, headers: NO_STORE_HEADERS })
}

function forbidden(): NextResponse {
  return new NextResponse(null, { status: 403, headers: NO_STORE_HEADERS })
}

function internalError(): NextResponse {
  return new NextResponse(null, { status: 500, headers: NO_STORE_HEADERS })
}

function unavailable(): NextResponse {
  return new NextResponse(null, { status: 503, headers: NO_STORE_HEADERS })
}

export async function GET(): Promise<NextResponse> {
  if (!isDevAuthProofEnabled()) {
    return notFound()
  }

  try {
    const config = loadConfig()
    if (!config.auth0.enabled) {
      return unauthorized()
    }

    const auth0Client = createAuth0Client(config.auth0)
    const session = await auth0Client.getSession()
    if (!session) {
      return unauthorized()
    }

    const client = await connectMongo()
    const db = client.db(config.mongodb.dbName)
    const result = await resolveDevAuthProof({
      auth0: config.auth0,
      getSession: async () => session,
      principal: {
        identityLinks: new IdentityLinkRepository({ db }),
        users: new UserRepository({ db }),
        expectedIssuer: config.auth0.issuerBaseUrl,
        connectionClaimNamespace: config.auth0.connectionClaimNamespace,
        allowedConnections: config.auth0.allowedConnections,
      },
      repositoryContext: {
        requestId: "dev-auth-proof",
        correlationId: "dev-auth-proof",
        actorUserId: parseInternalUserId(
          "00000000-0000-4000-8000-000000000001"
        ),
        securityVersion: 1,
      },
      webSessions: new WebSessionRepository({ db }),
      sessionConfig: config.session,
    })

    if (result.status === "disabled") {
      return notFound()
    }

    if (result.status === "unauthorized") {
      return unauthorized()
    }

    if (result.status === "forbidden") {
      return forbidden()
    }

    if (result.status === "unavailable") {
      return unavailable()
    }

    return NextResponse.json(result.body, {
      status: 200,
      headers: NO_STORE_HEADERS,
    })
  } catch {
    return internalError()
  }
}
