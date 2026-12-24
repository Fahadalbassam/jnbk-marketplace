import type { Locale } from "@/lib/i18n/locales"

/** Preserve every minor-unit digit; formatting never converts money to Number. */
export function checkoutMoney(
  money: {
    amountMinor: string
    currencyCode: string
    minorUnitExponent: number
  },
  locale: Locale
) {
  const exponent = money.minorUnitExponent
  if (
    !/^(0|[1-9][0-9]*)$/u.test(money.amountMinor) ||
    exponent !== 2 ||
    money.currencyCode !== "SAR"
  )
    return "—"
  const digits = money.amountMinor.padStart(exponent + 1, "0")
  const fraction = digits.slice(-exponent),
    integer = BigInt(digits.slice(0, -exponent))
  const digitFormat = new Intl.NumberFormat(locale, { useGrouping: false })
  const fractionDisplay = digitFormat
    .format(BigInt(fraction))
    .padStart(exponent, digitFormat.format(0))
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: money.currencyCode,
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent,
  })
    .formatToParts(integer)
    .map((part) => (part.type === "fraction" ? fractionDisplay : part.value))
    .join("")
}
export function checkoutReferenceMoney(
  amount: string,
  currency: string,
  locale: Locale
) {
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]{1,2}))?$/u.exec(amount)
  if (!match) return "—"
  return checkoutMoney(
    {
      amountMinor: (
        BigInt(match[1]) * BigInt(100) +
        BigInt((match[2] ?? "").padEnd(2, "0"))
      ).toString(),
      currencyCode: currency,
      minorUnitExponent: 2,
    },
    locale
  )
}
