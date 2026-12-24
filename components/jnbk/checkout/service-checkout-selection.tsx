"use client"
import Link from "next/link"
import { useServiceSelection } from "@/features/checkout/use-service-selection"
import type { ServiceDetailViewModel } from "@/components/jnbk/marketplace/public-service-detail-model"
import { getServiceCheckoutCopy } from "@/lib/i18n/service-checkout"
import type { Locale } from "@/lib/i18n/locales"
import { checkoutReferenceMoney as formatPublicServiceMoney } from "@/features/checkout/checkout-money"
import {
  PackageEntitlements,
  PublishedCheckoutTerms,
} from "./published-checkout-terms"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card"
import {
  Field,
  FieldSet,
  FieldLegend,
  FieldLabel,
  FieldContent,
  FieldTitle,
  FieldDescription,
  FieldError,
} from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Spinner } from "@/components/ui/spinner"
import { ServiceFulfillmentSummary } from "./service-fulfillment-summary"

export function ServiceCheckoutSelection({
  source,
  access,
  signInHref,
  locale,
}: {
  source: NonNullable<ServiceDetailViewModel["selection"]>
  access: "anonymous" | "owner" | "eligible" | "unavailable"
  signInHref: string
  locale: Locale
}) {
  const state = useServiceSelection(source, access, locale),
    copy = getServiceCheckoutCopy(locale)
  const disabled =
    !!state.pending || state.busy || source.packageMode === "fixed-unit"
  const unavailableMode =
    !!source.fulfillmentMode && source.fulfillmentMode !== "DIGITAL"
  const error =
    state.error === "VERSION_CONFLICT"
      ? copy.stale
      : state.error === "WRITE_OUTCOME_UNCERTAIN"
        ? copy.uncertain
        : state.error
          ? copy.error
          : null
  return (
    <Card
      id="service-selection"
      data-service-selection
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      <CardHeader>
        <CardTitle>
          <h2>{copy.select}</h2>
        </CardTitle>
        <CardDescription>{copy.payment}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ServiceFulfillmentSummary
          mode={
            source.fulfillmentMode ??
            state.preparation?.fulfillment?.mode ??
            null
          }
          locale={locale}
        />
        <FieldSet disabled={disabled}>
          <FieldLegend>
            {source.packageMode === "fixed" ? copy.fixed : copy.packages}
          </FieldLegend>
          <RadioGroup
            value={state.packageId}
            onValueChange={(value) => state.changePackage(String(value))}
            disabled={disabled}
            aria-label={copy.packages}
          >
            {source.packages.map((pkg) => (
              <FieldLabel
                key={pkg.packageId}
                htmlFor={`package-${pkg.packageId}`}
              >
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle>{pkg.title}</FieldTitle>
                    <FieldDescription>{pkg.description}</FieldDescription>
                    <p className="text-base font-semibold">
                      <bdi>
                        {formatPublicServiceMoney(
                          pkg.price.amount,
                          pkg.price.currency,
                          locale
                        )}
                      </bdi>
                    </p>
                    <FieldDescription>
                      {copy.days}:{" "}
                      {new Intl.NumberFormat(locale).format(pkg.deliveryDays)}
                    </FieldDescription>
                    <PackageEntitlements
                      revisions={pkg.revisions}
                      features={pkg.features}
                      locale={locale}
                    />
                  </FieldContent>
                  <RadioGroupItem
                    id={`package-${pkg.packageId}`}
                    value={pkg.packageId}
                  />
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>
        </FieldSet>
        {source.extras.length > 0 ? (
          <FieldSet disabled={disabled}>
            <FieldLegend>{copy.extras}</FieldLegend>
            {source.extras.map((extra) => (
              <Field key={extra.extraKey} orientation="horizontal">
                <Checkbox
                  id={`extra-${extra.extraKey}`}
                  disabled={
                    disabled ||
                    access !== "eligible" ||
                    !state.preparation?.selectableExtraKeys.includes(
                      extra.extraKey
                    )
                  }
                  checked={state.extraKeys.includes(extra.extraKey)}
                  onCheckedChange={(checked) =>
                    state.toggleExtra(extra.extraKey, checked === true)
                  }
                />
                <FieldContent>
                  <FieldLabel htmlFor={`extra-${extra.extraKey}`}>
                    {extra.labels?.[locale] ?? copy.labelUnavailable}
                  </FieldLabel>
                  <FieldDescription>
                    <bdi>
                      {formatPublicServiceMoney(
                        extra.priceEffect.amount,
                        extra.priceEffect.currency,
                        locale
                      )}
                    </bdi>{" "}
                    · {copy.additionalDays}:{" "}
                    {new Intl.NumberFormat(locale).format(
                      extra.additionalDeliveryDays
                    )}
                  </FieldDescription>
                </FieldContent>
              </Field>
            ))}
          </FieldSet>
        ) : null}
        {state.loading ? (
          <div className="relative min-h-24" aria-busy="true">
            {state.sizingTerms ? (
              <div className="invisible" aria-hidden="true">
                <PublishedCheckoutTerms
                  terms={state.sizingTerms}
                  locale={locale}
                />
              </div>
            ) : null}
            <div
              className="absolute inset-0 flex items-center gap-2"
              role="status"
            >
              <Spinner aria-label={copy.loading} />
              <span>{copy.loading}</span>
            </div>
          </div>
        ) : state.preparation?.terms ? (
          <PublishedCheckoutTerms
            terms={state.preparation.terms}
            locale={locale}
          />
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
        {access === "owner" ? (
          <Alert>
            <AlertDescription>{copy.self}</AlertDescription>
          </Alert>
        ) : access === "anonymous" && !unavailableMode ? (
          <Button
            nativeButton={false}
            role="link"
            render={<Link href={signInHref} />}
            size="lg"
          >
            {copy.signIn}
          </Button>
        ) : source.packageMode === "fixed-unit" ||
          access === "unavailable" ||
          (state.preparation &&
            state.preparation.availability !== "available") ? (
          <Alert>
            <AlertDescription>{copy.unavailable}</AlertDescription>
          </Alert>
        ) : null}
        {access === "eligible" && (!unavailableMode || state.pending) ? (
          state.pending ? (
            <Button
              disabled={state.busy}
              onClick={() => void state.submit()}
              className="min-h-11"
            >
              {state.busy ? copy.loading : copy.retry}
            </Button>
          ) : (
            <Button
              disabled={!state.canCreate}
              onClick={() => void state.submit()}
              className="min-h-11"
            >
              {state.busy ? copy.loading : copy.review}
            </Button>
          )
        ) : null}
        {state.error === "VERSION_CONFLICT" ? (
          <Button variant="outline" onClick={() => window.location.reload()}>
            {copy.refresh}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
