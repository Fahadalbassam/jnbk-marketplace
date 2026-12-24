import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AccountAddressesContent } from "@/components/jnbk/account/account-addresses-content"
import { AccountNotificationsContent } from "@/components/jnbk/account/account-notifications-content"
import { AccountOverviewContent } from "@/components/jnbk/account/account-overview-content"
import { AccountProfileContent } from "@/components/jnbk/account/account-profile-content"
import type { WorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"
import type { NotificationPreferencesV1 } from "@/lib/db/repositories/notification-preferences-document"
import type { PrivateProfileResponseV1 } from "@/lib/db/repositories/profile-document"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const profile: PrivateProfileResponseV1 = {
  displayName: "Current name",
  bio: "Current bio",
  avatarUrl: null,
  locale: "en",
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
  version: 3,
}

const preferences: NotificationPreferencesV1 = {
  inAppEnabled: true,
  transactionalEmailEnabled: true,
  securityAlertsEnabled: true,
  shopOrderUpdatesEnabled: true,
  shopPaymentUpdatesEnabled: true,
  shopShippingUpdatesEnabled: true,
  shopRefundUpdatesEnabled: true,
  shopSettlementUpdatesEnabled: true,
  servicesInquiryEnabled: true,
  servicesMessageEnabled: true,
  marketingEnabled: false,
  version: 4,
  updatedAt: "2026-07-01T00:00:00.000Z",
}

const workspaceSummary: WorkspaceSummaryV1 = {
  version: 1,
  profile: {
    availability: "AVAILABLE",
    completionState: "AVAILABLE",
    displayName: profile.displayName,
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
    completionState: "NEEDS_SETUP",
    ready: false,
  },
  setupProgress: {
    availability: "AVAILABLE",
    completed: 3,
    total: 4,
    percentage: 75,
  },
  needsAttention: [
    {
      id: "ADD_BUYER_ADDRESS",
      action: {
        id: "OPEN_BUYER_ADDRESSES",
        href: "/en/dashboard/settings/addresses",
      },
    },
  ],
  quickActions: [
    { id: "BROWSE_PRODUCTS", href: "/en/shop" },
    { id: "BROWSE_SERVICES", href: "/en/services" },
  ],
  buyerClient: { authority: "AVAILABLE", surface: "AVAILABLE" },
  shopSeller: {
    authority: "NOT_ACTIVATED",
    surface: "NOT_IMPLEMENTED",
    createListing: {
      authority: "NOT_ACTIVATED",
      surface: "NOT_IMPLEMENTED",
    },
    manageListings: {
      authority: "NOT_ACTIVATED",
      surface: "NOT_IMPLEMENTED",
    },
    publishListing: {
      authority: "NOT_ACTIVATED",
      surface: "NOT_IMPLEMENTED",
    },
  },
  servicesProvider: {
    authority: "NOT_ACTIVATED",
    surface: "NOT_IMPLEMENTED",
    readiness: "NOT_ACTIVATED",
    publishService: {
      authority: "NOT_ACTIVATED",
      surface: "NOT_IMPLEMENTED",
    },
  },
}

const csrfToken = "v1.test-nonce.1800000000.test-mac"
const csrfIssueRequest = [
  "/api/v1/security/csrf",
  {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
  },
] as const

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

function csrfIssueResponse(): Response {
  return jsonResponse({
    data: {
      csrfToken,
      headerName: "X-JNBK-CSRF",
      expiresAt: "2027-01-15T08:00:00.000Z",
    },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Dashboard account mutation states", () => {
  it("keeps editable user content direction-safe in Arabic", async () => {
    const dictionary = await getDictionary("ar")

    render(<AccountProfileContent dictionary={dictionary} profile={profile} />)

    expect(
      screen.getByLabelText(dictionary.accountProfileDisplayName)
    ).toHaveAttribute("dir", "auto")
    expect(screen.getByLabelText(dictionary.accountProfileBio)).toHaveAttribute(
      "dir",
      "auto"
    )
  })

  it("exposes readiness and address section titles as level-2 headings", async () => {
    const dictionary = await getDictionary("en")

    render(
      <>
        <AccountOverviewContent
          locale="en"
          dictionary={dictionary}
          summary={workspaceSummary}
        />
        <AccountAddressesContent
          dictionary={dictionary}
          buyerAddresses={[]}
          sellerAddresses={[]}
        />
      </>
    )

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: dictionary.dashboardSetupProgressTitle,
      })
    ).toBeInTheDocument()
    expect(
      screen.getAllByText(dictionary.dashboardSellerAddressReadiness)
    ).toHaveLength(1)
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: dictionary.accountAddressesBuyerSection,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: dictionary.accountAddressesSellerSection,
      })
    ).toBeInTheDocument()
  })

  it("saves supported profile fields with CAS and renders success", async () => {
    const dictionary = await getDictionary("en")
    const updated = {
      ...profile,
      displayName: "Updated name",
      version: 4,
    }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(csrfIssueResponse())
      .mockResolvedValueOnce(jsonResponse({ data: updated }))
    vi.stubGlobal("fetch", fetchMock)

    render(<AccountProfileContent dictionary={dictionary} profile={profile} />)

    expect(
      screen.getByLabelText(dictionary.accountProfileDisplayName)
    ).toHaveAttribute("dir", "auto")
    expect(screen.getByLabelText(dictionary.accountProfileBio)).toHaveAttribute(
      "dir",
      "auto"
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.accountProfileDisplayName),
      { target: { value: updated.displayName } }
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.accountProfileSave })
    )

    expect(
      await screen.findByText(dictionary.accountProfileSaved)
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenNthCalledWith(1, ...csrfIssueRequest)
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/account/profile",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-JNBK-CSRF": csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: 3,
          displayName: updated.displayName,
          bio: profile.bio,
        }),
      }
    )
  })

  it("fails closed before profile PATCH when CSRF issuance is invalid", async () => {
    const dictionary = await getDictionary("en")
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: {
          csrfToken,
          headerName: "X-UNTRUSTED-CSRF",
        },
      })
    )
    vi.stubGlobal("fetch", fetchMock)

    render(<AccountProfileContent dictionary={dictionary} profile={profile} />)

    fireEvent.change(
      screen.getByLabelText(dictionary.accountProfileDisplayName),
      { target: { value: "Blocked update" } }
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.accountProfileSave })
    )

    expect(
      await screen.findByText(dictionary.accountProfileSaveError)
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(...csrfIssueRequest)
  })

  it("presents an explicit profile version-conflict state", async () => {
    const dictionary = await getDictionary("en")
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(csrfIssueResponse())
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "VERSION_CONFLICT" } }, 409)
      )
    vi.stubGlobal("fetch", fetchMock)

    render(<AccountProfileContent dictionary={dictionary} profile={profile} />)

    fireEvent.change(
      screen.getByLabelText(dictionary.accountProfileDisplayName),
      { target: { value: "Conflicting name" } }
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.accountProfileSave })
    )

    expect(
      await screen.findAllByText(dictionary.accountProfileVersionConflict)
    ).not.toHaveLength(0)
    expect(fetchMock).toHaveBeenNthCalledWith(1, ...csrfIssueRequest)
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/account/profile",
      expect.objectContaining({
        headers: expect.objectContaining({ "X-JNBK-CSRF": csrfToken }),
      })
    )
  })

  it("updates mutable notification preferences and keeps security alerts disabled", async () => {
    const dictionary = await getDictionary("en")
    const updated = {
      ...preferences,
      marketingEnabled: true,
      version: 5,
    }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(csrfIssueResponse())
      .mockResolvedValueOnce(jsonResponse({ data: updated }))
    vi.stubGlobal("fetch", fetchMock)

    render(
      <AccountNotificationsContent
        dictionary={dictionary}
        preferences={preferences}
      />
    )

    expect(
      screen.getByRole("switch", {
        name: dictionary.accountNotificationsSecurityAlerts,
      })
    ).toHaveAttribute("aria-disabled", "true")

    fireEvent.click(
      screen.getByRole("switch", {
        name: dictionary.accountNotificationsMarketing,
      })
    )

    await waitFor(() => {
      expect(
        screen.getByText(dictionary.accountNotificationsSaved)
      ).toBeInTheDocument()
    })
    expect(fetchMock).toHaveBeenNthCalledWith(1, ...csrfIssueRequest)
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/account/notification-preferences",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-JNBK-CSRF": csrfToken,
        },
        body: JSON.stringify({
          expectedVersion: 4,
          marketingEnabled: true,
        }),
      }
    )
  })
})
