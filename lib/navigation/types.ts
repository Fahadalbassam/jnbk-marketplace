export type NavRouteDescriptor = {
  kind: "route"
  id: string
  labelKey: string
  href: string
  enabled: boolean
}

export type NavGroupDescriptor = {
  kind: "group"
  id: string
  labelKey: string
  children: NavDescriptor[]
  enabled: boolean
}

export type NavDescriptor = NavRouteDescriptor | NavGroupDescriptor

export function isNavGroup(
  descriptor: NavDescriptor
): descriptor is NavGroupDescriptor {
  return descriptor.kind === "group"
}
