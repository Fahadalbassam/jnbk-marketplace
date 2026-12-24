"use client"

import { useSyncExternalStore } from "react"
import { createPortal } from "react-dom"

import {
  ContextualBrowseSearch,
  type ContextualBrowseSearchProps,
} from "@/components/jnbk/public-header/contextual-browse-search"

export const HEADER_BROWSE_SEARCH_SLOT_ID = "jnbk-header-browse-search"

function subscribeToBrowseSearchSlot(onStoreChange: () => void) {
  if (typeof document === "undefined") {
    return () => {}
  }

  const observer = new MutationObserver(onStoreChange)
  observer.observe(document.body, { childList: true, subtree: true })
  return () => observer.disconnect()
}

function getBrowseSearchSlot(): HTMLElement | null {
  if (typeof document === "undefined") {
    return null
  }
  return document.getElementById(HEADER_BROWSE_SEARCH_SLOT_ID)
}

export function BrowseSearchPortal(props: ContextualBrowseSearchProps) {
  const target = useSyncExternalStore(
    subscribeToBrowseSearchSlot,
    getBrowseSearchSlot,
    () => null
  )

  if (!target) {
    return null
  }

  return createPortal(
    <ContextualBrowseSearch variant="inline" {...props} />,
    target
  )
}
