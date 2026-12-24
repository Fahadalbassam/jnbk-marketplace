/** Theme-aware production pattern paths (case-safe; never served from `public/Brand/`). */
export const PATTERN_MARK_ON_DARK =
  "/jnbk-brand/jnbk-pattern-mark-on-dark.png" as const
export const PATTERN_MARK_ON_LIGHT =
  "/jnbk-brand/jnbk-pattern-mark-on-light.png" as const

/** Hero watermark: white mark on dark theme, black mark on light theme. */
export const HERO_PATTERN_MARK_ON_DARK = PATTERN_MARK_ON_DARK
export const HERO_PATTERN_MARK_ON_LIGHT = PATTERN_MARK_ON_LIGHT

export const PATTERN_MARK_PATHS = [
  PATTERN_MARK_ON_DARK,
  PATTERN_MARK_ON_LIGHT,
] as const

/** Tightly cropped RGBA owner-source dimensions. */
export const PATTERN_MARK_ON_DARK_SOURCE_WIDTH = 183 as const
export const PATTERN_MARK_ON_DARK_SOURCE_HEIGHT = 231 as const
export const PATTERN_MARK_ON_LIGHT_SOURCE_WIDTH = 170 as const
export const PATTERN_MARK_ON_LIGHT_SOURCE_HEIGHT = 220 as const

/** Locked display cell geometry for ImagePattern tiles. */
export const PATTERN_CELL_WIDTH = 170 as const
export const PATTERN_CELL_HEIGHT = 220 as const
export const PATTERN_ROW_COUNT = 6 as const
export const PATTERN_ROW_SHIFT = 100 as const
export const PATTERN_COLUMN_COUNT = 12 as const

/** H4.1 hero perspective values, centralized for owner visual tuning. */
export const PATTERN_PERSPECTIVE_START_SCALE = 0.72 as const
export const PATTERN_PERSPECTIVE_END_SCALE = 0.32 as const
export const PATTERN_PERSPECTIVE_MIN_SCALE = 0.28 as const
export const PATTERN_PERSPECTIVE_MAX_SCALE = 0.76 as const
export const PATTERN_PERSPECTIVE_ROW_WEIGHT = 0.68 as const
export const PATTERN_PERSPECTIVE_COLUMN_WEIGHT = 0.32 as const

export const PATTERN_LIGHT_TOP_OPACITY = 0.14 as const
export const PATTERN_LIGHT_OPACITY_DECREASE = 0.115 as const
export const PATTERN_DARK_TOP_OPACITY = 0.17 as const
export const PATTERN_DARK_OPACITY_DECREASE = 0.135 as const

/** Homepage hero watermark geometry (small tiled logos). */
export const HERO_PATTERN_IMAGE_WIDTH = 54 as const
export const HERO_PATTERN_IMAGE_HEIGHT = 68 as const
export const HERO_PATTERN_ROW_SHIFT = 32 as const
export const HERO_PATTERN_ROW_COUNT = 7 as const
export const HERO_PATTERN_COLUMN_COUNT = 48 as const
export const HERO_PATTERN_OPACITY = 0.1 as const
