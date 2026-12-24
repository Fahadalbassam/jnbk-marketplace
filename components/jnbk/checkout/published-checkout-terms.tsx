import type { z } from "zod"
import type {
  checkoutFeatureSchema,
  packageRevisionsSchema,
  PublishedCheckoutTermsV2,
} from "@/lib/contracts/services/managed-checkout-v2"
import { getServiceCheckoutCopy } from "@/lib/i18n/service-checkout"
import type { Locale } from "@/lib/i18n/locales"
import { checkoutMoney } from "@/features/checkout/checkout-money"
import { Separator } from "@/components/ui/separator"

export function PackageEntitlements({
  revisions,
  features,
  locale,
}: {
  revisions?: z.infer<typeof packageRevisionsSchema>
  features?: readonly z.infer<typeof checkoutFeatureSchema>[]
  locale: Locale
}) {
  const copy = getServiceCheckoutCopy(locale)
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <dt>{copy.revisions}</dt>
        <dd>
          {!revisions
            ? copy.labelUnavailable
            : revisions.kind === "not_included"
              ? copy.notIncluded
              : new Intl.NumberFormat(locale).format(revisions.count)}
        </dd>
      </div>
      {features?.map((feature) => (
        <div key={feature.key} className="flex flex-wrap justify-between gap-2">
          <dt>{feature.labels?.[locale] ?? copy.labelUnavailable}</dt>
          <dd>
            {feature.value.kind === "boolean" ? (
              feature.value.value ? (
                copy.included
              ) : (
                copy.notIncluded
              )
            ) : feature.value.kind === "integer" ? (
              <bdi>
                {new Intl.NumberFormat(locale).format(
                  BigInt(feature.value.value)
                )}
              </bdi>
            ) : (
              copy.optionUnavailable
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
export function PublishedCheckoutTerms({
  terms,
  locale,
}: {
  terms: PublishedCheckoutTermsV2
  locale: Locale
}) {
  const copy = getServiceCheckoutCopy(locale)
  return (
    <div
      className="space-y-4 [overflow-wrap:anywhere]"
      data-published-checkout-terms
    >
      <h3 className="text-base font-semibold" dir="auto">
        {terms.package.title}
      </h3>
      <p className="text-sm text-muted-foreground" dir="auto">
        {terms.package.description}
      </p>
      <PackageEntitlements
        revisions={terms.package.revisions}
        features={terms.package.features}
        locale={locale}
      />
      <Separator />
      <dl className="space-y-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2">
          <dt dir="auto">{terms.package.title}</dt>
          <dd>
            <bdi>{checkoutMoney(terms.package.price, locale)}</bdi>
          </dd>
        </div>
        {terms.extras.map((extra) => (
          <div
            key={extra.extraKey}
            className="flex flex-wrap justify-between gap-2"
          >
            <dt>
              {extra.labels?.[locale] ?? copy.labelUnavailable}
              <span className="block text-xs text-muted-foreground">
                {copy.additionalDays}:{" "}
                {new Intl.NumberFormat(locale).format(
                  extra.additionalDeliveryDays
                )}
              </span>
            </dt>
            <dd>
              <bdi>{checkoutMoney(extra.priceEffect, locale)}</bdi>
            </dd>
          </div>
        ))}
        <div className="flex flex-wrap justify-between gap-2 font-semibold">
          <dt>{copy.subtotal}</dt>
          <dd data-checkout-subtotal>
            <bdi>{checkoutMoney(terms.subtotal, locale)}</bdi>
          </dd>
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <dt>{copy.days}</dt>
          <dd>
            {new Intl.NumberFormat(locale).format(
              terms.delivery.estimatedWorkDays
            )}
          </dd>
        </div>
      </dl>
      {terms.requirements.length > 0 ? (
        <section className="space-y-2">
          <h3 className="font-medium">{copy.requirements}</h3>
          <ul className="space-y-2 text-sm">
            {terms.requirements.map((r) => (
              <li key={r.key}>
                {r.labels?.[locale] ?? copy.labelUnavailable}{" "}
                <span className="text-muted-foreground">
                  · {r.required ? copy.required : copy.optional}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {copy.definitionsOnly}
          </p>
        </section>
      ) : null}
    </div>
  )
}
