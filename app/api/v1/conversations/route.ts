import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import {
  handleCreateConversation,
  handleListConversations,
} from "@/lib/api/v1/conversation-route"

export async function POST(request: Request): Promise<Response> {
  return handleCreateConversation(request)
}

export async function GET(request: Request): Promise<Response> {
  let auth
  try {
    auth = await getAuthenticatedAccountApiContext()
  } catch {
    return accountApiDependencyUnavailableResponse(crypto.randomUUID())
  }
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  return handleListConversations(auth, new URL(request.url))
}
