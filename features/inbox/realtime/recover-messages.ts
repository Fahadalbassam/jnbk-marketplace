import { listMessages } from "@/features/inbox/inbox-api-client"
import type { MessageV1 } from "@/lib/contracts/conversations/conversation-v1"

/** The authoritative API is ascending. Follow its cursor, at most six pages per batch. */
export async function recoverInboxMessages(
  conversationId: string,
  current: readonly MessageV1[],
  fetchPage = listMessages,
  signal?: AbortSignal,
  initialCursor: string | null = null
) {
  const received = new Map<string, MessageV1>()
  let cursor: string | null = initialCursor
  for (let page = 0; page < 6; page += 1) {
    const result = await fetchPage({
      conversationId,
      cursor,
      limit: 50,
      ...(signal ? { signal } : {}),
    })
    if (signal?.aborted)
      return { ok: false as const, code: "DEPENDENCY_UNAVAILABLE" as const }
    if (!result.ok) return result
    for (const message of result.page.items)
      received.set(message.messageId, message)
    if (!result.page.hasMore || !result.page.nextCursor || page === 5) {
      // The temporary map contains at most six API pages, regardless of already-loaded history.
      const messages = current.map(
        (message) => received.get(message.messageId) ?? message
      )
      for (const message of received.values())
        if (
          !current.some((existing) => existing.messageId === message.messageId)
        )
          messages.push(message)
      return {
        ok: true as const,
        messages: messages.sort((a, b) => a.sequence - b.sequence),
        nextCursor: result.page.nextCursor,
        hasMore: result.page.hasMore,
      }
    }
    if (cursor === result.page.nextCursor)
      return { ok: false as const, code: "CURSOR_INVALID" as const }
    cursor = result.page.nextCursor
  }
  return { ok: false as const, code: "DEPENDENCY_UNAVAILABLE" as const }
}
