import "server-only"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { connectMongo } from "@/lib/db/client"
import { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import { MessageRepository } from "@/lib/db/repositories/message.repository"
import { createUploadRepository } from "@/lib/db/repositories/upload.repository"
import { deliverMessageAttachment } from "@/lib/services/conversations/message-attachment-delivery"
import { conversationIdSchema } from "@/lib/contracts/conversations/conversation-v1"
import { z } from "zod"
import type { Db } from "mongodb"

function notFoundResponse(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  })
}

function contentDisposition(
  disposition: "inline" | "attachment",
  filename: string
): string {
  const fallback = filename.replace(/[^A-Za-z0-9._ -]/gu, "_").slice(0, 120)
  const encoded = encodeURIComponent(filename).replace(
    /['()*!]/gu,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `${disposition}; filename="${fallback || "download"}"; filename*=UTF-8''${encoded}`
}

const attachmentRouteParamsSchema = z
  .object({
    conversationId: conversationIdSchema,
    messageId: conversationIdSchema,
    attachmentRef: conversationIdSchema,
  })
  .strict()

export async function deliverMessageAttachmentHandler(
  _request: Request,
  routeContext: Readonly<{ params: Promise<Record<string, string>> }>,
  auth: AuthenticatedAccountApiContext,
  dependencies: Readonly<{ testDb?: Db }> = {}
): Promise<Response> {
  const params = attachmentRouteParamsSchema.safeParse(
    await routeContext.params
  )
  if (!params.success) {
    return notFoundResponse()
  }
  if (
    dependencies.testDb &&
    (process.env.NODE_ENV === "production" || process.env.APP_ENV !== "test")
  ) {
    return notFoundResponse()
  }
  let result: Awaited<ReturnType<typeof deliverMessageAttachment>>
  try {
    const db =
      dependencies.testDb ??
      (await connectMongo()).db(auth.config.mongodb.dbName)
    result = await deliverMessageAttachment({
      ctx: auth.repositoryContext,
      conversationId: params.data.conversationId,
      messageId: params.data.messageId,
      attachmentId: params.data.attachmentRef,
      conversations: new ConversationRepository({ db }),
      participants: new ConversationParticipantRepository({ db }),
      messages: new MessageRepository({ db }),
      uploads: createUploadRepository({ db }),
    })
  } catch {
    return notFoundResponse()
  }
  if (!result.ok) {
    return notFoundResponse()
  }
  const headers = new Headers({
    "Content-Type": result.contentType,
    "Content-Length": String(result.contentLength),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  })
  headers.set(
    "Content-Disposition",
    contentDisposition(result.disposition, result.filename)
  )
  return new Response(new Uint8Array(result.body), { status: 200, headers })
}
