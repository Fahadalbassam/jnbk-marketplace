import type {
  DiscoveryCartAction,
  DiscoveryCartItem,
  DiscoveryCartState,
} from "@/features/discovery-cart/types"

export const EMPTY_DISCOVERY_CART: DiscoveryCartState = { items: [] }

export function createDiscoveryCartState(
  initialItems: readonly DiscoveryCartItem[] = []
): DiscoveryCartState {
  const uniqueItems = new Map<string, DiscoveryCartItem>()

  for (const item of initialItems) {
    if (!uniqueItems.has(item.id)) {
      uniqueItems.set(item.id, item)
    }
  }

  return { items: Array.from(uniqueItems.values()) }
}

export function discoveryCartReducer(
  state: DiscoveryCartState,
  action: DiscoveryCartAction
): DiscoveryCartState {
  switch (action.type) {
    case "add":
      if (state.items.some((item) => item.id === action.item.id)) {
        return state
      }

      return { items: [...state.items, action.item] }
    case "remove":
      return {
        items: state.items.filter((item) => item.id !== action.id),
      }
    case "clear":
      return EMPTY_DISCOVERY_CART
  }
}
