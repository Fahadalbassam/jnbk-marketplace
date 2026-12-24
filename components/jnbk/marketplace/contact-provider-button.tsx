"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MessageSquare } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  generateClientEventId,
  generateInboxIdempotencyKey,
  startServiceInquiry,
} from "@/features/inbox/inbox-api-client"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import type { Locale } from "@/lib/i18n/locales"

export function ContactProviderButton({
  locale,
  serviceId,
  copy,
  signInHref,
  contactAccess,
}: {
  locale: Locale
  serviceId: string
  copy: Pick<
    InboxCopy,
    "contactProvider" | "contactProviderStarting" | "contactProviderError"
  >
  signInHref: string
  contactAccess: "anonymous" | "owner" | "eligible" | "unavailable"
}) {
  const router = useRouter()
  const [starting, setStarting] = React.useState(false)
  const pendingRef = React.useRef<{
    clientEventId: string
    idempotencyKey: string
  } | null>(null)

  if (contactAccess === "owner" || contactAccess === "unavailable") {
    return null
  }

  if (contactAccess === "anonymous") {
    return (
      <Button
        nativeButton={false}
        size="lg"
        className="marketplace-primary-action min-h-11 w-full rounded-full px-5"
        render={<a href={signInHref} />}
      >
        <MessageSquare aria-hidden="true" />
        {copy.contactProvider}
      </Button>
    )
  }

  return (
    <Button
      type="button"
      size="lg"
      className="marketplace-primary-action min-h-11 w-full rounded-full px-5"
      disabled={starting}
      onClick={() => {
        void (async () => {
          setStarting(true)
          const pending =
            pendingRef.current ??
            Object.freeze({
              clientEventId: generateClientEventId("inquiry"),
              idempotencyKey: generateInboxIdempotencyKey(),
            })
          pendingRef.current = pending

          const result = await startServiceInquiry({
            serviceId,
            clientEventId: pending.clientEventId,
            idempotencyKey: pending.idempotencyKey,
          })

          if (result.ok) {
            pendingRef.current = null
            router.push(
              `/${locale}/dashboard/messages?conversation=${encodeURIComponent(result.detail.conversationId)}`
            )
            return
          }

          if (
            result.code === "WRITE_OUTCOME_UNCERTAIN" ||
            result.code === "IDEMPOTENCY_OPERATION_IN_PROGRESS"
          ) {
            setStarting(false)
            toast.error(copy.contactProviderError)
            return
          }

          pendingRef.current = null
          toast.error(copy.contactProviderError)
          setStarting(false)
        })()
      }}
    >
      <MessageSquare aria-hidden="true" />
      {starting ? copy.contactProviderStarting : copy.contactProvider}
    </Button>
  )
}
