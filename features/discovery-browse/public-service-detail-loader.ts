import "server-only"

import type { ServiceDetailViewModel } from "@/components/jnbk/marketplace/public-service-detail-model"
import { projectPublicReadRequestHeaders } from "@/features/discovery-browse/public-read-request-headers"
import { formatPublicServiceMoney } from "@/features/discovery-browse/public-service-money"
import { handlePublicServiceDetail } from "@/lib/api/v1/public-service-detail"
import { loadConfig } from "@/lib/config"
import type { ServicePublicDetailV1 } from "@/lib/contracts/services/public-service-v1"
import type { Locale } from "@/lib/i18n/locales"

function queryLocale(locale: Locale): "en" | "ar-SA" {
  return locale === "ar" ? "ar-SA" : "en"
}

function formatMoney(amount: string, currency: string, locale: Locale): string {
  return formatPublicServiceMoney(amount, currency, locale)
}

export function projectPublicServiceDetailView(
  detail: ServicePublicDetailV1,
  locale: Locale,
  categoryLabel: string
): ServiceDetailViewModel {
  const startingPrice = formatMoney(
    detail.startingPrice.amount,
    detail.startingPrice.currency,
    locale
  )
  const primaryPackage = detail.packages[0]
  const deliveryReference = primaryPackage
    ? new Intl.NumberFormat(locale).format(primaryPackage.deliveryDays)
    : "—"
  const scope = detail.packages.map((pkg) => pkg.title).filter(Boolean)
  const primaryMedia = detail.media[0]
  return Object.freeze({
    selection: detail.sourceToken
      ? {
          serviceId: detail.serviceId,
          sourceToken: detail.sourceToken,
          packageMode: detail.packageMode,
          packages: detail.packages,
          extras: detail.extras,
          requirements: detail.requirements,
          fulfillmentMode: detail.fulfillmentMode,
        }
      : undefined,
    serviceId: detail.serviceId,
    title: detail.title,
    description: detail.description,
    category: categoryLabel,
    providerName: detail.provider.displayName,
    providerHandle: detail.provider.publicHandle,
    priceReference: startingPrice,
    deliveryReference,
    imageUrl: primaryMedia?.deliveryUrl,
    imageAlt: primaryMedia?.altText ?? null,
    scope: Object.freeze(scope),
    packages: Object.freeze(
      detail.packages.map((pkg) =>
        Object.freeze({
          title: pkg.title,
          description: pkg.description,
          price: formatMoney(pkg.price.amount, pkg.price.currency, locale),
          deliveryDays: pkg.deliveryDays,
        })
      )
    ),
    extras: Object.freeze(
      detail.extras.map((extra) =>
        Object.freeze({
          key: extra.extraKey,
          price: formatMoney(
            extra.priceEffect.amount,
            extra.priceEffect.currency,
            locale
          ),
          additionalDeliveryDays: extra.additionalDeliveryDays,
        })
      )
    ),
    skillLabels: Object.freeze([...detail.skillLabels]),
  })
}

export async function loadPublicServiceDetail(
  locale: Locale,
  serviceId: string,
  requestHeaders?: Headers
): Promise<
  | Readonly<{ ok: true; detail: ServicePublicDetailV1 }>
  | Readonly<{ ok: false; kind: "not_found" | "invalid" | "unavailable" }>
> {
  let appOrigin: string
  try {
    appOrigin = loadConfig().runtime.appOrigin
  } catch {
    return Object.freeze({ ok: false, kind: "unavailable" })
  }

  const url = new URL(
    `/api/v1/services/${encodeURIComponent(serviceId)}`,
    appOrigin
  )
  url.searchParams.set("locale", queryLocale(locale))

  let response: Response
  try {
    response = await handlePublicServiceDetail(
      new Request(url.toString(), {
        headers: requestHeaders
          ? projectPublicReadRequestHeaders(requestHeaders)
          : undefined,
      }),
      serviceId
    )
  } catch {
    return Object.freeze({ ok: false, kind: "unavailable" })
  }

  if (response.status === 404) {
    return Object.freeze({ ok: false, kind: "not_found" })
  }
  if (!response.ok) {
    return Object.freeze({
      ok: false,
      kind: response.status === 422 ? "invalid" : "unavailable",
    })
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return Object.freeze({ ok: false, kind: "unavailable" })
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("data" in payload) ||
    typeof (payload as { data: unknown }).data !== "object" ||
    (payload as { data: unknown }).data === null
  ) {
    return Object.freeze({ ok: false, kind: "unavailable" })
  }

  return Object.freeze({
    ok: true,
    detail: (payload as { data: ServicePublicDetailV1 }).data,
  })
}
