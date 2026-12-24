import type { CSSProperties } from "react"

import {
  HERO_PATTERN_MARK_ON_DARK,
  HERO_PATTERN_MARK_ON_LIGHT,
} from "@/lib/brand/pattern-mark-paths"
import styles from "@/components/jnbk/pattern/jnbk-hero-pattern.module.css"
import { cn } from "@/lib/utils"

export type JnbkHeroPatternProps = {
  imageWidth?: number
  imageHeight?: number
  rowShift?: number
  opacity?: number
  rows?: number
  columns?: number
  className?: string
}

export function computeHeroPatternImagesPerRow({
  columns,
  rows,
  rowShift,
  imageWidth,
}: {
  columns: number
  rows: number
  rowShift: number
  imageWidth: number
}): number {
  const extraColumns = Math.ceil(((rows - 1) * rowShift) / imageWidth) + 3

  return columns + extraColumns * 2
}

export function JnbkHeroPattern({
  imageWidth = 54,
  imageHeight = 68,
  rowShift = 32,
  opacity = 0.1,
  rows = 7,
  columns = 24,
  className = "",
}: JnbkHeroPatternProps) {
  const extraColumns = Math.ceil(((rows - 1) * rowShift) / imageWidth) + 3
  const imagesPerRow = computeHeroPatternImagesPerRow({
    columns,
    rows,
    rowShift,
    imageWidth,
  })

  return (
    <div
      className={cn(styles.viewport, className)}
      data-jnbk-hero-pattern=""
      style={
        {
          "--pattern-extra-width": `${extraColumns * imageWidth}px`,
          ...(opacity !== 0.1 ? { "--pattern-opacity": opacity } : {}),
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <div className={styles.pattern}>
        {Array.from({ length: rows }, (_, rowIndex) => (
          <div
            className={styles.row}
            key={rowIndex}
            data-jnbk-hero-pattern-row={rowIndex}
            style={
              {
                "--pattern-row-index": rowIndex,
              } as CSSProperties
            }
          >
            {Array.from({ length: imagesPerRow }, (_, imageIndex) => (
              <span key={imageIndex} className={styles.tile}>
                {/* eslint-disable-next-line @next/next/no-img-element -- coded pattern grid contract */}
                <img
                  className={cn(styles.image, styles.lightSource)}
                  src={HERO_PATTERN_MARK_ON_LIGHT}
                  alt=""
                  width={imageWidth}
                  height={imageHeight}
                  data-jnbk-hero-pattern-theme="light"
                  draggable={false}
                />
                {/* eslint-disable-next-line @next/next/no-img-element -- CSS theme source avoids hydration selection */}
                <img
                  className={cn(styles.image, styles.darkSource)}
                  src={HERO_PATTERN_MARK_ON_DARK}
                  alt=""
                  width={imageWidth}
                  height={imageHeight}
                  data-jnbk-hero-pattern-theme="dark"
                  draggable={false}
                />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
