/** Production wordmark paths (case-safe; not `public/Brand/`). */
export const WORDMARK_ON_DARK = "/jnbk-brand/jnbk-wordmark-on-dark.png" as const
export const WORDMARK_ON_LIGHT = "/jnbk-brand/jnbk-wordmark-on-light.png" as const

/** Cropped production dimensions (see H3 polish crop bounds in agent run note). */
export const WORDMARK_INTRINSIC_WIDTH = 425 as const
export const WORDMARK_INTRINSIC_HEIGHT = 327 as const

export const WORDMARK_PATHS = [WORDMARK_ON_DARK, WORDMARK_ON_LIGHT] as const
