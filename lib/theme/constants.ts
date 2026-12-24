export const THEME_STORAGE_KEY = "jnbk-theme" as const

/** First-visit default when no stored preference exists. */
export const THEME_DEFAULT = "dark" as const

export const THEME_OPTIONS = ["dark", "light", "system"] as const

export type ThemeOption = (typeof THEME_OPTIONS)[number]

/** Public header theme menu exposes only dark and light. */
export const PUBLIC_THEME_OPTIONS = ["dark", "light"] as const

export type PublicThemeOption = (typeof PUBLIC_THEME_OPTIONS)[number]
