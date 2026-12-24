"use client"

import { Separator } from "@/components/ui/separator"
import type { FrozenOfferTermsV1 } from "@/lib/contracts/services/managed-offer-v1"
import { getManagedOfferCopy } from "@/lib/i18n/managed-offers"
import type { Locale } from "@/lib/i18n/locales"

export function offerAmount(terms: FrozenOfferTermsV1): string {
  const minor = terms.subtotal.amountMinor.padStart(3, "0")
  return `${minor.slice(0, -2)}.${minor.slice(-2)} SAR`
}

export function offerDate(value: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value))
}

export function ManagedOfferTerms({
  terms,
  locale,
}: {
  terms: FrozenOfferTermsV1
  locale: Locale
}) {
  const copy = getManagedOfferCopy(locale)
  const lists = [
    { label: copy.deliverables, values: terms.deliverables, empty: "" },
    {
      label: copy.exclusions,
      values: terms.exclusions,
      empty: copy.noExclusions,
    },
    {
      label: copy.requirements,
      values: terms.requirements,
      empty: copy.noRequirements,
    },
  ]
  return (
    <div className="min-w-0 space-y-4 text-sm [overflow-wrap:anywhere]">
      <div>
        <h3 className="font-semibold" dir="auto">
          {terms.title}
        </h3>
        <p className="mt-2 whitespace-pre-wrap" dir="auto">
          {terms.scope}
        </p>
      </div>
      {lists.map(({ label, values, empty }) => (
        <div key={label}>
          <h4 className="mb-1 font-medium">{label}</h4>
          {values.length ? (
            <ul className="list-disc space-y-1 ps-5">
              {values.map((value, index) => (
                <li key={index}>
                  <span dir="auto">{value}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{empty}</p>
          )}
        </div>
      ))}
      <Separator />
      <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-3">
        <dt className="text-muted-foreground">{copy.revisions}</dt>
        <dd>{terms.includedRevisions}</dd>
        <dt className="text-muted-foreground">{copy.workDays}</dt>
        <dd>{terms.estimatedWorkDays}</dd>
        <dt className="text-muted-foreground">{copy.mode}</dt>
        <dd>{copy.modes[terms.fulfillmentMode]}</dd>
        <dt className="text-muted-foreground">{copy.subtotal}</dt>
        <dd className="font-semibold" dir="ltr">
          {offerAmount(terms)}
        </dd>
        <dt className="text-muted-foreground">{copy.expiry}</dt>
        <dd>
          <time dateTime={terms.expiresAt}>
            {offerDate(terms.expiresAt, locale)}
          </time>
        </dd>
      </dl>
      <p className="text-xs text-muted-foreground">{copy.estimateNotice}</p>
    </div>
  )
}
