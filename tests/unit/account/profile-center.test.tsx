import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AccountProfileContent } from "@/components/jnbk/account/account-profile-content"
import { buildProviderActiveProfilePresentationBootstrap } from "@/lib/providers/profile/presentation-bootstrap"
import { createProviderActiveProfileEditorCopy } from "@/lib/providers/profile/presentation"
import type { PrivateProfileResponseV1 } from "@/lib/db/repositories/profile-document"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const privateProfile: PrivateProfileResponseV1 = Object.freeze({
  displayName: "Current name",
  bio: "Current public-safe summary",
  avatarUrl: null,
  locale: "en",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  version: 3,
})

const defaultWorkspace = Object.freeze({
  profileCompletionState: "NEEDS_SETUP" as const,
  setupProgress: Object.freeze({
    availability: "AVAILABLE" as const,
    completed: 2,
    total: 4,
    percentage: 50,
  }),
  sellerAuthority: "NOT_ACTIVATED" as const,
  providerAuthority: "NOT_ACTIVATED" as const,
  needsAttention: Object.freeze(["COMPLETE_PROFILE"] as const),
  credentialMethod: "google" as const,
})

describe("Marketplace Profile Center", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("surfaces the public-layout preview and omits non-writable role sections", async () => {
    const dictionary = await getDictionary("en")

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={defaultWorkspace}
      />
    )

    expect(
      screen.getByRole("button", { name: dictionary.profileCenterPreviewProfile })
    ).toHaveAttribute("href", "/en/profile/preview")
    const editorAvatar = document.querySelector(
      "[data-profile-editor-legacy-presentation] [data-slot='avatar']"
    )
    expect(editorAvatar).toHaveClass("rounded-full", "!size-24", "after:hidden")
    expect(editorAvatar).not.toHaveAttribute("data-size", "lg")
    expect(editorAvatar).not.toHaveClass("rounded-[8px]")
    expect(document.querySelector("[data-profile-editor-legacy-presentation]")).toBeInTheDocument()
    expect(document.querySelector("[data-profile-about-editor]")).toBeInTheDocument()
    expect(document.querySelector("[data-profile-strength-rail]")).toBeInTheDocument()
    expect(screen.getByText(dictionary.profileCenterProvidingServices)).toBeVisible()
    expect(screen.queryByText(dictionary.profileCenterSellingProducts)).toBeNull()
    expect(
      screen.queryByText(dictionary.profileCenterPrivateLabel)
    ).toBeNull()
    expect(
      screen.queryByRole("heading", {
        name: dictionary.profileCenterPublicPreviewTitle,
      })
    ).toBeNull()
    expect(screen.queryByText(dictionary.profileCenterFuture)).toBeNull()
    expect(document.body).not.toHaveTextContent("private-user-id-never-rendered")
    expect(document.querySelector('a[href*="public-profile"]')).toBeNull()
    expect(document.querySelector('a[href*="seller"]')).toBeNull()
    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/onboarding"]')
    ).not.toBeNull()
  })

  it("keeps the profile editor functional with visibility and save affordances", async () => {
    const dictionary = await getDictionary("en")
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={defaultWorkspace}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.accountProfileDisplayName),
      { target: { value: "Updated name" } }
    )
    fireEvent.change(screen.getByLabelText(dictionary.accountProfileBio), {
      target: { value: "Updated summary" },
    })

    expect(screen.queryByText(dictionary.profileCenterNotPublished)).toBeNull()
    expect(screen.getByText(dictionary.profileCenterIncomplete)).toBeVisible()
    const previewAction = screen.getByRole("button", {
      name: dictionary.profileCenterPreviewProfile,
    })
    expect(previewAction).toBeDisabled()
    expect(previewAction).not.toHaveAttribute("href")
    expect(
      document.querySelector("[data-profile-preview-dirty-guidance]")
    ).toHaveTextContent(dictionary.profilePreviewDescription)
    fireEvent.click(previewAction)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: dictionary.accountProfileSave })
    ).toBeEnabled()
    expect(
      screen.queryByText(dictionary.profileCenterComplete)
    ).toBeNull()
  })

  it("never presents the compatibility display name in the private editor", async () => {
    const dictionary = await getDictionary("en")

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={{ ...privateProfile, displayName: "  Member  " }}
        workspace={defaultWorkspace}
      />
    )

    expect(
      screen.getByLabelText(dictionary.accountProfileDisplayName)
    ).toHaveValue("")
    expect(screen.getAllByText(dictionary.profileCenterIncomplete)).not.toHaveLength(0)
    expect(document.body).not.toHaveTextContent("Member")
    expect(screen.queryByText(dictionary.profileCenterNotPublished)).toBeNull()
  })

  it("links provider setup to onboarding when setup or resume is appropriate", async () => {
    const dictionary = await getDictionary("en")

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={{
          ...defaultWorkspace,
          profileCompletionState: "AVAILABLE",
          providerAuthority: "NEEDS_SETUP",
        }}
      />
    )

    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/onboarding"]')
    ).not.toBeNull()
    expect(document.querySelector("[data-profile-marketplace-provider]")).not.toBeNull()
  })

  it("omits onboarding setup for active providers and exposes editor foundation data", async () => {
    const dictionary = await getDictionary("en")
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    const providerEditorCopy = createProviderActiveProfileEditorCopy(dictionary)

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={{
          ...defaultWorkspace,
          profileCompletionState: "AVAILABLE",
          providerAuthority: "AVAILABLE",
        }}
        activeProviderEditor={{
          profileVersion: 2,
          state: "active",
          publicVisibility: false,
          providerType: "individual",
          deliveryMode: "remote",
          workFocus: [],
          serviceTypeRequirements: [],
          regionCode: null,
          city: null,
          serviceAreaSummary: null,
          publicTitle: "Planner",
          publicSummary: "Plans.",
          skills: [],
          languages: [],
          availabilitySummary: "Weekdays",
          background: {
            optional: true,
            workExperience: [],
            education: [],
            credentials: [],
            portfolio: [],
          },
          workFocusActiveEditClassification: {
            classification: "NEEDS_SERVICE_RECONCILIATION",
            deferredTo: "P2D2C",
          },
        }}
        activeProviderBootstrap={bootstrap}
        providerEditorCopy={providerEditorCopy}
      />
    )

    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/onboarding"]')
    ).toBeNull()
    expect(
      document.querySelector("[data-profile-active-provider-editor]")
    ).not.toBeNull()
    expect(
      document.querySelector("[data-provider-active-profile-editor]")
    ).not.toBeNull()
  })

  it("does not turn seller authority into operational sections", async () => {
    const dictionary = await getDictionary("en")

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={{
          ...defaultWorkspace,
          profileCompletionState: "AVAILABLE",
          setupProgress: {
            availability: "AVAILABLE",
            completed: 4,
            total: 4,
            percentage: 100,
          },
          sellerAuthority: "AVAILABLE",
          providerAuthority: "NEEDS_SETUP",
          needsAttention: [],
        }}
      />
    )

    expect(screen.getByText(dictionary.profileCenterProvidingServices)).toBeVisible()
    expect(screen.queryByText(dictionary.profileCenterSellingProducts)).toBeNull()
    expect(document.querySelector('a[href*="listings"]')).toBeNull()
    expect(document.querySelector('a[href*="gigs"]')).toBeNull()
  })
})
