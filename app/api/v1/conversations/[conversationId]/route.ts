import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { handleConversationDetail } from "@/lib/api/v1/conversation-route"

type RouteParams = Readonly<{ conversationId: string }>

export async function GET(
  request: Request,
  context: Readonly<{ params: Promise<RouteParams> }>
): Promise<Response> {
  let auth
  try {
    auth = await getAuthenticatedAccountApiContext()
  } catch {
    return accountApiDependencyUnavailableResponse(crypto.randomUUID())
  }
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const params = await context.params
  return handleConversationDetail(auth, params.conversationId)
}
