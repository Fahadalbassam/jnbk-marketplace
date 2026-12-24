import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { InboxPageClient } from "@/components/jnbk/inbox/inbox-page-client"
import { WorkspacePage } from "@/components/jnbk/dashboard/workspace-surface"
import { Spinner } from "@/components/ui/spinner"
import type { InboxCopy } from "@/features/inbox/inbox-copy"
import { getDashboardRouteMetadata } from "@/lib/i18n/dashboard-route-metadata"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getDashboardRouteMetadata(params, "messages")
}

function InboxLoadingFallback({ label }: { label: string }) {
  return (
    <div className="flex min-h-[28rem] items-center justify-center rounded-[6px] border border-[var(--marketplace-border)]">
      <Spinner aria-label={label} />
    </div>
  )
}

export default async function DashboardMessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ conversation?: string }>
}) {
  const { locale: localeParam } = await params
  const query = await searchParams

  if (!isLocale(localeParam)) {
    notFound()
  }

  const dictionary = await getDictionary(localeParam)
  const copy: InboxCopy = {
    inboxTitle: dictionary.inboxTitle,
    inboxDescription: dictionary.inboxDescription,
    inboxEmptyTitle: dictionary.inboxEmptyTitle,
    inboxEmptyDescription: dictionary.inboxEmptyDescription,
    inboxNoSelectionTitle: dictionary.inboxNoSelectionTitle,
    inboxNoSelectionDescription: dictionary.inboxNoSelectionDescription,
    inboxThreadUnavailable: dictionary.inboxThreadUnavailable,
    inboxLoadError: dictionary.inboxLoadError,
    inboxRetry: dictionary.inboxRetry,
    inboxLoadMoreConversations: dictionary.inboxLoadMoreConversations,
    inboxLoadMoreMessages: dictionary.inboxLoadMoreMessages,
    inboxLoadingMore: dictionary.inboxLoadingMore,
    inboxBackToList: dictionary.inboxBackToList,
    inboxSend: dictionary.inboxSend,
    inboxSending: dictionary.inboxSending,
    inboxTyping: dictionary.inboxTyping,
    inboxConnectedToConversation: dictionary.inboxConnectedToConversation,
    inboxSendError: dictionary.inboxSendError,
    inboxMessagePlaceholder: dictionary.inboxMessagePlaceholder,
    inboxUnreadMarker: dictionary.inboxUnreadMarker,
    inboxViewService: dictionary.inboxViewService,
    inboxAttachmentUnavailable: dictionary.inboxAttachmentUnavailable,
    inboxPaymentDiversionError: dictionary.inboxPaymentDiversionError,
    inboxVersionConflict: dictionary.inboxVersionConflict,
    contactProvider: dictionary.contactProvider,
    contactProviderStarting: dictionary.contactProviderStarting,
    contactProviderError: dictionary.contactProviderError,
    previewLoadingLabel: dictionary.previewLoadingLabel,
  }

  const initialConversationId =
    typeof query.conversation === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      query.conversation.toLowerCase()
    )
      ? query.conversation.toLowerCase()
      : null

  return (
    <WorkspacePage title={copy.inboxTitle} description={copy.inboxDescription}>
      <Suspense
        fallback={<InboxLoadingFallback label={copy.previewLoadingLabel} />}
      >
        <InboxPageClient
          locale={localeParam}
          copy={copy}
          initialConversationId={initialConversationId}
        />
      </Suspense>
    </WorkspacePage>
  )
}
