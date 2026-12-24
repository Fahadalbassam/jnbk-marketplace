"use client"

import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type ReactNode,
} from "react"

import {
  createDiscoveryCartState,
  discoveryCartReducer,
} from "@/features/discovery-cart/cart-store"
import type { DiscoveryCartItem } from "@/features/discovery-cart/types"

type DiscoveryCartContextValue = {
  items: DiscoveryCartItem[]
  count: number
  addItem: (item: DiscoveryCartItem) => void
  removeItem: (id: string) => void
  clear: () => void
  contains: (id: string) => boolean
}

const DiscoveryCartContext = createContext<DiscoveryCartContextValue | null>(
  null
)

export function DiscoveryCartProvider({
  children,
  initialItems = [],
}: {
  children: ReactNode
  initialItems?: readonly DiscoveryCartItem[]
}) {
  const [state, dispatch] = useReducer(
    discoveryCartReducer,
    initialItems,
    createDiscoveryCartState
  )

  const value = useMemo<DiscoveryCartContextValue>(
    () => ({
      items: state.items,
      count: state.items.length,
      addItem: (item) => dispatch({ type: "add", item }),
      removeItem: (id) => dispatch({ type: "remove", id }),
      clear: () => dispatch({ type: "clear" }),
      contains: (id) => state.items.some((item) => item.id === id),
    }),
    [state.items]
  )

  return (
    <DiscoveryCartContext.Provider value={value}>
      {children}
    </DiscoveryCartContext.Provider>
  )
}

export function useDiscoveryCart(): DiscoveryCartContextValue {
  const context = useContext(DiscoveryCartContext)

  if (!context) {
    throw new Error(
      "useDiscoveryCart must be used within DiscoveryCartProvider"
    )
  }

  return context
}
