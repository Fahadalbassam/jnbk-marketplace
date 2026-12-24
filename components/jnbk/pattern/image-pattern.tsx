import type { CSSProperties } from "react"

import styles from "@/components/jnbk/pattern/image-pattern.module.css"
import {
  PATTERN_DARK_OPACITY_DECREASE,
  PATTERN_DARK_TOP_OPACITY,
  PATTERN_LIGHT_OPACITY_DECREASE,
  PATTERN_LIGHT_TOP_OPACITY,
  PATTERN_PERSPECTIVE_COLUMN_WEIGHT,
  PATTERN_PERSPECTIVE_END_SCALE,
  PATTERN_PERSPECTIVE_MAX_SCALE,
  PATTERN_PERSPECTIVE_MIN_SCALE,
  PATTERN_PERSPECTIVE_ROW_WEIGHT,
  PATTERN_PERSPECTIVE_START_SCALE,
} from "@/lib/brand/pattern-mark-paths"
import { cn } from "@/lib/utils"

export type ImagePatternProps = {
  src?: string
  darkSrc?: string
  lightSrc?: string
  imageWidth: number
  imageHeight: number
  rows?: number
  columns?: number
  rowShift?: number
  perspective?: boolean
  perspectiveStartScale?: number
  perspectiveEndScale?: number
  className?: string
}

export function computeEffectiveColumns(
  columns: number,
  rows: number,
  rowShift: number,
  imageWidth: number
): number {
  const maxOffset = (rows - 1) * rowShift
  const extraColumns = Math.ceil(maxOffset / imageWidth)

  return columns + extraColumns
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

export function computePerspectiveScale({
  rowIndex,
  visibleColumnIndex,
  rows,
  columns,
  startScale,
  endScale,
}: {
  rowIndex: number
  visibleColumnIndex: number
  rows: number
  columns: number
  startScale: number
  endScale: number
}): number {
  const safeStart = clamp(
    startScale,
    PATTERN_PERSPECTIVE_MIN_SCALE,
    PATTERN_PERSPECTIVE_MAX_SCALE
  )
  const safeEnd = clamp(
    endScale,
    PATTERN_PERSPECTIVE_MIN_SCALE,
    PATTERN_PERSPECTIVE_MAX_SCALE
  )
  const start = Math.max(safeStart, safeEnd)
  const end = Math.min(safeStart, safeEnd)
  const rowProgress = rows <= 1 ? 0 : rowIndex / (rows - 1)
  const visibleColumnProgress =
    columns <= 1 ? 0 : visibleColumnIndex / (columns - 1)
  const diagonalProgress = Math.min(
    1,
    rowProgress * PATTERN_PERSPECTIVE_ROW_WEIGHT +
      visibleColumnProgress * PATTERN_PERSPECTIVE_COLUMN_WEIGHT
  )

  return Number((start - diagonalProgress * (start - end)).toFixed(4))
}

export function computePerspectiveOpacity({
  rowIndex,
  rows,
  topOpacity,
  opacityDecrease,
}: {
  rowIndex: number
  rows: number
  topOpacity: number
  opacityDecrease: number
}): number {
  const rowProgress = rows <= 1 ? 0 : rowIndex / (rows - 1)

  return Number(
    Math.max(0, topOpacity - rowProgress * opacityDecrease).toFixed(4)
  )
}

export function ImagePattern({
  src,
  darkSrc,
  lightSrc,
  imageWidth,
  imageHeight,
  rows = 6,
  columns = 12,
  rowShift = 100,
  perspective = false,
  perspectiveStartScale = PATTERN_PERSPECTIVE_START_SCALE,
  perspectiveEndScale = PATTERN_PERSPECTIVE_END_SCALE,
  className,
}: ImagePatternProps) {
  const effectiveColumns = computeEffectiveColumns(
    columns,
    rows,
    rowShift,
    imageWidth
  )
  const leadingOffset = Math.max(0, (rows - 1) * rowShift)
  const resolvedDarkSrc = darkSrc ?? src ?? lightSrc
  const resolvedLightSrc = lightSrc ?? src ?? darkSrc

  if (!resolvedDarkSrc || !resolvedLightSrc) {
    return null
  }

  const hasThemePair = resolvedDarkSrc !== resolvedLightSrc

  return (
    <div
      aria-hidden="true"
      className={cn(styles.viewport, className)}
      data-image-pattern-mode={perspective ? "perspective" : "exact"}
      data-image-pattern-effective-columns={effectiveColumns}
      style={
        {
          "--image-pattern-width": `${imageWidth}px`,
          "--image-pattern-height": `${imageHeight}px`,
          "--image-pattern-row-shift": `${rowShift}px`,
        } as CSSProperties
      }
    >
      <div
        className={cn(styles.pattern, perspective && styles.perspective)}
        data-image-pattern-rows={rows}
      >
        {Array.from({ length: rows }, (_, rowIndex) => {
          const lightOpacity = perspective
            ? computePerspectiveOpacity({
                rowIndex,
                rows,
                topOpacity: PATTERN_LIGHT_TOP_OPACITY,
                opacityDecrease: PATTERN_LIGHT_OPACITY_DECREASE,
              })
            : 1
          const darkOpacity = perspective
            ? computePerspectiveOpacity({
                rowIndex,
                rows,
                topOpacity: PATTERN_DARK_TOP_OPACITY,
                opacityDecrease: PATTERN_DARK_OPACITY_DECREASE,
              })
            : 1

          return (
            <div
              key={rowIndex}
              className={styles.row}
              data-image-pattern-row={rowIndex}
              data-image-pattern-light-opacity={lightOpacity}
              data-image-pattern-dark-opacity={darkOpacity}
              style={
                {
                  marginInlineStart: `${rowIndex * rowShift - leadingOffset}px`,
                  "--image-pattern-row-opacity-light": lightOpacity,
                  "--image-pattern-row-opacity-dark": darkOpacity,
                } as CSSProperties
              }
            >
              {Array.from({ length: effectiveColumns }, (_, columnIndex) => {
                const scale = perspective
                  ? computePerspectiveScale({
                      rowIndex,
                      visibleColumnIndex: columnIndex,
                      rows,
                      columns: effectiveColumns,
                      startScale: perspectiveStartScale,
                      endScale: perspectiveEndScale,
                    })
                  : 1

                return (
                  <span
                    key={columnIndex}
                    className={styles.tile}
                    data-image-pattern-column={columnIndex}
                    data-image-pattern-scale={scale}
                    style={
                      {
                        "--image-pattern-tile-scale": scale,
                      } as CSSProperties
                    }
                  >
                    {/* Decorative repeated tiles intentionally use native img elements. */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- coded pattern grid contract */}
                    <img
                      src={resolvedLightSrc}
                      alt=""
                      width={imageWidth}
                      height={imageHeight}
                      className={cn(
                        styles.tileImage,
                        hasThemePair && styles.lightSource
                      )}
                      data-image-pattern-theme={
                        hasThemePair ? "light" : "shared"
                      }
                      draggable={false}
                    />
                    {hasThemePair ? (
                      // eslint-disable-next-line @next/next/no-img-element -- CSS theme source avoids hydration selection
                      <img
                        src={resolvedDarkSrc}
                        alt=""
                        width={imageWidth}
                        height={imageHeight}
                        className={cn(styles.tileImage, styles.darkSource)}
                        data-image-pattern-theme="dark"
                        draggable={false}
                      />
                    ) : null}
                  </span>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
