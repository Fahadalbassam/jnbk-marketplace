import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AccountProfileContent } from "@/components/jnbk/account/account-profile-content"
import { ProviderActiveProfileEditor } from "@/components/jnbk/providers/profile/provider-active-profile-editor"
import { buildProviderActiveProfilePresentationBootstrap } from "@/lib/providers/profile/presentation-bootstrap"
import { createProviderActiveProfileEditorCopy } from "@/lib/providers/profile/presentation"
import type { ProviderActiveProfileEditorV1 } from "@/lib/providers/profile/private-projection"
import type { PrivateProfileResponseV1 } from "@/lib/db/repositories/profile-document"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const csrfMock = vi.hoisted(() => vi.fn())
const fetchMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: csrfMock,
}))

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
  profileCompletionState: "AVAILABLE" as const,
  setupProgress: Object.freeze({
    availability: "AVAILABLE" as const,
    completed: 4,
    total: 4,
    percentage: 100,
  }),
  sellerAuthority: "NOT_ACTIVATED" as const,
  providerAuthority: "NOT_ACTIVATED" as const,
  needsAttention: Object.freeze([] as const),
  credentialMethod: "google" as const,
})

const REQUIRED_CATEGORY = "business.business-plans"
const REQUIRED_SKILL_ID = "skill.financial-forecasting"

