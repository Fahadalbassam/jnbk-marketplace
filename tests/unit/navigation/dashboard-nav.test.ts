import { describe, expect, it } from "vitest"

import type { WorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import {
  buildDashboardNavigation,
  type DashboardNavigationCollapsibleGroup,
  type DashboardNavigationItem,
} from "@/lib/navigation/dashboard-nav"
import { isDashboardNavigationItemActive } from "@/lib/navigation/dashboard-nav-matching"

function summaryForWorkspace({
  shopAuthority = "NOT_ACTIVATED",
  providerAuthority = "NOT_ACTIVATED",
  shopSurface = "NOT_IMPLEMENTED",
}: {
  shopAuthority?: WorkspaceSummaryV1["shopSeller"]["authority"]
  providerAuthority?: WorkspaceSummaryV1["servicesProvider"]["authority"]
  shopSurface?: WorkspaceSummaryV1["shopSeller"]["surface"]
} = {}): WorkspaceSummaryV1 {
  return {
    version: 1,
    profile: {
      availability: "AVAILABLE",
      completionState: "AVAILABLE",
      displayName: "Test user",
      avatarUrl: null,
    },
    credential: {
      availability: "AVAILABLE",
      completionState: "AVAILABLE",
      method: "password",
      canUsePasswordLogin: true,
      canAddPasswordLogin: false,
    },
    notificationPreferences: {
      availability: "AVAILABLE",
      completionState: "AVAILABLE",
      persisted: true,
    },
    buyerAddress: {
      availability: "AVAILABLE",
      completionState: "AVAILABLE",
      ready: true,
    },
    setupProgress: {
      availability: "AVAILABLE",
      completed: 4,
      total: 4,
      percentage: 100,
    },
    needsAttention: [],
    quickActions: [],
    buyerClient: { authority: "AVAILABLE", surface: "AVAILABLE" },
    shopSeller: {
      authority: shopAuthority,
      surface: shopSurface,
      createListing: { authority: shopAuthority, surface: shopSurface },
      manageListings: { authority: shopAuthority, surface: shopSurface },
      publishListing: { authority: shopAuthority, surface: shopSurface },
    },
    servicesProvider: {
      authority: providerAuthority,
      surface: "NOT_IMPLEMENTED",
      readiness: providerAuthority,
      publishService: {
        authority: providerAuthority,
        surface: "NOT_IMPLEMENTED",
      },
    },
  }
}

function group(
  navigation: ReturnType<typeof buildDashboardNavigation>,
  id: "shop" | "services"
): DashboardNavigationCollapsibleGroup {
  const result = navigation.find((candidate) => candidate.id === id)
  expect(result?.kind).toBe("collapsible")
  return result as DashboardNavigationCollapsibleGroup
}

function itemsIn(
  navigation: ReturnType<typeof buildDashboardNavigation>,
  groupId: "shop" | "services"
): DashboardNavigationItem[] {
  return group(navigation, groupId).sections.flatMap((section) => [
    ...section.items,
  ])
}

describe("dashboard capability navigation projection", () => {
  it("keeps buyer/client destinations available without a mode switch", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      summaryForWorkspace()
    )
    const shop = group(navigation, "shop")
    const services = group(navigation, "services")
    const overview = navigation.find((candidate) => candidate.id === "overview")

    expect(shop).not.toHaveProperty("href")
    expect(services).not.toHaveProperty("href")
    expect(itemsIn(navigation, "shop")).toEqual([
      expect.objectContaining({
        id: "shopBrowse",
        href: "/en/shop",
        label: dictionary.dashboardBrowseProducts,
      }),
    ])
    expect(itemsIn(navigation, "services")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "servicesBrowse",
          href: "/en/services",
          label: dictionary.dashboardBrowseServices,
        }),
      ])
    )
    expect(overview?.kind === "flat" ? overview.items : []).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "messages",
          href: "/en/dashboard/messages",
          label: dictionary.dashboardInboxTitle,
        }),
      ])
    )
  })

  it("omits Shop selling until a real owner surface exists", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      summaryForWorkspace({ shopAuthority: "AVAILABLE" })
    )
    const selling = group(navigation, "shop").sections.find(
      (section) => section.id === "shopSelling"
    )

    expect(selling).toBeUndefined()
    expect(JSON.stringify(navigation)).not.toMatch(
      /coming later|orders|refunds|settlement|listings/i
    )
  })

  it.each([
    ["NOT_ACTIVATED", "Become a service provider"],
    ["NEEDS_SETUP", "Continue provider setup"],
  ] as const)(
    "projects provider state %s as a real CTA",
    async (authority, label) => {
      const dictionary = await getDictionary("en")
      const navigation = buildDashboardNavigation(
        "en",
        dictionary,
        summaryForWorkspace({ providerAuthority: authority })
      )
      const provider = group(navigation, "services").sections.find(
        (section) => section.id === "servicesProviding"
      )?.items[0]

      expect(provider).toMatchObject({
        kind: "link",
        label,
        href: "/en/dashboard/services/provider/onboarding",
      })
    }
  )

  it("projects an approved provider and preserves the combined seller surface", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      summaryForWorkspace({
        shopAuthority: "AVAILABLE",
        providerAuthority: "AVAILABLE",
      })
    )
    const provider = group(navigation, "services").sections.find(
      (section) => section.id === "servicesProviding"
    )?.items[0]

    expect(provider).toMatchObject({
      kind: "link",
      id: "servicesProviderGigs",
      href: "/en/dashboard/services/provider/gigs",
    })
    expect(provider).toHaveProperty("activeMatch", "descendants")
    expect(
      group(navigation, "shop").sections.find(
        (section) => section.id === "shopSelling"
      )
    ).toBeUndefined()
    expect(dictionary.servicesProviderGigsTitle).toBeTruthy()
  })

  it("fails closed for restricted, blocked, and unavailable provider sources", async () => {
    const dictionary = await getDictionary("en")

    for (const authority of ["UNAVAILABLE", "NOT_IMPLEMENTED"] as const) {
      const navigation = buildDashboardNavigation(
        "en",
        dictionary,
        summaryForWorkspace({ providerAuthority: authority })
      )
      const providing = group(navigation, "services").sections.find(
        (section) => section.id === "servicesProviding"
      )

      expect(providing).toBeUndefined()
    }
  })

  it.each(["en", "ar"] as const)(
    "keeps public Browse children explicit and parents non-navigational in %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)
      const navigation = buildDashboardNavigation(
        locale,
        dictionary,
        summaryForWorkspace()
      )

      expect(group(navigation, "shop")).not.toHaveProperty("href")
      expect(group(navigation, "services")).not.toHaveProperty("href")
      expect(
        itemsIn(navigation, "shop").find((item) => item.id === "shopBrowse")
      ).toMatchObject({ href: `/${locale}/shop` })
      expect(
        itemsIn(navigation, "services").find(
          (item) => item.id === "servicesBrowse"
        )
      ).toMatchObject({ href: `/${locale}/services` })
    }
  )

  it("projects a Settings collapsible group with nested account destinations", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      summaryForWorkspace()
    )
    const settings = navigation.find((group) => group.id === "settings")

    expect(settings).toMatchObject({
      kind: "collapsible",
      label: dictionary.dashboardSettingsTitle,
      icon: "settings",
    })
    expect(
      settings?.kind === "collapsible"
        ? settings.sections.flatMap((section) =>
            section.items
              .filter((item) => item.kind === "link")
              .map((item) => [item.id, item.href])
          )
        : []
    ).toEqual([
      ["settings", "/en/dashboard/settings"],
      ["security", "/en/dashboard/settings/security"],
      ["addresses", "/en/dashboard/settings/addresses"],
      ["notifications", "/en/dashboard/settings/notifications"],
    ])
  })

  it("matches provider descendants without making public browse active", async () => {
    const dictionary = await getDictionary("en")
    const navigation = buildDashboardNavigation(
      "en",
      dictionary,
      summaryForWorkspace({ providerAuthority: "AVAILABLE" })
    )
    const serviceItems = itemsIn(navigation, "services").filter(
      (item): item is Extract<DashboardNavigationItem, { kind: "link" }> =>
        item.kind === "link"
    )
    const gigs = serviceItems.find((item) => item.id === "servicesProviderGigs")
    const browse = serviceItems.find((item) => item.id === "servicesBrowse")

    expect(
      isDashboardNavigationItemActive(
        "/en/dashboard/services/provider/gigs/1",
        gigs!
      )
    ).toBe(true)
    expect(
      isDashboardNavigationItemActive(
        "/en/dashboard/services/provider/gigs/1",
        browse!
      )
    ).toBe(false)
  })
})
