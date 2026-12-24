"use client"

import * as React from "react"
import { SendHorizontal } from "lucide-react"
import { toast } from "sonner"

import { Field, FieldError } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import type { InboxRealtime } from "@/features/inbox/realtime/use-inbox-realtime"
import {
  createSendCommand,
  sendMessage,
  type PendingSendCommand,
} from "@/features/inbox/inbox-api-client"

export function MessageComposer({
  copy,
  conversationId,
  expectedConversationVersion,
  disabled,
  onSent,
  onVersionConflict,
  realtime,
}: {
  copy: InboxCopy
  conversationId: string
  expectedConversationVersion: number
  disabled?: boolean
  onSent: () => Promise<void> | void
  onVersionConflict: () => void
  realtime?: InboxRealtime
}) {
  const [draft, setDraft] = React.useState(
    () => realtime?.commands.pending(conversationId)?.body ?? ""
  )
  const [sending, setSending] = React.useState(false)
  const [inlineError, setInlineError] = React.useState<string | null>(null)
  const pendingCommandRef = React.useRef<PendingSendCommand | null>(
    realtime?.commands.pending(conversationId) ?? null
  )
  const [uncertain, setUncertain] = React.useState(() =>
    Boolean(realtime?.commands.pending(conversationId))
  )
  const typing = realtime?.setTyping
  const commands = realtime?.commands
  React.useEffect(() => () => typing?.(false), [typing])

  const submit = React.useCallback(async () => {
    const trimmed = draft.trim()
    if (!trimmed || sending || disabled) return

    setSending(true)
    typing?.(false)
    setInlineError(null)
    const command =
      pendingCommandRef.current ??
      createSendCommand({
        conversationId,
        expectedConversationVersion,
        body: trimmed,
      })
    pendingCommandRef.current = command

    const result = await (commands?.send(command) ?? sendMessage(command))
    if (result.ok) {
      pendingCommandRef.current = null
      setUncertain(false)
      setDraft("")
      setSending(false)
      await onSent()
      return
    }

    if (
      result.code === "WRITE_OUTCOME_UNCERTAIN" ||
      result.code === "IDEMPOTENCY_OPERATION_IN_PROGRESS"
    ) {
      setSending(false)
      setUncertain(true)
      setInlineError(copy.inboxSendError)
      return
    }

    pendingCommandRef.current = null
    setUncertain(false)

    if (result.code === "CONTACT_POLICY_BLOCKED") {
      toast.error(copy.inboxPaymentDiversionError)
      setSending(false)
      return
    }
    if (result.code === "VERSION_CONFLICT") {
      onVersionConflict()
      setSending(false)
      return
    }

    setInlineError(copy.inboxSendError)
    setSending(false)
  }, [
    conversationId,
    copy.inboxPaymentDiversionError,
    copy.inboxSendError,
    disabled,
    draft,
    expectedConversationVersion,
    onSent,
    onVersionConflict,
    sending,
    commands,
    typing,
  ])

  return (
    <Field data-invalid={inlineError ? true : undefined} className="gap-2">
      <InputGroup className="min-h-11 has-[textarea]:h-auto">
        <InputGroupTextarea
          value={draft}
          disabled={disabled || sending || uncertain}
          placeholder={copy.inboxMessagePlaceholder}
          rows={2}
          dir="auto"
          aria-label={copy.inboxMessagePlaceholder}
          onChange={(event) => {
            typing?.(event.target.value.trim().length > 0)
            setDraft(event.target.value)
            setInlineError(null)
          }}
          onBlur={() => typing?.(false)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              void submit()
            }
          }}
        />
        <InputGroupAddon
          align="block-end"
          className="justify-end border-t border-border/60 pt-2"
        >
          <InputGroupButton
            size="sm"
            variant="default"
            disabled={disabled || sending || draft.trim().length === 0}
            aria-label={
              sending
                ? copy.inboxSending
                : uncertain
                  ? copy.inboxRetry
                  : copy.inboxSend
            }
            onClick={() => void submit()}
          >
            <SendHorizontal aria-hidden="true" />
            {sending
              ? copy.inboxSending
              : uncertain
                ? copy.inboxRetry
                : copy.inboxSend}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {inlineError ? <FieldError>{inlineError}</FieldError> : null}
    </Field>
  )
}
