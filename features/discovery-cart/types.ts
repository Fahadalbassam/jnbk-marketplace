export type DiscoveryCartItem = {
  id: string
  title: string
  priceReference: string
  location: string
  category: string
}

export type DiscoveryCartState = {
  items: DiscoveryCartItem[]
}

export type DiscoveryCartAction =
  | { type: "add"; item: DiscoveryCartItem }
  | { type: "remove"; id: string }
  | { type: "clear" }
