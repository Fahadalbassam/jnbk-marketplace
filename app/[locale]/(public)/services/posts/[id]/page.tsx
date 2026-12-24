import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ServiceDetail } from "@/components/jnbk/marketplace/service-detail"
import {
  getDevelopmentDetailStaticParams,
  getDevelopmentServiceDetail,
} from "@/features/discovery-preview/detail-fixtures"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

type ServiceDetailPageProps = {
  params: Promise<{ locale: string; id: string }>
}

export const dynamicParams = false

export function generateStaticParams() {
  return getDevelopmentDetailStaticParams("service")
}

export async function generateMetadata({
  params,
}: ServiceDetailPageProps): Promise<Metadata> {
  const { locale: localeParam, id } = await params

  if (!isLocale(localeParam)) {
    return {}
  }

  const service = getDevelopmentServiceDetail(localeParam, id)

  if (!service) {
    return {}
  }

  return {
    title: `${service.title} | JNBK`,
    description: service.description,
    alternates: {
      canonical: `/${localeParam}/services/posts/${id}`,
      languages: {
        en: `/en/services/posts/${id}`,
        ar: `/ar/services/posts/${id}`,
      },
    },
  }
}

export default async function ServiceDetailPage({
  params,
}: ServiceDetailPageProps) {
  const { locale: localeParam, id } = await params

  if (!isLocale(localeParam)) {
    notFound()
  }

  const service = getDevelopmentServiceDetail(localeParam, id)

  if (!service) {
    notFound()
  }

  const dictionary = await getDictionary(localeParam)

  return (
    <ServiceDetail
      service={service}
      locale={localeParam}
      dictionary={dictionary}
    />
  )
}
