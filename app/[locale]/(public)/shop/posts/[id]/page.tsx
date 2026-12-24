import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ListingDetail } from "@/components/jnbk/marketplace/listing-detail"
import {
  getDevelopmentDetailStaticParams,
  getDevelopmentListingDetail,
} from "@/features/discovery-preview/detail-fixtures"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"

type ListingDetailPageProps = {
  params: Promise<{ locale: string; id: string }>
}

export const dynamicParams = false

export function generateStaticParams() {
  return getDevelopmentDetailStaticParams("listing")
}

export async function generateMetadata({
  params,
}: ListingDetailPageProps): Promise<Metadata> {
  const { locale: localeParam, id } = await params

  if (!isLocale(localeParam)) {
    return {}
  }

  const listing = getDevelopmentListingDetail(localeParam, id)

  if (!listing) {
    return {}
  }

  return {
    title: `${listing.title} | JNBK`,
    description: listing.description,
    alternates: {
      canonical: `/${localeParam}/shop/posts/${id}`,
      languages: {
        en: `/en/shop/posts/${id}`,
        ar: `/ar/shop/posts/${id}`,
      },
    },
  }
}

export default async function ListingDetailPage({
  params,
}: ListingDetailPageProps) {
  const { locale: localeParam, id } = await params

  if (!isLocale(localeParam)) {
    notFound()
  }

  const listing = getDevelopmentListingDetail(localeParam, id)

  if (!listing) {
    notFound()
  }

  const dictionary = await getDictionary(localeParam)

  return (
    <ListingDetail
      listing={listing}
      locale={localeParam}
      dictionary={dictionary}
    />
  )
}
