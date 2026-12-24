"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"

import { ConversationRail } from "@/components/jnbk/inbox/conversation-rail"
import { ConversationThread } from "@/components/jnbk/inbox/conversation-thread"
import { ManagedOfferWorkspace } from "@/components/jnbk/inbox/managed-offer-workspace"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import { appendUniqueInboxPage } from "@/features/inbox/pagination"
import { useInboxRealtime } from "@/features/inbox/realtime/use-inbox-realtime"
import { recoverInboxMessages } from "@/features/inbox/realtime/recover-messages"
import {
  getConversationDetail,
  listConversations,
  listMessages,
} from "@/features/inbox/inbox-api-client"
import type {
  ConversationDetailV1,
  ConversationSummaryV1,
  MessageV1,
} from "@/lib/contracts/conversations/conversation-v1"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

type MobilePane = "list" | "thread"

type RailLoadState =
  | Readonly<{ status: "loading" }>
  | Readonly<{
      status: "ready"
      conversations: readonly ConversationSummaryV1[]
      nextCursor: string | null
      hasMore: boolean
    }>

type ThreadLoadState =
  | Readonly<{ status: "loading"; conversationId: string }>
  | Readonly<{
      status: "ready"
      conversationId: string
      detail: ConversationDetailV1
      messages: readonly MessageV1[]
      nextCursor: string | null
      hasMore: boolean
    }>
  | Readonly<{ status: "unavailable"; conversationId: string }>

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = React.useState(false)
  React.useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [query])
  return matches
}

function parseConversationId(value: string | null): string | null {
  if (
    value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      value.toLowerCase()
    )
  ) {
    return value.toLowerCase()
  }
  return null
}

