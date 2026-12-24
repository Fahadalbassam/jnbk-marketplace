"use client"

import * as React from "react"
import { Download, FileText } from "lucide-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment"
import type { MessageAttachmentV1 } from "@/lib/contracts/conversations/conversation-v1"
import type { Locale } from "@/lib/i18n/locales"

function formatFileSize(bytes: number, locale: Locale): string {
  if (bytes < 1024) {
    return `${new Intl.NumberFormat(locale).format(bytes)} B`
  }
  if (bytes < 1024 * 1024) {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`
}

function isImageAttachment(contentType: string): boolean {
  return contentType.startsWith("image/")
}

export function InboxAttachmentCard({
  attachment,
  unavailableLabel,
  locale,
}: {
  attachment: MessageAttachmentV1
  unavailableLabel: string
  locale: Locale
}) {
  const [unavailable, setUnavailable] = React.useState(false)
  const isImage = isImageAttachment(attachment.contentType)

  if (unavailable) {
    return (
      <Attachment state="error" size="sm" orientation="horizontal">
        <AttachmentMedia variant="icon">
          <FileText aria-hidden="true" />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{unavailableLabel}</AttachmentTitle>
        </AttachmentContent>
      </Attachment>
    )
  }

  return (
    <Attachment state="done" size="sm" orientation={isImage ? "vertical" : "horizontal"}>
      <AttachmentMedia variant={isImage ? "image" : "icon"}>
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={attachment.deliveryUrl}
            alt={attachment.filename}
            onError={() => setUnavailable(true)}
          />
        ) : (
          <FileText aria-hidden="true" />
        )}
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle dir="auto">{attachment.filename}</AttachmentTitle>
        <AttachmentDescription>
          {formatFileSize(attachment.sizeBytes, locale)}
        </AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction
          nativeButton={false}
          render={
            <a
              href={attachment.deliveryUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={attachment.filename}
            />
          }
        >
          <Download aria-hidden="true" />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}
