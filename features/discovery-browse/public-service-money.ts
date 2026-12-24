import type { Locale } from "@/lib/i18n/locales"

const CANONICAL_DECIMAL_AMOUNT = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u

/** Format the public DTO's canonical major-unit decimal without rescaling it. */
export function formatPublicServiceMoney(
  amount: string,
  currency: string,
  locale: Locale
): string {
  if (!CANONICAL_DECIMAL_AMOUNT.test(amount)) return `${amount} ${currency}`
  const numeric = Number(amount)
  if (!Number.isFinite(numeric)) return `${amount} ${currency}`
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(numeric)
}
