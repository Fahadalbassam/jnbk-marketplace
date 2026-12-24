"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, ExternalLink } from "lucide-react"

import { InboxMessageList } from "@/components/jnbk/inbox/inbox-message-list"
import { MessageComposer } from "@/components/jnbk/inbox/message-composer"
import { ManagedOfferToolbar } from "@/components/jnbk/inbox/managed-offer-workspace"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import type { InboxRealtime } from "@/features/inbox/realtime/use-inbox-realtime"
import type {
  ConversationDetailV1,
  MessageV1,
  ReadReceiptResultV1,
} from "@/lib/contracts/conversations/conversation-v1"
import type { Locale } from "@/lib/i18n/locales"

function initialsFromName(name: string): string {
  const trimmed = name.trim()
  return trimmed.slice(0, 1).toUpperCase() || "?"
}

export function ConversationThread({
  copy,
  locale,
  detail,
  messages,
  loading,
  unavailable,
  hasMoreMessages,
  loadingMoreMessages,
  loadMoreMessagesError,
  showBack,
  onBack,
  onLoadMoreMessages,
  onReadReceiptAcknowledged,
  onRefresh,
  realtime,
  active = true,
}: {
  copy: InboxCopy
  locale: Locale
  detail: ConversationDetailV1 | null
  messages: readonly MessageV1[]
  loading: boolean
  unavailable: boolean
  hasMoreMessages: boolean
  loadingMoreMessages: boolean
  loadMoreMessagesError: boolean
  showBack: boolean
  onBack: () => void
  onLoadMoreMessages: () => void
  onReadReceiptAcknowledged: () => Promise<void>
  onRefresh: () => Promise<void>
  realtime?: InboxRealtime
  active?: boolean
}) {
  const [readReceiptUnread, setReadReceiptUnread] = React.useState<{
    detail: ConversationDetailV1 | null
    count: number
  } | null>(null)
  const unreadCount =
    readReceiptUnread?.detail === detail
      ? readReceiptUnread.count
      : (detail?.unreadCount ?? 0)
  const acknowledged = React.useCallback(
    (receipt: ReadReceiptResultV1) => {
      setReadReceiptUnread({ detail, count: receipt.unreadCount })
      void onReadReceiptAcknowledged()
    },
    [detail, onReadReceiptAcknowledged]
  )

  if (unavailable) {
    return (
      <Empty className="h-full border-0">
        <EmptyHeader>
          <EmptyTitle>{copy.inboxThreadUnavailable}</EmptyTitle>
          <EmptyDescription>{copy.inboxLoadError}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  if (!detail) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center gap-3 border-b border-[var(--marketplace-border)] px-3 py-3 sm:px-4">
          {showBack ? <Skeleton className="size-8 rounded-md" /> : null}
          <Skeleton className="size-9 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-[var(--marketplace-border)] px-3 py-3 sm:px-4">
        {showBack ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={copy.inboxBackToList}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
          </Button>
        ) : null}
        <Avatar size="default">
          <AvatarFallback>
            {initialsFromName(detail.counterpart.displayName)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold" dir="auto">
              {detail.counterpart.displayName}
            </h2>
            {unreadCount > 0 ? (
              <Badge variant="secondary">{unreadCount}</Badge>
            ) : null}
          </div>
          <p className="truncate text-xs text-muted-foreground" dir="auto">
            {detail.context.title}
          </p>
          <div
            className="min-h-5"
            aria-live="polite"
            aria-atomic="true"
            data-inbox-realtime-status
          >
            {active && realtime?.typing ? (
              <Badge variant="secondary">{copy.inboxTyping}</Badge>
            ) : active && realtime?.connected ? (
              <Badge variant="outline">
                {copy.inboxConnectedToConversation}
              </Badge>
            ) : null}
          </div>
        </div>
        <Button
          nativeButton={false}
          variant="outline"
          size="sm"
          className="hidden shrink-0 sm:inline-flex"
          render={
            <Link href={`/${locale}/services/${detail.context.serviceId}`} />
          }
        >
          <ExternalLink aria-hidden="true" />
          {copy.inboxViewService}
        </Button>
      </header>

      <ManagedOfferToolbar />

      <div className="flex min-h-0 flex-1 flex-col bg-[var(--marketplace-inset,rgba(0,0,0,0.02))]">
        <InboxMessageList
          copy={copy}
          locale={locale}
          detail={detail}
          messages={messages}
          unreadCount={unreadCount}
          hasMore={hasMoreMessages}
          loadingMore={loadingMoreMessages}
          loadMoreError={loadMoreMessagesError}
          onLoadMore={onLoadMoreMessages}
          viewedReceipt={{
            active: active && !loading && !unavailable,
            commands: realtime?.commands,
            onAcknowledged: acknowledged,
            recoveryEpoch: realtime?.recoveryEpoch,
          }}
        />
      </div>

      <Separator />
      <div className="shrink-0 p-3 sm:p-4">
        <MessageComposer
          copy={copy}
          conversationId={detail.conversationId}
          expectedConversationVersion={detail.version}
          onSent={onRefresh}
          onVersionConflict={() => void onRefresh()}
          realtime={realtime}
          disabled={!active || detail.state !== "active"}
        />
      </div>
    </div>
  )
}
