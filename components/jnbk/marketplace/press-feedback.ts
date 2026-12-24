/**
 * Neither legacy ref contains an explicit cart-button press transform.
 * This is the owner-approved bounded fallback: 100ms ease-out to 0.94,
 * disabled when the user requests reduced motion.
 */
export const MARKETPLACE_PRESS_FEEDBACK_CLASS =
  "active:not-aria-[haspopup]:translate-y-0 motion-safe:transition-transform motion-safe:duration-100 motion-safe:ease-out motion-safe:active:scale-[0.94] motion-reduce:transform-none"

export const MARKETPLACE_CART_PRESS_SOURCE =
  "owner-approved fallback after no cart press transform was found in pivot/trust-discovery-platform or JNBKsa"
