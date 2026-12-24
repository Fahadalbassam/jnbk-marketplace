"use client"

import { useEffect, useRef } from "react"

import { replaceDocument } from "@/lib/navigation/full-document"

export function DashboardSessionRecovery({
  destination,
  label,
}: {
  destination: string
  label: string
}) {
  const replacementStarted = useRef(false)

  useEffect(() => {
    if (replacementStarted.current) {
      return
    }

    replacementStarted.current = true
    replaceDocument(destination)
  }, [destination])

  return (
    <div
      className="fixed inset-0 z-100 flex items-center justify-center bg-background px-4 text-center text-sm text-muted-foreground"
      data-dashboard-session-recovery=""
      role="status"
      aria-live="polite"
    >
      {label}
    </div>
  )
}
