import * as React from "react"

import { validateMessageLinks } from "@/lib/domain/conversations/link-validation"
import { cn } from "@/lib/utils"

const HTTP_URL_PATTERN =
  /https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)}\]'`]/giu

type MessageBodySegment =
  | Readonly<{ kind: "text"; value: string }>
  | Readonly<{ kind: "link"; href: string; label: string }>

function segmentMessageBody(body: string): readonly MessageBodySegment[] {
  const segments: MessageBodySegment[] = []
  let lastIndex = 0
  for (const match of body.matchAll(HTTP_URL_PATTERN)) {
    const href = match[0]
    const index = match.index ?? 0
    if (index > lastIndex) {
      segments.push(
        Object.freeze({ kind: "text", value: body.slice(lastIndex, index) })
      )
    }
    const linkIssues = validateMessageLinks(href)
    if (linkIssues.includes("LINK_SCHEME_BLOCKED")) {
      segments.push(Object.freeze({ kind: "text", value: href }))
    } else {
      segments.push(Object.freeze({ kind: "link", href, label: href }))
    }
    lastIndex = index + href.length
  }
  if (lastIndex < body.length) {
    segments.push(
      Object.freeze({ kind: "text", value: body.slice(lastIndex) })
    )
  }
  return Object.freeze(segments)
}

export function SafeMessageBody({
  body,
  className,
}: {
  body: string
  className?: string
}) {
  const segments = React.useMemo(() => segmentMessageBody(body), [body])
  if (segments.length === 0) {
    return null
  }
  return (
    <span className={cn("whitespace-pre-wrap break-words", className)} dir="auto">
      {segments.map((segment, index) =>
        segment.kind === "text" ? (
          <React.Fragment key={`text-${index}`}>{segment.value}</React.Fragment>
        ) : (
          <a
            key={`link-${index}`}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {segment.label}
          </a>
        )
      )}
    </span>
  )
}
