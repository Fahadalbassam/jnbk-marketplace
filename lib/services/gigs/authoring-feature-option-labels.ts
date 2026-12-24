import type { ServiceGigContentLocale } from "@/lib/domain/services/gigs/types"

/**
 * Display labels for published package feature-row option values.
 *
 * The Gig schema release publishes localized labels for every metadata option
 * and every service-type value, but select-type `featureRows` publish only
 * their raw option keys. Those keys are a small, closed, governed enum, so
 * their display text lives here rather than leaking untranslated English keys
 * into the Arabic dashboard.
 *
 * This table never decides which options exist — the release does. It only
 * supplies presentation for keys the release already published. A companion
 * test asserts every published option key has an entry here, so a future
 * release that adds an option fails loudly instead of rendering a raw key.
 */

type LocalizedLabel = Readonly<Record<ServiceGigContentLocale, string>>

const FEATURE_OPTION_LABELS: Readonly<
  Record<string, Readonly<Record<string, LocalizedLabel>>>
> = Object.freeze({
  resolution: Object.freeze({
    "1080p": Object.freeze({ en: "1080p", ar: "1080p" }),
    "2k": Object.freeze({ en: "2K", ar: "2K" }),
    "4k": Object.freeze({ en: "4K", ar: "4K" }),
  }),
  "usage-rights-tier": Object.freeze({
    personal: Object.freeze({ en: "Personal use", ar: "استخدام شخصي" }),
    commercial: Object.freeze({ en: "Commercial use", ar: "استخدام تجاري" }),
    ads: Object.freeze({ en: "Advertising use", ar: "استخدام إعلاني" }),
  }),
  "support-duration": Object.freeze({
    none: Object.freeze({ en: "No support", ar: "بدون دعم" }),
    "7-days": Object.freeze({ en: "7 days", ar: "7 أيام" }),
    "14-days": Object.freeze({ en: "14 days", ar: "14 يومًا" }),
    "30-days": Object.freeze({ en: "30 days", ar: "30 يومًا" }),
  }),
  "delivery-artifact": Object.freeze({
    pbix: Object.freeze({ en: "Power BI file", ar: "ملف Power BI" }),
    excel: Object.freeze({ en: "Excel workbook", ar: "ملف إكسل" }),
    notebook: Object.freeze({ en: "Analysis notebook", ar: "دفتر تحليل" }),
    report: Object.freeze({ en: "Written report", ar: "تقرير مكتوب" }),
    slides: Object.freeze({ en: "Slide deck", ar: "عرض تقديمي" }),
  }),
  "deliverable-format": Object.freeze({
    doc: Object.freeze({ en: "Document", ar: "مستند" }),
    slides: Object.freeze({ en: "Slide deck", ar: "عرض تقديمي" }),
    spreadsheet: Object.freeze({ en: "Spreadsheet", ar: "جدول بيانات" }),
    pdf: Object.freeze({ en: "PDF", ar: "PDF" }),
  }),
  "depth-level": Object.freeze({
    basic: Object.freeze({ en: "Basic", ar: "أساسي" }),
    standard: Object.freeze({ en: "Standard", ar: "قياسي" }),
    deep: Object.freeze({ en: "In-depth", ar: "متعمق" }),
  }),
  "session-length": Object.freeze({
    "30-min": Object.freeze({ en: "30 minutes", ar: "30 دقيقة" }),
    "60-min": Object.freeze({ en: "60 minutes", ar: "60 دقيقة" }),
    "90-min": Object.freeze({ en: "90 minutes", ar: "90 دقيقة" }),
  }),
})

/** Returns the display label, or `null` when the key has no published label. */
export function resolveServiceFeatureOptionLabel(
  featureRowKey: string,
  optionValue: string,
  locale: ServiceGigContentLocale
): string | null {
  return FEATURE_OPTION_LABELS[featureRowKey]?.[optionValue]?.[locale] ?? null
}

/** Feature-row keys this table covers. Used by the completeness test. */
export function listLabelledFeatureRowKeys(): readonly string[] {
  return Object.freeze(Object.keys(FEATURE_OPTION_LABELS))
}
