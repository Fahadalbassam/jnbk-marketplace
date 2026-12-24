"use client"

import * as React from "react"
import { MessageSquare } from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import type { ConversationSummaryV1 } from "@/lib/contracts/conversations/conversation-v1"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

function initialsFromName(name: string): string {
  const trimmed = name.trim()
  return trimmed.slice(0, 1).toUpperCase() || "?"
}

function formatRelativeTime(value: string, locale: Locale): string {
  const date = new Date(value)
  const now = Date.now()
  const diffMs = now - date.getTime()
  const diffMinutes = Math.floor(diffMs / 60_000)
  if (diffMinutes < 1) {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
      0,
      "minute"
    )
  }
  if (diffMinutes < 60) {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
      -diffMinutes,
      "minute"
    )
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
      -diffHours,
      "hour"
    )
  }
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  }).format(date)
}

function ConversationRailSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 5 }).map((_, index) => (
        <Skeleton key={index} className="h-16 w-full rounded-md" />
      ))}
    </div>
  )
}

export function ConversationRail({
  copy,
  locale,
  conversations,
  selectedConversationId,
  loading,
  hasMore,
  loadingMore,
  loadMoreError,
  onSelect,
  onLoadMore,
}: {
  copy: InboxCopy
  locale: Locale
  conversations: readonly ConversationSummaryV1[]
  selectedConversationId: string | null
  loading: boolean
  hasMore: boolean
  loadingMore: boolean
  loadMoreError: boolean
  onSelect: (conversationId: string) => void
  onLoadMore: () => void
}) {
  if (loading) {
    return <ConversationRailSkeleton />
  }

  if (conversations.length === 0) {
    return (
      <Empty className="border-0">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessageSquare aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{copy.inboxEmptyTitle}</EmptyTitle>
          <EmptyDescription>{copy.inboxEmptyDescription}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <ScrollArea className="h-full min-h-0 w-full overflow-hidden">
      <div className="min-w-0">
        <ItemGroup className="min-w-0 gap-1 p-2">
          {conversations.map((conversation) => {
            const selected =
              conversation.conversationId === selectedConversationId
            return (
              <Item
                key={conversation.conversationId}
                size="sm"
                variant={selected ? "muted" : "default"}
                className={cn(
                  "w-full min-w-0 cursor-pointer rounded-md border border-transparent",
                  selected && "border-[var(--marketplace-border)] bg-muted/60"
                )}
                render={
                  <button
                    type="button"
                    aria-current={selected ? "true" : undefined}
                    onClick={() => onSelect(conversation.conversationId)}
                  />
                }
              >
                <ItemMedia variant="default">
                  <Avatar size="sm">
                    <AvatarFallback>
                      {initialsFromName(conversation.counterpart.displayName)}
                    </AvatarFallback>
                  </Avatar>
                </ItemMedia>
                <ItemContent className="min-w-0">
                  <ItemTitle className="flex min-w-0 items-center gap-2">
                    <span className="truncate" dir="auto">
                      {conversation.counterpart.displayName}
                    </span>
                  </ItemTitle>
                  <ItemDescription className="truncate" dir="auto">
                    {conversation.context.title}
                  </ItemDescription>
                  <ItemDescription className="truncate text-xs" dir="auto">
                    {conversation.lastMessagePreview}
                  </ItemDescription>
                </ItemContent>
                <ItemActions className="flex-col items-end gap-1">
                  <span className="text-[0.625rem] text-muted-foreground">
                    {formatRelativeTime(conversation.updatedAt, locale)}
                  </span>
                  {conversation.unreadCount > 0 ? (
                    <Badge
                      variant="secondary"
                      className="h-5 min-w-5 justify-center px-1.5"
                    >
                      {conversation.unreadCount > 99
                        ? "99+"
                        : conversation.unreadCount}
                    </Badge>
                  ) : null}
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
        {hasMore || loadMoreError ? (
          <div className="border-t border-[var(--marketplace-border)] p-2">
            {loadMoreError ? (
              <p className="mb-2 text-xs text-destructive" role="alert">
                {copy.inboxLoadError}
              </p>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 w-full"
              disabled={loadingMore}
              onClick={onLoadMore}
            >
              {loadingMore ? <Spinner aria-hidden="true" /> : null}
              {loadingMore
                ? copy.inboxLoadingMore
                : loadMoreError
                  ? copy.inboxRetry
                  : copy.inboxLoadMoreConversations}
            </Button>
          </div>
        ) : null}
      </div>
    </ScrollArea>
  )
}
