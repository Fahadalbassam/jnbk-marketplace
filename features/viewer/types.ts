export type ViewerPresentation =
  | Readonly<{ status: "guest" }>
  | Readonly<{ status: "authenticated" }>
  | Readonly<{ status: "unavailable" }>

export const GUEST_VIEWER: ViewerPresentation = Object.freeze({
  status: "guest",
})

export const AUTHENTICATED_VIEWER: ViewerPresentation = Object.freeze({
  status: "authenticated",
})

export const UNAVAILABLE_VIEWER: ViewerPresentation = Object.freeze({
  status: "unavailable",
})
