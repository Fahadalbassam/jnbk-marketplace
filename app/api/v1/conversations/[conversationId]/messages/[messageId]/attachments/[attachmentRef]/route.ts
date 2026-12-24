import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { deliverMessageAttachmentHandler } from "@/lib/api/v1/message-attachment-route"

export async function GET(
  request: Request,
  context: Readonly<{ params: Promise<Record<string, string>> }>
): Promise<Response> {
  let auth
  try {
    auth = await getAuthenticatedAccountApiContext()
  } catch {
    return accountApiDependencyUnavailableResponse(crypto.randomUUID())
  }
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  return deliverMessageAttachmentHandler(request, context, auth)
}