export function InboxPageClient({
  locale,
  copy,
  initialConversationId,
}: {
  locale: Locale
  copy: InboxCopy
  initialConversationId: string | null
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const isDesktop = useMediaQuery("(min-width: 1024px)")
  const isTablet = useMediaQuery("(min-width: 768px)")

  const selectedConversationId =
    parseConversationId(searchParams.get("conversation")) ??
    initialConversationId

  const [railState, setRailState] = React.useState<RailLoadState>({
    status: "loading",
  })
  const [threadState, setThreadState] = React.useState<ThreadLoadState | null>(
    null
  )
  const [mobilePane, setMobilePane] = React.useState<MobilePane>(
    selectedConversationId ? "thread" : "list"
  )
  const [loadingMoreConversations, setLoadingMoreConversations] =
    React.useState(false)
  const [conversationPaginationError, setConversationPaginationError] =
    React.useState(false)
  const [loadingMoreMessages, setLoadingMoreMessages] = React.useState(false)
  const [messagePaginationError, setMessagePaginationError] =
    React.useState(false)
  const railRequestRef = React.useRef(0)
  const threadRequestRef = React.useRef(0)
  const railPageRequestRef = React.useRef(0)
  const messagePageRequestRef = React.useRef(0)
  const realtimeThreadRef = React.useRef(threadState)
  React.useEffect(() => {
    realtimeThreadRef.current = threadState
  }, [threadState])

  const refreshRail = React.useCallback(async (signal?: AbortSignal) => {
    const requestId = railRequestRef.current + 1
    railRequestRef.current = requestId
    railPageRequestRef.current += 1
    const result = await listConversations(signal ? { signal } : {})
    if (railRequestRef.current !== requestId || signal?.aborted) return
    setLoadingMoreConversations(false)
    setConversationPaginationError(false)
    if (result.ok) {
      setRailState({
        status: "ready",
        conversations: result.page.items,
        nextCursor: result.page.nextCursor,
        hasMore: result.page.hasMore,
      })
      return
    }
    setRailState({
      status: "ready",
      conversations: [],
      nextCursor: null,
      hasMore: false,
    })
  }, [])

  const loadThread = React.useCallback(async (conversationId: string) => {
    const requestId = threadRequestRef.current + 1
    threadRequestRef.current = requestId
    messagePageRequestRef.current += 1
    setLoadingMoreMessages(false)
    setMessagePaginationError(false)
    setThreadState((previous) =>
      previous?.status === "ready" && previous.conversationId === conversationId
        ? previous
        : { status: "loading", conversationId }
    )
    const [detailResult, messagesResult] = await Promise.all([
      getConversationDetail(conversationId),
      listMessages({ conversationId, limit: 50 }),
    ])
    if (threadRequestRef.current !== requestId) return
    if (!detailResult.ok || !messagesResult.ok) {
      setThreadState({ status: "unavailable", conversationId })
      return
    }
    setThreadState({
      status: "ready",
      conversationId,
      detail: detailResult.detail,
      messages: messagesResult.page.items,
      nextCursor: messagesResult.page.nextCursor,
      hasMore: messagesResult.page.hasMore,
    })
  }, [])

  React.useEffect(() => {
    let cancelled = false
    const requestId = railRequestRef.current + 1
    railRequestRef.current = requestId
    railPageRequestRef.current += 1
    void listConversations().then((result) => {
      if (cancelled || railRequestRef.current !== requestId) return
      setLoadingMoreConversations(false)
      setConversationPaginationError(false)
      if (result.ok) {
        setRailState({
          status: "ready",
          conversations: result.page.items,
          nextCursor: result.page.nextCursor,
          hasMore: result.page.hasMore,
        })
        return
      }
      setRailState({
        status: "ready",
        conversations: [],
        nextCursor: null,
        hasMore: false,
      })
    })
    return () => {
      cancelled = true
    }
  }, [])

  React.useEffect(() => {
    if (!selectedConversationId) {
      threadRequestRef.current += 1
      return
    }
    let cancelled = false
    const conversationId = selectedConversationId
    const requestId = threadRequestRef.current + 1
    threadRequestRef.current = requestId
    messagePageRequestRef.current += 1
    void Promise.all([
      getConversationDetail(conversationId),
      listMessages({ conversationId, limit: 50 }),
    ]).then(([detailResult, messagesResult]) => {
      if (cancelled || threadRequestRef.current !== requestId) return
      setLoadingMoreMessages(false)
      setMessagePaginationError(false)
      if (!detailResult.ok || !messagesResult.ok) {
        setThreadState({ status: "unavailable", conversationId })
        return
      }
      setThreadState({
        status: "ready",
        conversationId,
        detail: detailResult.detail,
        messages: messagesResult.page.items,
        nextCursor: messagesResult.page.nextCursor,
        hasMore: messagesResult.page.hasMore,
      })
    })
    return () => {
      cancelled = true
    }
  }, [selectedConversationId])

  const loadMoreConversations = React.useCallback(async () => {
    if (
      railState.status !== "ready" ||
      !railState.hasMore ||
      !railState.nextCursor ||
      loadingMoreConversations
    ) {
      return
    }
    const cursor = railState.nextCursor
    const requestId = railPageRequestRef.current + 1
    railPageRequestRef.current = requestId
    setLoadingMoreConversations(true)
    setConversationPaginationError(false)
    const result = await listConversations({ cursor })
    if (railPageRequestRef.current !== requestId) return
    setLoadingMoreConversations(false)
    if (!result.ok) {
      setConversationPaginationError(true)
      return
    }
    setRailState((current) => {
      if (current.status !== "ready" || current.nextCursor !== cursor) {
        return current
      }
      return {
        status: "ready",
        conversations: appendUniqueInboxPage(
          current.conversations,
          result.page.items,
          (conversation) => conversation.conversationId
        ),
        nextCursor: result.page.nextCursor,
        hasMore: result.page.hasMore,
      }
    })
  }, [loadingMoreConversations, railState])

  const loadMoreMessages = React.useCallback(async () => {
    if (
      threadState?.status !== "ready" ||
      !threadState.hasMore ||
      !threadState.nextCursor ||
      loadingMoreMessages
    ) {
      return
    }
    const conversationId = threadState.conversationId
    const cursor = threadState.nextCursor
    const requestId = messagePageRequestRef.current + 1
    messagePageRequestRef.current = requestId
    setLoadingMoreMessages(true)
    setMessagePaginationError(false)
    const result = await listMessages({ conversationId, cursor, limit: 50 })
    if (messagePageRequestRef.current !== requestId) return
    setLoadingMoreMessages(false)
    if (!result.ok) {
      setMessagePaginationError(true)
      return
    }
    setThreadState((current) => {
      if (
        current?.status !== "ready" ||
        current.conversationId !== conversationId ||
        current.nextCursor !== cursor
      ) {
        return current
      }
      return {
        status: "ready",
        conversationId,
        detail: current.detail,
        messages: appendUniqueInboxPage(
          current.messages,
          result.page.items,
          (message) => message.messageId
        ),
        nextCursor: result.page.nextCursor,
        hasMore: result.page.hasMore,
      }
    })
  }, [loadingMoreMessages, threadState])

  const selectConversation = React.useCallback(
    (conversationId: string) => {
      if (!isDesktop && !isTablet) {
        setMobilePane("thread")
      }
      const params = new URLSearchParams(searchParams.toString())
      params.set("conversation", conversationId)
      router.replace(`/${locale}/dashboard/messages?${params.toString()}`, {
        scroll: false,
      })
    },
    [isDesktop, isTablet, locale, router, searchParams]
  )

  const refreshThreadAndRail = React.useCallback(async () => {
    await Promise.all([
      refreshRail(),
      selectedConversationId
        ? loadThread(selectedConversationId)
        : Promise.resolve(),
    ])
  }, [loadThread, refreshRail, selectedConversationId])

  const recoverRealtime = React.useCallback(
    async (signal: AbortSignal) => {
      const current = realtimeThreadRef.current
      const conversationId = selectedConversationId
      const requestId = threadRequestRef.current
      let continueCursorRecovery = false
      await Promise.all([
        refreshRail(signal),
        (async () => {
          if (
            !conversationId ||
            current?.status !== "ready" ||
            current.conversationId !== conversationId
          )
            return
          const [detail, recovered] = await Promise.all([
            getConversationDetail(conversationId, signal),
            recoverInboxMessages(
              conversationId,
              current.messages,
              listMessages,
              signal,
              current.hasMore ? current.nextCursor : null
            ),
          ])
          if (threadRequestRef.current !== requestId || signal.aborted) return
          if (!detail.ok || !recovered.ok) {
            const denied = [detail, recovered].some(
              (result) =>
                !result.ok &&
                [
                  "AUTHORIZATION_DENIED",
                  "RESOURCE_NOT_FOUND",
                  "CONVERSATION_UNAVAILABLE",
                ].includes(result.code)
            )
            if (denied)
              setThreadState({ status: "unavailable", conversationId })
            return
          }
          continueCursorRecovery = recovered.hasMore
          setThreadState((latest) => {
            if (
              latest?.status !== "ready" ||
              latest.conversationId !== conversationId ||
              latest.detail.version > detail.detail.version
            )
              return latest
            const merged = appendUniqueInboxPage(
              recovered.messages,
              latest.messages,
              (message) => message.messageId
            )
            return {
              status: "ready",
              conversationId,
              detail: detail.detail,
              messages: [...merged].sort((a, b) => a.sequence - b.sequence),
              nextCursor: recovered.nextCursor,
              hasMore: recovered.hasMore,
            }
          })
        })(),
      ])
      return continueCursorRecovery
    },
    [refreshRail, selectedConversationId]
  )

  const conversations =
    railState.status === "ready" ? railState.conversations : []
  const railLoading = railState.status === "loading"
  const hasMoreConversations = railState.status === "ready" && railState.hasMore
  const showSplit = isDesktop || isTablet
  const showMobileThread = !showSplit && mobilePane === "thread"
  const showMobileList = !showSplit && mobilePane === "list"
  const realtime = useInboxRealtime(
    showSplit || showMobileThread ? selectedConversationId : null,
    recoverRealtime
  )

  const threadMatchesSelection =
    selectedConversationId !== null &&
    threadState?.conversationId === selectedConversationId
  const threadDetail =
    threadMatchesSelection && threadState?.status === "ready"
      ? threadState.detail
      : null
  const threadMessages =
    threadMatchesSelection && threadState?.status === "ready"
      ? threadState.messages
      : []
  const hasMoreMessages =
    threadMatchesSelection && threadState?.status === "ready"
      ? threadState.hasMore
      : false
  const threadLoading =
    selectedConversationId !== null &&
    (!threadMatchesSelection || threadState?.status === "loading")
  const threadUnavailable =
    threadMatchesSelection && threadState?.status === "unavailable"

  return (
    <ManagedOfferWorkspace
      key={selectedConversationId ?? "none"}
      conversationId={selectedConversationId}
      version={threadDetail?.version ?? 0}
      recoveryEpoch={realtime.recoveryEpoch}
      locale={locale}
      onRefresh={refreshThreadAndRail}
    >
      <WorkspaceCard
        className={cn(
          "overflow-hidden p-0",
          "h-[min(72dvh,calc(100dvh-12rem))] min-h-[28rem]"
        )}
      >
        {showSplit ? (
          <ResizablePanelGroup
            orientation="horizontal"
            className="h-full min-h-0"
          >
            <ResizablePanel
              defaultSize="30%"
              minSize="18rem"
              maxSize="26rem"
              className="min-w-0 border-e border-[var(--marketplace-border)]"
            >
              <ConversationRail
                copy={copy}
                locale={locale}
                conversations={conversations}
                selectedConversationId={selectedConversationId}
                loading={railLoading}
                hasMore={hasMoreConversations}
                loadingMore={loadingMoreConversations}
                loadMoreError={conversationPaginationError}
                onSelect={selectConversation}
                onLoadMore={() => void loadMoreConversations()}
              />
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel
              defaultSize="70%"
              minSize="20rem"
              className="min-w-0"
            >
              {selectedConversationId ? (
                <ConversationThread
                  key={selectedConversationId}
                  realtime={realtime}
                  copy={copy}
                  locale={locale}
                  detail={threadDetail}
                  messages={threadMessages}
                  loading={threadLoading}
                  unavailable={threadUnavailable}
                  hasMoreMessages={hasMoreMessages}
                  loadingMoreMessages={loadingMoreMessages}
                  loadMoreMessagesError={messagePaginationError}
                  showBack={false}
                  onBack={() => undefined}
                  onLoadMoreMessages={() => void loadMoreMessages()}
                  onReadReceiptAcknowledged={refreshRail}
                  onRefresh={refreshThreadAndRail}
                />
              ) : (
                <Empty className="h-full border-0">
                  <EmptyHeader>
                    <EmptyTitle>{copy.inboxNoSelectionTitle}</EmptyTitle>
                    <EmptyDescription>
                      {copy.inboxNoSelectionDescription}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <div className="relative h-full min-h-0">
            <div
              className={cn(
                "absolute inset-0 flex min-h-0 flex-col",
                showMobileList ? "visible" : "pointer-events-none invisible"
              )}
              aria-hidden={!showMobileList}
            >
              <ConversationRail
                copy={copy}
                locale={locale}
                conversations={conversations}
                selectedConversationId={selectedConversationId}
                loading={railLoading}
                hasMore={hasMoreConversations}
                loadingMore={loadingMoreConversations}
                loadMoreError={conversationPaginationError}
                onSelect={selectConversation}
                onLoadMore={() => void loadMoreConversations()}
              />
            </div>
            <div
              className={cn(
                "absolute inset-0 flex min-h-0 flex-col",
                showMobileThread ? "visible" : "pointer-events-none invisible"
              )}
              aria-hidden={!showMobileThread}
            >
              {selectedConversationId ? (
                <ConversationThread
                  key={selectedConversationId}
                  realtime={realtime}
                  active={showMobileThread}
                  copy={copy}
                  locale={locale}
                  detail={threadDetail}
                  messages={threadMessages}
                  loading={threadLoading}
                  unavailable={threadUnavailable}
                  hasMoreMessages={hasMoreMessages}
                  loadingMoreMessages={loadingMoreMessages}
                  loadMoreMessagesError={messagePaginationError}
                  showBack
                  onBack={() => {
                    setMobilePane("list")
                    router.replace(`/${locale}/dashboard/messages`, {
                      scroll: false,
                    })
                  }}
                  onLoadMoreMessages={() => void loadMoreMessages()}
                  onReadReceiptAcknowledged={refreshRail}
                  onRefresh={refreshThreadAndRail}
                />
              ) : (
                <Empty className="h-full border-0">
                  <EmptyHeader>
                    <EmptyTitle>{copy.inboxNoSelectionTitle}</EmptyTitle>
                    <EmptyDescription>
                      {copy.inboxNoSelectionDescription}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          </div>
        )}
      </WorkspaceCard>
    </ManagedOfferWorkspace>
  )
}
