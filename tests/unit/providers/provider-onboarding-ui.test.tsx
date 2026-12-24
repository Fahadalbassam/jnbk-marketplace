import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ProviderOnboardingActionRow } from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { ProviderOnboardingAvailabilitySection } from "@/components/jnbk/providers/onboarding/provider-onboarding-availability"
import { ProviderOnboardingBackgroundSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-background"
import { ProviderOnboardingProfessionalProfileSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-professional-profile"
import { ProviderOnboardingWizard } from "@/components/jnbk/providers/onboarding/provider-onboarding-wizard"
import { buildProviderOnboardingPresentationBootstrap } from "@/lib/providers/onboarding/presentation-bootstrap"
import { createProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import { projectProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

const csrfMock = vi.hoisted(() => vi.fn())
const fetchMock = vi.hoisted(() => vi.fn())

const OPTIONAL_CATEGORY = "business.business-plans"
const REQUIRED_CATEGORY = "graphics-design.ui-ux-design"
const REQUIRED_GROUP = "dev-scope"
const REQUIRED_VALUE = "web-app"

vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: csrfMock,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  csrfMock.mockReset()
})

function notStartedProjection(locale: "en" | "ar"): ProviderOnboardingV1 {
  const result = projectProviderOnboardingV1({
    locale,
    profile: null,
    restrictions: null,
    phoneVerification: null,
    agreements: null,
    firstPrivateGigDraftPresent: null,
    accountState: "enabled",
    evaluatedAt: new Date("2026-08-20T00:00:00.000Z"),
  })
  if (!result.ok) throw new Error("projection failed")
  return result.value
}

function inProgressProjection(
  locale: "en" | "ar",
  nextAction: ProviderOnboardingV1["nextAction"],
  overrides: Partial<ProviderOnboardingV1> = {}
): ProviderOnboardingV1 {
  const base = notStartedProjection(locale)
  return Object.freeze({
    ...base,
    status: "IN_PROGRESS",
    profileVersion: 1,
    providerType: "individual",
    deliveryMode: "remote",
    workFocus: Object.freeze([]),
    serviceTypeRequirements: Object.freeze([]),
    publicTitle: null,
    publicSummary: null,
    skills: Object.freeze([]),
    languages: Object.freeze([]),
    availabilitySummary: null,
    background: Object.freeze({
      optional: true as const,
      workExperience: Object.freeze([]),
      education: Object.freeze([]),
      credentials: Object.freeze([]),
      portfolio: Object.freeze([]),
    }),
    nextAction,
    publicVisibility: false,
    ...overrides,
  })
}

function reviewProjection(locale: "en" | "ar"): ProviderOnboardingV1 {
  return inProgressProjection(locale, "CREATE_FIRST_SERVICE", {
    profileVersion: 4,
    workFocus: Object.freeze([
      Object.freeze({
        categoryKey: REQUIRED_CATEGORY,
        label: "UI/UX design",
      }),
    ]),
    serviceTypeRequirements: Object.freeze([
      Object.freeze({
        categoryKey: REQUIRED_CATEGORY,
        required: true,
        groupKey: REQUIRED_GROUP,
        groupLabel: "Development scope",
        allowedValues: Object.freeze([
          Object.freeze({ valueKey: REQUIRED_VALUE, label: "Web application" }),
        ]),
        selectedValueKeys: Object.freeze([REQUIRED_VALUE]),
      }),
    ]),
    publicTitle: "Designer",
    publicSummary: "Summary",
    skills: Object.freeze([
      Object.freeze({
        skillId: "skill.financial-forecasting",
        label: "Forecasting",
      }),
    ]),
    languages: Object.freeze([Object.freeze({ code: "en", label: "English" })]),
    availabilitySummary: "Remote",
    requirements: Object.freeze([
      Object.freeze({ stage: "WORK_FOCUS", state: "SATISFIED" }),
      Object.freeze({ stage: "PROFESSIONAL_PROFILE", state: "SATISFIED" }),
      Object.freeze({ stage: "AVAILABILITY", state: "SATISFIED" }),
      Object.freeze({ stage: "FIRST_SERVICE", state: "MISSING" }),
      Object.freeze({ stage: "AGREEMENTS", state: "UNAVAILABLE" }),
    ]),
  })
}

function isAuthoritativeGet(url: string, init?: RequestInit): boolean {
  return (
    url.endsWith("/api/v1/providers/onboarding") &&
    (!init?.method || init.method === "GET")
  )
}

function categoryOption(
  bootstrap: ReturnType<typeof buildProviderOnboardingPresentationBootstrap>,
  categoryKey: string
) {
  const option = bootstrap.categoryOptions.find(
    (candidate) => candidate.categoryKey === categoryKey
  )
  if (!option) throw new Error(`missing category fixture ${categoryKey}`)
  return option
}

function selectOptionalCategory(
  bootstrap: ReturnType<typeof buildProviderOnboardingPresentationBootstrap>
) {
  const optional = categoryOption(bootstrap, OPTIONAL_CATEGORY)
  return userEvent.click(screen.getByRole("checkbox", { name: optional.label }))
}

function selectRequiredCategoryWithScope(
  bootstrap: ReturnType<typeof buildProviderOnboardingPresentationBootstrap>
) {
  const required = categoryOption(bootstrap, REQUIRED_CATEGORY)
  if (!required.serviceType.required)
    throw new Error("expected required category")
  const governedValue = required.serviceType.allowedValues[0]
  if (!governedValue) throw new Error("missing governed value fixture")
  return userEvent
    .click(screen.getByRole("checkbox", { name: required.label }))
    .then(() =>
      userEvent.click(
        screen.getByRole("checkbox", { name: governedValue.label })
      )
    )
}

describe("provider onboarding UI", () => {
  it.each(["en", "ar"] as const)(
    "renders NOT_STARTED introduction for %s without raw keys",
    async (locale) => {
      const dictionary = await getDictionary(locale)
      const copy = createProviderOnboardingCopy(dictionary)
      const bootstrap = buildProviderOnboardingPresentationBootstrap(locale)

      render(
        <ProviderOnboardingWizard
          locale={locale}
          dictionary={copy}
          bootstrap={bootstrap}
          initialProjection={notStartedProjection(locale)}
        />
      )

      expect(
        screen.getByRole("heading", {
          level: 1,
          name: dictionary.providerOnboardingIntroTitle,
        })
      ).toBeVisible()
      expect(
        screen.getByRole("button", { name: dictionary.providerOnboardingStart })
      ).toBeVisible()
      expect(
        screen.getByText(dictionary.providerOnboardingExitSetup).closest("a")
      ).toHaveAttribute("href", `/${locale}/dashboard`)
      expect(
        document.querySelector("[data-provider-onboarding-intro]")
      ).not.toBeNull()
      expect(document.body.textContent).not.toMatch(/providerOnboarding[A-Z]/)
    }
  )

  it("offers a keyboard-accessible, non-mutating exit on every active section", async () => {
    vi.stubGlobal("fetch", fetchMock)
    const dictionary = await getDictionary("en")

    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={reviewProjection("en")}
      />
    )

    function getExitSetupLink() {
      const link = screen
        .getByText(dictionary.providerOnboardingExitSetup)
        .closest("a")
      expect(link).not.toBeNull()
      expect(link).toHaveAttribute("href", "/en/dashboard")
      return link as HTMLAnchorElement
    }

    const reviewExit = getExitSetupLink()
    await userEvent.tab()
    expect(reviewExit).toHaveFocus()

    for (const heading of [
      dictionary.providerOnboardingAvailabilityTitle,
      dictionary.providerOnboardingBackgroundTitle,
      dictionary.providerOnboardingProfessionalProfileTitle,
      dictionary.providerOnboardingWorkFocusTitle,
    ]) {
      fireEvent.click(
        screen.getByRole("button", { name: dictionary.onboardingBack })
      )
      expect(
        screen.getByRole("heading", { level: 1, name: new RegExp(heading) })
      ).toBeVisible()
      expect(getExitSetupLink()).toBeVisible()
    }

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses CSRF and Idempotency-Key for start and reuses the same key on retry", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const idempotencyKeys: string[] = []
    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (url.includes("/api/v1/security/csrf")) {
          return Response.json({ data: { "X-JNBK-CSRF": "csrf-token" } })
        }
        if (url.endsWith("/api/v1/providers/onboarding/start")) {
          idempotencyKeys.push(
            String(
              init?.headers &&
                (init.headers as Record<string, string>)["Idempotency-Key"]
            )
          )
          return new Response(null, { status: 500 })
        }
        return Response.json({ data: notStartedProjection("en") })
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={notStartedProjection("en")}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.providerOnboardingStart })
    )
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.providerOnboardingStart })
    )
    await waitFor(() => expect(idempotencyKeys.length).toBeGreaterThan(1))
    expect(idempotencyKeys[0]).toBeTruthy()
    expect(new Set(idempotencyKeys).size).toBe(1)
    expect(
      fetchMock.mock.calls.some(([url, init]) => {
        if (!String(url).endsWith("/api/v1/providers/onboarding/start"))
          return false
        const headers = init?.headers as Record<string, string>
        return headers["X-JNBK-CSRF"] === "csrf-token"
      })
    ).toBe(true)
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("userId")
  })

  it("performs exactly one POST and one authoritative GET on successful start", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    let postCount = 0
    let getCount = 0
    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith("/api/v1/providers/onboarding/start")) {
          postCount += 1
          return Response.json(
            {
              data: {
                profileState: "DRAFT",
                publicVisibility: false,
                idempotent: false,
              },
            },
            { status: 201 }
          )
        }
        if (isAuthoritativeGet(url, init)) {
          getCount += 1
          return Response.json({
            data: inProgressProjection("en", "COMPLETE_WORK_FOCUS"),
          })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={notStartedProjection("en")}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.providerOnboardingStart })
    )
    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: dictionary.providerOnboardingWorkFocusTitle,
        })
      ).toBeVisible()
    )
    expect(postCount).toBe(1)
    expect(getCount).toBe(1)
  })

  it("enters refresh recovery after POST success and GET failure without a second POST", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    let postCount = 0
    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith("/api/v1/providers/onboarding/start")) {
          postCount += 1
          return Response.json(
            {
              data: {
                profileState: "DRAFT",
                publicVisibility: false,
                idempotent: false,
              },
            },
            { status: 201 }
          )
        }
        if (isAuthoritativeGet(url, init)) {
          return new Response(null, { status: 503 })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={notStartedProjection("en")}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.providerOnboardingStart })
    )
    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingSavedRefreshFailed)
      ).toBeVisible()
    )
    expect(postCount).toBe(1)
    expect(
      screen.queryByRole("heading", {
        level: 1,
        name: dictionary.providerOnboardingWorkFocusTitle,
      })
    ).toBeNull()

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (isAuthoritativeGet(url, init)) {
          return Response.json({
            data: inProgressProjection("en", "COMPLETE_WORK_FOCUS"),
          })
        }
        return Response.json({})
      }
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingRetryRefresh,
      })
    )
    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: dictionary.providerOnboardingWorkFocusTitle,
        })
      ).toBeVisible()
    )
    expect(postCount).toBe(1)
  })

  it("optional service-type category creates no scope selector", async () => {
    const dictionary = await getDictionary("en")
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
    const optional = bootstrap.categoryOptions.find(
      (option) => option.categoryKey === OPTIONAL_CATEGORY
    )
    if (!optional) throw new Error("missing optional category fixture")

    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    fireEvent.click(screen.getByRole("checkbox", { name: optional.label }))
    expect(
      screen.queryByText(optional.serviceType.groupLabel ?? "Development scope")
    ).toBeNull()
  })

  it("required category renders governed service-type values and submits canonical keys", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
    const required = bootstrap.categoryOptions.find(
      (option) => option.categoryKey === REQUIRED_CATEGORY
    )
    if (!required?.serviceType.required)
      throw new Error("missing required category fixture")
    const governedValue = required.serviceType.allowedValues[0]
    if (!governedValue) throw new Error("missing governed value fixture")

    let putBody: Record<string, unknown> | null = null
    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          putBody = JSON.parse(String(init.body))
          return Response.json({
            data: {
              profileVersion: 2,
              profileState: "DRAFT",
              publicVisibility: false,
            },
          })
        }
        if (isAuthoritativeGet(url, init)) {
          return Response.json({
            data: inProgressProjection("en", "COMPLETE_PROFESSIONAL_PROFILE", {
              profileVersion: 2,
            }),
          })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    fireEvent.click(screen.getByRole("checkbox", { name: required.label }))
    expect(
      screen.getByText(required.serviceType.groupLabel ?? "Development scope")
    ).toBeVisible()
    fireEvent.click(screen.getByRole("checkbox", { name: governedValue.label }))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await waitFor(() => expect(putBody).not.toBeNull())
    const savedBody = putBody as unknown as Record<string, unknown>
    expect(savedBody.categoryKeys).toEqual([REQUIRED_CATEGORY])
    expect(savedBody.serviceTypeScopes).toEqual([
      {
        categoryKey: REQUIRED_CATEGORY,
        groupKey: required.serviceType.groupKey,
        valueKeys: [governedValue.valueKey],
      },
    ])
    expect(JSON.stringify(savedBody)).not.toContain(governedValue.label)
  })

  it("ordinary work-focus PUT does not open removal confirmations", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          return Response.json({
            data: {
              profileVersion: 2,
              profileState: "DRAFT",
              publicVisibility: false,
            },
          })
        }
        if (isAuthoritativeGet(url, init)) {
          return Response.json({
            data: inProgressProjection("en", "COMPLETE_PROFESSIONAL_PROFILE", {
              profileVersion: 2,
            }),
          })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    await selectOptionalCategory(bootstrap)
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: dictionary.providerOnboardingProfessionalProfileTitle,
        })
      ).toBeVisible()
    )
    expect(
      screen.queryByText(dictionary.providerOnboardingConsistencyTitle)
    ).toBeNull()
  })

  it("sends only explicitly checked consistency confirmations", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")

    let conflictCount = 0
    let confirmBody: Record<string, unknown> | null = null
    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          const body = JSON.parse(String(init.body))
          if (conflictCount === 0) {
            conflictCount += 1
            return Response.json(
              { error: { code: "PROVIDER_PROFILE_CONFLICT" } },
              { status: 409 }
            )
          }
          confirmBody = body
          return Response.json({
            data: {
              profileVersion: 2,
              profileState: "DRAFT",
              publicVisibility: false,
            },
          })
        }
        if (isAuthoritativeGet(url, init)) {
          return Response.json({
            data: inProgressProjection("en", "COMPLETE_PROFESSIONAL_PROFILE", {
              profileVersion: 2,
            }),
          })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    await selectRequiredCategoryWithScope(bootstrap)
    await userEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await screen.findByText(dictionary.providerOnboardingConsistencyTitle)
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: dictionary.providerOnboardingConsistencySkillRemoval,
      })
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingConsistencyConfirm,
      })
    )

    await waitFor(() => expect(confirmBody).not.toBeNull())
    const confirmed = confirmBody as unknown as Record<string, unknown>
    expect(confirmed.confirmIncompatibleSkillRemoval).toBe(true)
    expect(confirmed.confirmIncompatibleServiceTypeRemoval).toBeUndefined()
  })

  it("shows version-conflict loaded message after successful authoritative reload", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          return Response.json(
            { error: { code: "PROVIDER_PROFILE_VERSION_CONFLICT" } },
            { status: 409 }
          )
        }
        if (isAuthoritativeGet(url, init)) {
          return Response.json({
            data: inProgressProjection("en", "COMPLETE_WORK_FOCUS", {
              profileVersion: 9,
            }),
          })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    await selectRequiredCategoryWithScope(bootstrap)
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingVersionConflict)
      ).toBeVisible()
    )
    expect(
      screen.queryByText(dictionary.providerOnboardingSavedRefreshFailed)
    ).toBeNull()
  })

  it("does not claim latest version loaded when version-conflict reload fails", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          return Response.json(
            { error: { code: "PROVIDER_PROFILE_VERSION_CONFLICT" } },
            { status: 409 }
          )
        }
        if (isAuthoritativeGet(url, init)) {
          return new Response(null, { status: 503 })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    await selectRequiredCategoryWithScope(bootstrap)
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingSavedRefreshFailed)
      ).toBeVisible()
    )
    expect(
      screen.queryByText(dictionary.providerOnboardingVersionConflict)
    ).toBeNull()
  })

  it.each([
    [
      "professional-profile",
      ProviderOnboardingProfessionalProfileSection,
      "COMPLETE_PROFESSIONAL_PROFILE",
    ],
    [
      "background",
      ProviderOnboardingBackgroundSection,
      "COMPLETE_AVAILABILITY",
    ],
    [
      "availability",
      ProviderOnboardingAvailabilitySection,
      "COMPLETE_AVAILABILITY",
    ],
  ] as const)(
    "shows visible save error for %s on validation failure",
    async (_label, Section, nextAction) => {
      vi.stubGlobal("fetch", fetchMock)
      csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
      const dictionary = await getDictionary("en")
      const copy = createProviderOnboardingCopy(dictionary)
      const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
      const projection = inProgressProjection("en", nextAction, {
        publicTitle: "Title",
        publicSummary: "Summary",
        skills: Object.freeze([
          Object.freeze({
            skillId: "skill.financial-forecasting",
            label: "Forecasting",
          }),
        ]),
        languages: Object.freeze([
          Object.freeze({ code: "en", label: "English" }),
        ]),
        workFocus: Object.freeze([
          Object.freeze({
            categoryKey: REQUIRED_CATEGORY,
            label: "UI/UX design",
          }),
        ]),
        availabilitySummary: "Remote",
      })

      const paths = {
        "professional-profile":
          "/api/v1/providers/onboarding/professional-profile",
        background: "/api/v1/providers/onboarding/background",
        availability: "/api/v1/providers/onboarding/availability",
      } as const

      fetchMock.mockImplementation(
        async (input: RequestInfo, init?: RequestInit) => {
          const url = String(input)
          if (url.endsWith(paths[_label]) && init?.method === "PUT") {
            return Response.json(
              { error: { code: "VALIDATION_FAILED" } },
              { status: 400 }
            )
          }
          return Response.json({})
        }
      )

      render(
        <Section
          locale="en"
          dictionary={copy}
          bootstrap={bootstrap}
          projection={projection}
          submitting={false}
          onProjectionChange={vi.fn()}
          onContinue={vi.fn()}
          onBack={vi.fn()}
          onVersionConflictLoaded={vi.fn()}
          onRefreshFailure={vi.fn()}
        />
      )

      if (_label === "background") {
        fireEvent.click(
          screen.getByRole("button", {
            name: dictionary.providerOnboardingAddExperience,
          })
        )
        await userEvent.type(
          screen.getAllByRole("textbox")[0],
          "Product designer"
        )
        fireEvent.click(
          screen.getByRole("button", {
            name: dictionary.providerOnboardingSaveAndContinue,
          })
        )
      } else if (_label === "availability") {
        await userEvent.type(
          screen.getByRole("textbox"),
          "Remote availability summary"
        )
        fireEvent.click(
          screen.getByRole("button", {
            name: dictionary.providerOnboardingSaveAndContinue,
          })
        )
      } else {
        await userEvent.click(
          screen.getByRole("button", {
            name: dictionary.providerOnboardingSaveAndContinue,
          })
        )
      }

      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent(
          dictionary.providerOnboardingSaveError
        )
      )
    }
  )

  it("shows visible save error for work focus on validation failure", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          return Response.json(
            { error: { code: "VALIDATION_FAILED" } },
            { status: 400 }
          )
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    await selectOptionalCategory(bootstrap)
    await userEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        dictionary.providerOnboardingSaveError
      )
    )
  })

  it("saved PUT with failed GET shows refresh recovery without repeating PUT", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
    let putCount = 0

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input)
        if (
          url.endsWith("/api/v1/providers/onboarding/work-focus") &&
          init?.method === "PUT"
        ) {
          putCount += 1
          return Response.json({
            data: {
              profileVersion: 2,
              profileState: "DRAFT",
              publicVisibility: false,
            },
          })
        }
        if (isAuthoritativeGet(url, init)) {
          return new Response(null, { status: 503 })
        }
        return Response.json({})
      }
    )

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={bootstrap}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    await selectOptionalCategory(bootstrap)
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSaveAndContinue,
      })
    )

    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingSavedRefreshFailed)
      ).toBeVisible()
    )
    expect(putCount).toBe(1)
  })

  it("shows optional background labeling and allows skip without PUT", async () => {
    vi.stubGlobal("fetch", fetchMock)
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={inProgressProjection("en", "COMPLETE_AVAILABILITY")}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingBack })
    )
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: new RegExp(dictionary.providerOnboardingBackgroundOptional),
      })
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingSkipForNow,
      })
    )
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.providerOnboardingAvailabilityTitle,
      })
    ).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("renders review requirement statuses without fake future mutations", async () => {
    const dictionary = await getDictionary("en")
    const projection = reviewProjection("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={projection}
      />
    )

    expect(
      document.querySelector("[data-provider-onboarding-review]")
    ).not.toBeNull()
    expect(
      screen.getByText(dictionary.providerOnboardingRequirementFirstService)
    ).toBeVisible()
    expect(
      screen.getByText(dictionary.providerOnboardingRequirementAgreements)
    ).toBeVisible()
    expect(
      screen.queryByText(
        dictionary.providerOnboardingRequirementPhoneVerification
      )
    ).toBeNull()
    expect(
      screen.queryByText(
        dictionary.providerOnboardingRequirementReadyForActivation
      )
    ).toBeNull()
    expect(screen.queryByRole("button", { name: /publish/i })).toBeNull()
    expect(
      screen.queryByRole("button", {
        name: dictionary.providerOnboardingBackToDashboard,
      })
    ).toBeNull()
    expect(projection.publicVisibility).toBe(false)
  })

  it("does not expose upload inputs in background", async () => {
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={inProgressProjection("en", "COMPLETE_AVAILABILITY")}
      />
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingBack })
    )
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(
      screen.getByText(dictionary.providerOnboardingCredentialTrustDisclaimer)
    ).toBeVisible()
  })

  it("uses focused-shell-compatible progress anatomy on work focus", async () => {
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )

    const progress = screen.getByRole("progressbar", {
      name: dictionary.providerOnboardingProgressLabel,
    })
    expect(progress).toHaveAttribute("aria-valuetext", "1 of 5")
    expect(document.querySelector('[data-slot="card"]')).toBeNull()
    expect(document.body).not.toHaveTextContent("%")
  })

  it("does not persist wizard authority in localStorage", async () => {
    const dictionary = await getDictionary("en")
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={inProgressProjection("en", "COMPLETE_WORK_FOCUS")}
      />
    )
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it("renders Arabic labels for provider onboarding", async () => {
    const dictionary = await getDictionary("ar")
    render(
      <ProviderOnboardingWizard
        locale="ar"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("ar")}
        initialProjection={inProgressProjection("ar", "COMPLETE_WORK_FOCUS")}
      />
    )
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.providerOnboardingWorkFocusTitle,
      })
    ).toBeVisible()
    expect(document.documentElement.getAttribute("dir")).not.toBe("ltr")
  })

  it("uses RTL forward/back icon direction in action rows", async () => {
    const dictionary = await getDictionary("ar")
    render(
      <ProviderOnboardingActionRow
        locale="ar"
        dictionary={createProviderOnboardingCopy(dictionary)}
        showBack
        onBack={vi.fn()}
        primaryLabel={dictionary.providerOnboardingSaveAndContinue}
        onPrimary={vi.fn()}
      />
    )
    expect(document.querySelector('[data-icon="inline-end"]')).toBeTruthy()
    expect(document.querySelector('[data-icon="inline-start"]')).toBeTruthy()
  })

  it("uses dir=auto on mixed-script inputs in professional profile", async () => {
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingProfessionalProfileSection
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        projection={inProgressProjection(
          "en",
          "COMPLETE_PROFESSIONAL_PROFILE",
          {
            workFocus: Object.freeze([
              Object.freeze({
                categoryKey: REQUIRED_CATEGORY,
                label: "UI/UX design",
              }),
            ]),
          }
        )}
        submitting={false}
        onProjectionChange={vi.fn()}
        onContinue={vi.fn()}
        onBack={vi.fn()}
        onVersionConflictLoaded={vi.fn()}
        onRefreshFailure={vi.fn()}
      />
    )
    expect(document.querySelector('input[dir="auto"]')).not.toBeNull()
    expect(document.querySelector('textarea[dir="auto"]')).not.toBeNull()
  })
})

describe("provider onboarding presentation bootstrap", () => {
  it("lists published category and language options without release authority", () => {
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
    expect(bootstrap.categoryOptions.length).toBeGreaterThan(0)
    expect(bootstrap.languageOptions).toHaveLength(15)
    expect(bootstrap.deliveryModes).toEqual(["remote"])
    expect(JSON.stringify(bootstrap)).not.toMatch(
      /releaseId|releaseHash|releaseVersion/
    )
  })

  it("lists provider skills for presentation filtering", () => {
    const bootstrap = buildProviderOnboardingPresentationBootstrap("en")
    expect(bootstrap.skillOptions.length).toBeGreaterThan(0)
    expect(bootstrap.skillOptions[0]).toMatchObject({
      skillId: expect.any(String),
      label: expect.any(String),
      categoryKeys: expect.any(Array),
    })
  })
})
