import "server-only"

import { handleReadReceipt } from "@/lib/api/v1/conversation-route"

export async function POST(request: Request): Promise<Response> {
  return handleReadReceipt(request)
}
