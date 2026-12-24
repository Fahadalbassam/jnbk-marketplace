import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

import { PublicServiceDetail } from "@/components/jnbk/marketplace/public-service-detail"
import {
  loadPublicServiceDetail,
  projectPublicServiceDetailView,
} from "@/features/discovery-browse/public-service-detail-loader"
import { resolveServiceInquiryContactAccess } from "@/features/inbox/service-inquiry-access"
import { buildSignInUrl } from "@/lib/auth/sign-in-url"
import { getWorkspaceAccess } from "@/lib/auth/workspace-access"
import { resolveBrowseTaxonomyAccessMode } from "@/features/discovery-browse/taxonomy-access"
import { projectServicesBrowseCategoriesForUi } from "@/features/discovery-browse/services-taxonomy-projection"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

type ServiceDetailPageProps = {
  params: Promise<{ locale: string; serviceId: string }>
}

function categoryLabelFor(
  categoryKey: string,
  categories: ReturnType<typeof projectServicesBrowseCategoriesForUi>
): string {
  for (const category of categories) {
    if (category.id === categoryKey) return category.label
    const sub = category.subcategories.find((item) => item.id === categoryKey)
    if (sub) return sub.label
  }
  return categoryKey
}

export async function generateMetadata({
  params,
}: ServiceDetailPageProps): Promise<Metadata> {
  const { locale: localeParam, serviceId } = await params
  if (!isLocale(localeParam)) return {}

  const loaded = await loadPublicServiceDetail(
    localeParam,
    serviceId,
    await headers()
  )
  if (!loaded.ok) return {}

  return {
    title: `${loaded.detail.title} | JNBK`,
    description: loaded.detail.description.slice(0, 160),
    alternates: {
      canonical: `/${localeParam}/services/${serviceId}`,
      languages: {
        en: `/en/services/${serviceId}`,
        ar: `/ar/services/${serviceId}`,
      },
    },
  }
}

export default async function PublicServiceDetailPage({
  params,
}: ServiceDetailPageProps) {
  const { locale: localeParam, serviceId } = await params

  if (!isLocale(localeParam)) {
    notFound()
  }

  const loaded = await loadPublicServiceDetail(
    localeParam,
    serviceId,
    await headers()
  )
  if (!loaded.ok) {
    notFound()
  }

  const [dictionary, categories, access] = await Promise.all([
    getDictionary(localeParam),
    Promise.resolve(
      projectServicesBrowseCategoriesForUi(
        localeParam,
        resolveBrowseTaxonomyAccessMode(process.env.NODE_ENV)
      )
    ),
    getWorkspaceAccess(),
  ])

  const service = projectPublicServiceDetailView(
    loaded.detail,
    localeParam,
    categoryLabelFor(loaded.detail.categoryKey, categories)
  )

  const viewerUserId =
    access.status === "authenticated" ? access.principal.userId : null
  const contactAccess = await resolveServiceInquiryContactAccess(
    serviceId,
    viewerUserId
  )
  const signInHref = buildSignInUrl(
    localeParam,
    `/${localeParam}/services/${serviceId}`
  )

  return (
    <PublicServiceDetail
      service={service}
      locale={localeParam}
      dictionary={dictionary}
      contactAccess={contactAccess}
      signInHref={signInHref}
    />
  )
}