function activeProviderEditor(
  overrides: Partial<ProviderActiveProfileEditorV1> = {}
): ProviderActiveProfileEditorV1 {
  const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
  const skillOption = bootstrap.skillOptions.find(
    (skill) => skill.skillId === REQUIRED_SKILL_ID
  )
  const skillLabel = skillOption?.label ?? "Forecasting"

  return Object.freeze({
    profileVersion: 2,
    state: "active" as const,
    publicVisibility: false,
    providerType: "individual" as const,
    deliveryMode: "remote" as const,
    workFocus: Object.freeze([
      Object.freeze({
        categoryKey: REQUIRED_CATEGORY,
        label: "Business plans",
      }),
    ]),
    serviceTypeRequirements: Object.freeze([]),
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: "Planner",
    publicSummary: "Plans events.",
    skills: Object.freeze([
      Object.freeze({
        skillId: REQUIRED_SKILL_ID,
        label: skillLabel,
      }),
    ]),
    languages: Object.freeze([
      Object.freeze({ code: "en", label: "English" }),
    ]),
    availabilitySummary: "Weekdays",
    background: Object.freeze({
      optional: true as const,
      workExperience: Object.freeze([
        Object.freeze({
          title: "Lead planner",
          organization: "Events Co",
          startYear: 2020,
        }),
      ]),
      education: Object.freeze([]),
      credentials: Object.freeze([
        Object.freeze({ name: "Self-submitted cert" }),
      ]),
      portfolio: Object.freeze([
        Object.freeze({
          title: "Sample work",
          description: "Details",
          showcasePublicly: true,
        }),
      ]),
    }),
    workFocusActiveEditClassification: Object.freeze({
      classification: "NEEDS_SERVICE_RECONCILIATION" as const,
      deferredTo: "P2D2C" as const,
    }),
    ...overrides,
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  csrfMock.mockReset()
})

describe("Provider active profile editor UI", () => {
  it("hides the provider editor for non-provider accounts", async () => {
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
      document.querySelector("[data-provider-active-profile-editor]")
    ).toBeNull()
    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/onboarding"]')
    ).not.toBeNull()
  })

  it("hides the provider editor for shop-only sellers", async () => {
    const dictionary = await getDictionary("en")
    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={{
          ...defaultWorkspace,
          sellerAuthority: "AVAILABLE",
          providerAuthority: "NOT_ACTIVATED",
        }}
      />
    )

    expect(
      document.querySelector("[data-provider-active-profile-editor]")
    ).toBeNull()
    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/onboarding"]')
    ).not.toBeNull()
  })

  it("shows the provider editor for active service providers", async () => {
    const dictionary = await getDictionary("en")
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    const providerEditorCopy = createProviderActiveProfileEditorCopy(dictionary)
    const editor = activeProviderEditor()

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={{
          ...defaultWorkspace,
          providerAuthority: "AVAILABLE",
        }}
        activeProviderEditor={editor}
        activeProviderBootstrap={bootstrap}
        providerEditorCopy={providerEditorCopy}
      />
    )

    expect(
      document.querySelector("[data-profile-active-provider-editor]")
    ).not.toBeNull()
    expect(
      document.querySelector("[data-provider-active-profile-editor]")
    ).not.toBeNull()
    expect(
      document.querySelector('a[href="/en/dashboard/services/provider/onboarding"]')
    ).toBeNull()
    expect(screen.getByLabelText(dictionary.accountProfileDisplayName)).toHaveValue(
      "Current name"
    )
  })

  it("keeps account profile independently editable", async () => {
    const dictionary = await getDictionary("en")
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    const providerEditorCopy = createProviderActiveProfileEditorCopy(dictionary)
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    fetchMock.mockResolvedValue(
      Response.json({
        data: {
          ...privateProfile,
          displayName: "Updated account",
          version: 4,
        },
      })
    )

    render(
      <AccountProfileContent
        locale="en"
        dictionary={dictionary}
        profile={privateProfile}
        workspace={{
          ...defaultWorkspace,
          providerAuthority: "AVAILABLE",
        }}
        activeProviderEditor={activeProviderEditor()}
        activeProviderBootstrap={bootstrap}
        providerEditorCopy={providerEditorCopy}
      />
    )

    fireEvent.change(screen.getByLabelText(dictionary.accountProfileDisplayName), {
      target: { value: "Updated account" },
    })
    const aside = document.querySelector("[data-profile-strength-rail]")
    expect(aside).not.toBeNull()
    fireEvent.click(
      within(aside as HTMLElement).getByRole("button", {
        name: dictionary.accountProfileSave,
      })
    )

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/account/profile",
        expect.objectContaining({ method: "PATCH" })
      )
    )
    expect(fetchMock.mock.calls[0]?.[1]?.body).not.toContain("ownerUserId")
    expect(fetchMock.mock.calls[0]?.[1]?.body).not.toContain("profileVersion")
  })

  it("initializes professional fields from the provider DTO", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    const editor = activeProviderEditor()

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={editor}
      />
    )

    expect(
      screen.getByLabelText(dictionary.providerOnboardingPublicTitleLabel)
    ).toHaveValue("Planner")
    expect(
      screen.getByLabelText(dictionary.providerOnboardingPublicSummaryLabel)
    ).toHaveValue("Plans events.")
    expect(
      screen.getByRole("checkbox", { name: editor.skills[0]!.label })
    ).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "English" })).toBeChecked()
  })

  it("saves professional profile through the permanent provider API", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    const refreshedEditor = activeProviderEditor({
      profileVersion: 3,
      publicTitle: "Updated title",
      publicSummary: "Updated summary",
    })

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (
        url.endsWith("/api/v1/providers/profile/professional-profile") &&
        init?.method === "PUT"
      ) {
        const body = JSON.parse(String(init.body))
        expect(body).toEqual({
          expectedVersion: 2,
          publicTitle: "Updated title",
          publicSummary: "Updated summary",
          skillIds: [REQUIRED_SKILL_ID],
          languageCodes: ["en"],
        })
        expect(body).not.toHaveProperty("ownerUserId")
        expect(body).not.toHaveProperty("providerProfileId")
        return Response.json({
          data: {
            profileVersion: 3,
            profileState: "ACTIVE",
            publicVisibility: false,
          },
        })
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        return Response.json({ data: refreshedEditor })
      }
      return Response.json({})
    })

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingPublicTitleLabel),
      { target: { value: "Updated title" } }
    )
    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingPublicSummaryLabel),
      { target: { value: "Updated summary" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[0]!
    )

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).endsWith("/api/v1/providers/profile/professional-profile")
        )
      ).toBe(true)
    )
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/api/v1/providers/onboarding")
      )
    ).toBe(false)
  })

  it("saves availability through the permanent provider API", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (
        url.endsWith("/api/v1/providers/profile/availability") &&
        init?.method === "PUT"
      ) {
        expect(JSON.parse(String(init.body))).toEqual({
          expectedVersion: 2,
          availabilitySummary: "Evenings only",
        })
        return Response.json({
          data: {
            profileVersion: 3,
            profileState: "ACTIVE",
            publicVisibility: false,
          },
        })
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        return Response.json({
          data: activeProviderEditor({
            profileVersion: 3,
            availabilitySummary: "Evenings only",
          }),
        })
      }
      return Response.json({})
    })

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingAvailabilityTitle),
      { target: { value: "Evenings only" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[1]!
    )

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).endsWith("/api/v1/providers/profile/availability")
        )
      ).toBe(true)
    )
  })

  it("saves background through the permanent provider API", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (
        url.endsWith("/api/v1/providers/profile/background") &&
        init?.method === "PUT"
      ) {
        const body = JSON.parse(String(init.body))
        expect(body.expectedVersion).toBe(2)
        expect(body).not.toHaveProperty("verified")
        expect(body).not.toHaveProperty("verificationTier")
        return Response.json({
          data: {
            profileVersion: 3,
            profileState: "ACTIVE",
            publicVisibility: false,
          },
        })
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        return Response.json({
          data: activeProviderEditor({ profileVersion: 3 }),
        })
      }
      return Response.json({})
    })

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    fireEvent.change(
      screen.getByDisplayValue("Lead planner"),
      { target: { value: "Updated planner role" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[2]!
    )

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).endsWith("/api/v1/providers/profile/background")
        )
      ).toBe(true)
    )
  })

  it("uses profileVersion distinct from account profile version", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (
        url.endsWith("/api/v1/providers/profile/professional-profile") &&
        init?.method === "PUT"
      ) {
        const body = JSON.parse(String(init.body))
        expect(body.expectedVersion).toBe(2)
        expect(body.expectedVersion).not.toBe(privateProfile.version)
        return Response.json({
          data: {
            profileVersion: 3,
            profileState: "ACTIVE",
            publicVisibility: false,
          },
        })
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        return Response.json({
          data: activeProviderEditor({ profileVersion: 3 }),
        })
      }
      return Response.json({})
    })

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor({ profileVersion: 2 })}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingPublicTitleLabel),
      { target: { value: "Changed" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[0]!
    )

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).endsWith("/api/v1/providers/profile/professional-profile")
        )
      ).toBe(true)
    )
  })

  it("advances version and uses the latest version on a second section save", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    const putVersions: number[] = []

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith("/api/v1/providers/profile/professional-profile")) {
        const body = JSON.parse(String(init?.body))
        putVersions.push(body.expectedVersion)
        return Response.json({
          data: {
            profileVersion: 3,
            profileState: "ACTIVE",
            publicVisibility: false,
          },
        })
      }
      if (url.endsWith("/api/v1/providers/profile/availability")) {
        const body = JSON.parse(String(init?.body))
        putVersions.push(body.expectedVersion)
        return Response.json({
          data: {
            profileVersion: 4,
            profileState: "ACTIVE",
            publicVisibility: false,
          },
        })
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        const version = putVersions.length === 0 ? 2 : putVersions.at(-1)! + 0
        return Response.json({
          data: activeProviderEditor({
            profileVersion: version === 2 ? 3 : 4,
            availabilitySummary:
              putVersions.length > 1 ? "New availability" : "Weekdays",
          }),
        })
      }
      return Response.json({})
    })

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingPublicTitleLabel),
      { target: { value: "Changed title" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[0]!
    )
    await waitFor(() => expect(putVersions).toEqual([2]))

    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingAvailabilityTitle),
      { target: { value: "New availability" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[1]!
    )
    await waitFor(() => expect(putVersions).toEqual([2, 3]))
  })

  it("refreshes on version conflict without blind retry", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    let putAttempts = 0
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (
        url.endsWith("/api/v1/providers/profile/professional-profile") &&
        init?.method === "PUT"
      ) {
        putAttempts += 1
        return Response.json(
          { error: { code: "PROVIDER_PROFILE_VERSION_CONFLICT" } },
          { status: 409 }
        )
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        return Response.json({
          data: activeProviderEditor({
            profileVersion: 9,
            publicTitle: "Authoritative title",
          }),
        })
      }
      return Response.json({})
    })

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.providerOnboardingPublicTitleLabel),
      { target: { value: "Stale edit" } }
    )
    fireEvent.click(
      screen.getAllByRole("button", { name: dictionary.accountProfileSave })[0]!
    )

    await waitFor(() => expect(putAttempts).toBe(1))
    await waitFor(() =>
      expect(
        screen.getAllByText(dictionary.providerOnboardingVersionConflict).length
      ).toBeGreaterThan(0)
    )
    expect(
      screen.getByLabelText(dictionary.providerOnboardingPublicTitleLabel)
    ).toHaveValue("Authoritative title")
  })

  it("keeps skills governed to work focus and work focus read-only", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    expect(document.querySelector("[data-provider-profile-work-focus]")).not.toBeNull()
    expect(
      screen.getByText(dictionary.profileCenterProviderWorkFocusDeferred)
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    ).toBeNull()
    expect(
      bootstrap.skillOptions
        .filter((skill) => skill.categoryKeys.includes(REQUIRED_CATEGORY))
        .every((skill) => screen.queryAllByRole("checkbox", { name: skill.label }).length > 0)
    ).toBe(true)
  })

  it("does not treat version conflict refresh failure as saved", async () => {
    const { resolveActiveProfileMutationFlow } = await import(
      "@/components/jnbk/providers/profile/mutation-outcome"
    )
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (
        url.endsWith("/api/v1/providers/profile/professional-profile") &&
        init?.method === "PUT"
      ) {
        return Response.json(
          { error: { code: "PROVIDER_PROFILE_VERSION_CONFLICT" } },
          { status: 409 }
        )
      }
      if (url.endsWith("/api/v1/providers/profile") && init?.method === "GET") {
        return Response.json({ error: { code: "DEPENDENCY_UNAVAILABLE" } }, { status: 503 })
      }
      return Response.json({})
    })

    const flow = await resolveActiveProfileMutationFlow(async () =>
      Object.freeze({ ok: false as const, code: "VERSION_CONFLICT" as const, saved: false })
    )

    expect(flow).toEqual(Object.freeze({ kind: "refresh_failed", saved: false }))
  })

  it("does not expose public visibility toggle or media upload controls", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("en")

    render(
      <ProviderActiveProfileEditor
        locale="en"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    expect(
      screen.getByText(dictionary.profileCenterProviderVisibilityPrivate)
    ).toBeVisible()
    expect(screen.queryByRole("button", { name: /make public/i })).toBeNull()
    expect(screen.queryByLabelText(/public handle/i)).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(document.body).not.toHaveTextContent("verifiedBy")
    expect(document.body).not.toHaveTextContent("verificationTier")
  })

  it("renders stable Arabic layout markers", async () => {
    const dictionary = await getDictionary("ar")
    const copy = createProviderActiveProfileEditorCopy(dictionary)
    const bootstrap = buildProviderActiveProfilePresentationBootstrap("ar")

    render(
      <ProviderActiveProfileEditor
        locale="ar"
        dictionary={copy}
        bootstrap={bootstrap}
        initialEditor={activeProviderEditor()}
      />
    )

    expect(
      screen.getByText(dictionary.profileCenterProviderWorkFocusDeferred)
    ).toBeVisible()
    expect(document.querySelector("[data-provider-active-profile-editor]")).not.toBeNull()
  })
})
