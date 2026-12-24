"use client"

import * as React from "react"
import { ViewedMessageReceipt } from "@/components/jnbk/inbox/viewed-message-receipt"
import { ManagedOfferMessageCard } from "@/components/jnbk/inbox/managed-offer-workspace"

import { InboxAttachmentCard } from "@/components/jnbk/inbox/inbox-attachment-card"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { AttachmentGroup } from "@/components/ui/attachment"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Marker, MarkerContent } from "@/components/ui/marker"
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { SafeMessageBody } from "@/features/inbox/safe-message-body"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import type {
  ConversationDetailV1,
  MessageV1,
} from "@/lib/contracts/conversations/conversation-v1"
import type { Locale } from "@/lib/i18n/locales"

function initialsFromName(name: string): string {
  const trimmed = name.trim()
  return trimmed.slice(0, 1).toUpperCase() || "?"
}

function formatMessageTime(value: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value))
}

function formatDateMarker(value: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(value))
}

function isSameDay(a: string, b: string): boolean {
  const left = new Date(a)
  const right = new Date(b)
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

function isOutgoingMessage(
  message: MessageV1,
  counterpartRole: ConversationDetailV1["counterpart"]["role"]
): boolean {
  return message.sender.role !== counterpartRole
}

function computeUnreadBoundaryIndex(
  messages: readonly MessageV1[],
  unreadCount: number,
  counterpartRole: ConversationDetailV1["counterpart"]["role"]
): number | null {
  if (unreadCount <= 0) return null
  const incomingIndexes = messages
    .map((message, index) =>
      isOutgoingMessage(message, counterpartRole) ? -1 : index
    )
    .filter((index) => index >= 0)
  if (incomingIndexes.length === 0) return null
  const boundary = incomingIndexes.at(-unreadCount)
  return boundary ?? incomingIndexes[0] ?? null
}

export function InboxMessageList({
  copy,
  locale,
  detail,
  messages,
  unreadCount,
  hasMore,
  loadingMore,
  loadMoreError,
  onLoadMore,
  viewedReceipt,
}: {
  copy: InboxCopy
  locale: Locale
  detail: ConversationDetailV1
  messages: readonly MessageV1[]
  unreadCount: number
  hasMore: boolean
  loadingMore: boolean
  loadMoreError: boolean
  onLoadMore: () => void
  viewedReceipt?: Omit<
    React.ComponentProps<typeof ViewedMessageReceipt>,
    "detail" | "messages"
  >
}) {
  const unreadBoundaryIndex = React.useMemo(
    () =>
      computeUnreadBoundaryIndex(
        messages,
        unreadCount,
        detail.counterpart.role
      ),
    [detail.counterpart.role, messages, unreadCount]
  )

  return (
    <MessageScrollerProvider>
      {viewedReceipt ? (
        <ViewedMessageReceipt
          {...viewedReceipt}
          detail={detail}
          messages={messages}
        />
      ) : null}
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport aria-label={copy.inboxTitle}>
          <MessageScrollerContent className="gap-4 px-3 py-4 sm:px-4">
            {messages.map((message, index) => {
              const outgoing = isOutgoingMessage(
                message,
                detail.counterpart.role
              )
              const previous = messages[index - 1]
              const showDateMarker =
                !previous || !isSameDay(previous.createdAt, message.createdAt)
              const showUnreadMarker = unreadBoundaryIndex === index

              return (
                <React.Fragment key={message.messageId}>
                  {showDateMarker ? (
                    <MessageScrollerItem>
                      <Marker variant="separator">
                        <MarkerContent>
                          {formatDateMarker(message.createdAt, locale)}
                        </MarkerContent>
                      </Marker>
                    </MessageScrollerItem>
                  ) : null}
                  {showUnreadMarker ? (
                    <MessageScrollerItem>
                      <Marker variant="separator">
                        <MarkerContent>{copy.inboxUnreadMarker}</MarkerContent>
                      </Marker>
                    </MessageScrollerItem>
                  ) : null}
                  <MessageScrollerItem
                    messageId={message.messageId}
                    scrollAnchor
                  >
                    <MessageGroup className="max-w-full">
                      <Message align={outgoing ? "end" : "start"}>
                        {!outgoing ? (
                          <MessageAvatar>
                            <Avatar size="sm">
                              <AvatarFallback>
                                {initialsFromName(message.sender.displayName)}
                              </AvatarFallback>
                            </Avatar>
                          </MessageAvatar>
                        ) : null}
                        <MessageContent className="max-w-[min(100%,28rem)]">
                          {!outgoing ? (
                            <MessageHeader dir="auto">
                              {message.sender.displayName}
                            </MessageHeader>
                          ) : null}
                          <Bubble
                            variant={outgoing ? "default" : "muted"}
                            align={outgoing ? "end" : "start"}
                          >
                            <BubbleContent>
                              {message.structuredReference ? (
                                <ManagedOfferMessageCard
                                  reference={message.structuredReference}
                                />
                              ) : message.body.trim().length > 0 ? (
                                <SafeMessageBody body={message.body} />
                              ) : null}
                              {message.attachments.length > 0 ? (
                                <AttachmentGroup className="mt-2">
                                  {message.attachments.map((attachment) => (
                                    <InboxAttachmentCard
                                      key={attachment.attachmentId}
                                      attachment={attachment}
                                      unavailableLabel={
                                        copy.inboxAttachmentUnavailable
                                      }
                                      locale={locale}
                                    />
                                  ))}
                                </AttachmentGroup>
                              ) : null}
                            </BubbleContent>
                          </Bubble>
                          <MessageFooter>
                            {formatMessageTime(message.createdAt, locale)}
                          </MessageFooter>
                        </MessageContent>
                      </Message>
                    </MessageGroup>
                  </MessageScrollerItem>
                </React.Fragment>
              )
            })}
            {hasMore || loadMoreError ? (
              <MessageScrollerItem>
                <div className="flex flex-col items-center gap-2 py-2">
                  {loadMoreError ? (
                    <p className="text-xs text-destructive" role="alert">
                      {copy.inboxLoadError}
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={loadingMore}
                    onClick={onLoadMore}
                  >
                    {loadingMore ? <Spinner aria-hidden="true" /> : null}
                    {loadingMore
                      ? copy.inboxLoadingMore
                      : loadMoreError
                        ? copy.inboxRetry
                        : copy.inboxLoadMoreMessages}
                  </Button>
                </div>
              </MessageScrollerItem>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton direction="end" />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
