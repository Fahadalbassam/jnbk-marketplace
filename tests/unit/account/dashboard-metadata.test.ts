import { describe, expect, it } from "vitest"

import {
  getDashboardRouteMetadata,
  type DashboardRouteId,
} from "@/lib/i18n/dashboard-route-metadata"

const routes: ReadonlyArray<Readonly<[DashboardRouteId, string]>> = [
  ["overview", "/dashboard"],
  ["profile", "/dashboard/profile"],
  ["settings", "/dashboard/settings"],
  ["security", "/dashboard/settings/security"],
  ["addresses", "/dashboard/settings/addresses"],
  ["notifications", "/dashboard/settings/notifications"],
]

describe("localized Dashboard metadata", () => {
  it.each(
    (["en", "ar"] as const).flatMap((locale) =>
      routes.map(([route, suffix]) => ({ locale, route, suffix }))
    )
  )(
    "publishes canonical alternates for $locale $route",
    async ({ locale, route, suffix }) => {
      const metadata = await getDashboardRouteMetadata(
        Promise.resolve({ locale }),
        route
      )

      expect(metadata.title).toBeTruthy()
      expect(metadata.description).toBeTruthy()
      expect(metadata.alternates).toEqual({
        canonical: `/${locale}${suffix}`,
        languages: {
          en: `/en${suffix}`,
          ar: `/ar${suffix}`,
        },
      })
      expect(metadata.robots).toEqual({
        index: false,
        follow: false,
      })
    }
  )
})
