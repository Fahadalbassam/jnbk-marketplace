"use client"

import { useEffect, useRef, useState } from "react"
import { useMessageScrollerVisibility } from "@/components/ui/message-scroller"
import {
  advanceReadReceipt,
  generateClientEventId,
  generateInboxIdempotencyKey,
} from "@/features/inbox/inbox-api-client"
import type { InboxRealtime } from "@/features/inbox/realtime/use-inbox-realtime"
import type { PendingReadCommand } from "@/features/inbox/realtime/command-transport"
import type {
  ConversationDetailV1,
  MessageV1,
  ReadReceiptResultV1,
} from "@/lib/contracts/conversations/conversation-v1"

/** Maps the official scroller's actual visible rows to the read command. */
export function ViewedMessageReceipt({
  active,
  detail,
  messages,
  commands,
  onAcknowledged,
  recoveryEpoch = 0,
}: {
  active: boolean
  detail: ConversationDetailV1
  messages: readonly MessageV1[]
  commands?: InboxRealtime["commands"]
  onAcknowledged(receipt: ReadReceiptResultV1): void
  recoveryEpoch?: number
}) {
  const { visibleMessageIds } = useMessageScrollerVisibility()
  const pending = useRef<PendingReadCommand | null>(null)
  const through = useRef(0)
  const busy = useRef(false)
  const mounted = useRef(false)
  const [completion, setCompletion] = useState(0)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    let cancelled = false
    const read = () => {
      if (
        !active ||
        busy.current ||
        document.visibilityState !== "visible" ||
        !document.hasFocus()
      )
        return
      const latest = [...messages]
        .reverse()
        .find(
          (message) =>
            message.sender.role === detail.counterpart.role &&
            visibleMessageIds.includes(message.messageId)
        )
      if (
        !latest ||
        latest.sequence <=
          Math.max(
            through.current,
            commands?.readSequence(detail.conversationId) ?? 0
          )
      )
        return
      const command =
        pending.current ??
        Object.freeze({
          conversationId: detail.conversationId,
          throughMessageId: latest.messageId,
          clientEventId: generateClientEventId("read"),
          idempotencyKey: generateInboxIdempotencyKey(),
        })
      pending.current = command
      busy.current = true
      void (commands?.read(command) ?? advanceReadReceipt(command))
        .then((result) => {
          busy.current = false
          if (result.ok) {
            through.current = result.receipt.throughSequence
            pending.current = null
            if (!cancelled) onAcknowledged(result.receipt)
          } else if (
            ![
              "WRITE_OUTCOME_UNCERTAIN",
              "IDEMPOTENCY_OPERATION_IN_PROGRESS",
            ].includes(result.code)
          )
            pending.current = null
          if (result.ok && mounted.current) setCompletion((value) => value + 1)
        })
        .finally(() => {
          busy.current = false
        })
    }
    read()
    document.addEventListener("visibilitychange", read)
    window.addEventListener("focus", read)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", read)
      window.removeEventListener("focus", read)
    }
  }, [
    active,
    detail,
    messages,
    commands,
    onAcknowledged,
    visibleMessageIds,
    recoveryEpoch,
    completion,
  ])
  return null
}
