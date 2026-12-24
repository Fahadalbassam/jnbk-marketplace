import type { Metadata } from "next"
import { notFound } from "next/navigation"

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { isLocale } from "@/lib/i18n/locales"
import { getPublicRouteMetadata } from "@/lib/i18n/public-route-metadata"

export function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  return getPublicRouteMetadata(params, "about")
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params

  if (!isLocale(locale)) {
    notFound()
  }

  const dictionary = await getDictionary(locale)

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8"
    >
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {dictionary.aboutPageTitle}
        </h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground sm:text-lg">
          {dictionary.aboutPageDescription}
        </p>
      </div>
      <Card className="mt-10 max-w-3xl">
        <CardHeader>
          <CardTitle>
            <h2 className="text-xl font-semibold">
              {dictionary.aboutDirectTitle}
            </h2>
          </CardTitle>
          <CardDescription className="text-sm leading-6">
            {dictionary.aboutDirectDescription}
          </CardDescription>
        </CardHeader>
      </Card>
    </main>
  )
}
