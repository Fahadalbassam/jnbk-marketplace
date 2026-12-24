import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ProviderOnboardingAgreementSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-agreement"
import type { ProviderAgreementGetDto } from "@/components/jnbk/providers/onboarding/provider-agreement-client"
import { ProviderOnboardingReviewSection } from "@/components/jnbk/providers/onboarding/provider-onboarding-review"
import { ProviderOnboardingWizard } from "@/components/jnbk/providers/onboarding/provider-onboarding-wizard"
import { createProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import { buildProviderOnboardingPresentationBootstrap } from "@/lib/providers/onboarding/presentation-bootstrap"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const csrfMock = vi.hoisted(() => vi.fn())
const fetchMock = vi.hoisted(() => vi.fn())
const replaceMock = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}))

const CONTENT_HASH = "a".repeat(64)
const TEST_EN = "Test provider agreement for UI contract."
const TEST_AR = "اتفاقية اختبار لواجهة المستخدم."

vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: csrfMock,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  csrfMock.mockReset()
  replaceMock.mockReset()
  vi.spyOn(Storage.prototype, "setItem").mockRestore()
})

function noCurrentAgreement(): ProviderAgreementGetDto {
  return Object.freeze({
    agreementKey: "PROVIDER_AGREEMENT",
    readiness: "NO_CURRENT_AGREEMENT",
    current: null,
    currentVersion: null,
    contentHash: null,
    acceptedCurrent: false,
    acceptedAt: null,
  })
}

function currentAgreement(
  overrides: Partial<ProviderAgreementGetDto> = {},
  contentOverrides: Partial<{ en: string; ar: string }> = {}
): ProviderAgreementGetDto {
  return Object.freeze({
    agreementKey: "PROVIDER_AGREEMENT",
    readiness: "CURRENT_NOT_ACCEPTED",
    current: Object.freeze({
      version: "v1",
      effectiveAt: "2026-08-01T09:00:00.000Z",
      contentHash: CONTENT_HASH,
      contentByLocale: Object.freeze({
        en: contentOverrides.en ?? TEST_EN,
        ar: contentOverrides.ar ?? TEST_AR,
      }),
    }),
    currentVersion: "v1",
    contentHash: CONTENT_HASH,
    acceptedCurrent: false,
    acceptedAt: null,
    ...overrides,
  })
}

function agreementsProjection(locale: "en" | "ar"): ProviderOnboardingV1 {
  return Object.freeze({
    status: "IN_PROGRESS",
    locale,
    profileVersion: 3,
    providerType: "individual",
    deliveryMode: "remote",
    workFocus: Object.freeze([]),
    serviceTypeRequirements: Object.freeze([]),
    publicTitle: "Designer",
    publicSummary: "Summary",
    skills: Object.freeze([]),
    languages: Object.freeze([]),
    availabilitySummary: "Remote",
    background: Object.freeze({
      optional: true as const,
      workExperience: Object.freeze([]),
      education: Object.freeze([]),
      credentials: Object.freeze([]),
      portfolio: Object.freeze([]),
    }),
    requirements: Object.freeze([
      Object.freeze({ stage: "AGREEMENTS", state: "MISSING" }),
    ]),
    nextAction: "ACCEPT_AGREEMENTS",
    publicVisibility: false,
  })
}

function isAgreementGet(url: string, init?: RequestInit): boolean {
  return (
    url.endsWith("/api/v1/providers/agreement") &&
    (!init?.method || init.method === "GET")
  )
}

function isOnboardingGet(url: string, init?: RequestInit): boolean {
  return (
    url.endsWith("/api/v1/providers/onboarding") &&
    (!init?.method || init.method === "GET")
  )
}

async function renderAgreementSection(locale: "en" | "ar" = "en") {
  const dictionary = await getDictionary(locale)
  const copy = createProviderOnboardingCopy(dictionary)
  return render(
    <ProviderOnboardingAgreementSection
      locale={locale}
      dictionary={copy}
      projection={agreementsProjection(locale)}
      onProjectionChange={vi.fn()}
      onBack={vi.fn()}
    />
  )
}

describe("provider agreement onboarding UI", () => {
  it("renders unavailable state for NO_CURRENT_AGREEMENT without acceptance controls", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({ data: noCurrentAgreement() })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")

    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingAgreementUnavailableDescription)
      ).toBeVisible()
    )
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(
      screen.queryByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    ).toBeNull()
    expect(
      screen.getAllByRole("button", { name: dictionary.onboardingBack })
    ).toHaveLength(1)
  })

  it("renders metadata and EN/AR tabs for a complete current agreement", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({ data: currentAgreement() })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")

    await waitFor(() =>
      expect(screen.getByText("v1")).toBeVisible()
    )
    expect(screen.getByText(TEST_EN)).toBeVisible()
    fireEvent.click(
      screen.getByRole("tab", {
        name: dictionary.providerOnboardingAgreementLanguageArabic,
      })
    )
    expect(screen.getByText(TEST_AR)).toBeVisible()
    expect(screen.getByText("v1")).toBeVisible()
    const tabsList = document.querySelector('[data-slot="tabs-list"]')
    expect(tabsList?.className).toContain("gap-0")
    expect(tabsList?.className).toContain("overflow-hidden")
    const tabTriggers = document.querySelectorAll('[data-slot="tabs-trigger"]')
    expect(tabTriggers.length).toBe(2)
    for (const trigger of tabTriggers) {
      expect(trigger.className).toContain("rounded-none")
      expect(trigger.className).toContain("border-transparent")
    }
  })

  it.each([
    ["missing EN", { en: "" }],
    ["missing AR", { ar: "" }],
  ] as const)("fails closed when %s", async (_label, contentOverrides) => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({
          data: currentAgreement({}, contentOverrides),
        })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")

    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingAgreementContentUnavailable)
      ).toBeVisible()
    )
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(
      screen.queryByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    ).toBeNull()
  })

  it("keeps the acceptance checkbox unchecked by default and gates Accept", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({ data: currentAgreement() })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")

    await waitFor(() =>
      expect(screen.getByRole("checkbox")).not.toBeChecked()
    )
    const acceptButton = screen.getByRole("button", {
      name: dictionary.providerOnboardingAgreementAcceptAndContinue,
    })
    const backButton = screen.getByRole("button", { name: dictionary.onboardingBack })
    expect(acceptButton).toBeDisabled()
    expect(backButton).toBeEnabled()
    await userEvent.click(screen.getByRole("checkbox"))
    expect(acceptButton).toBeEnabled()
    expect(backButton).toBeEnabled()
  })

  it("renders the full agreement body inside a bounded scroll panel", async () => {
    vi.stubGlobal("fetch", fetchMock)
    const longEn = `${TEST_EN}\n${"Section line.\n".repeat(40)}`
    const longAr = `${TEST_AR}\n${"سطر القسم.\n".repeat(40)}`
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({
          data: currentAgreement({}, { en: longEn, ar: longAr }),
        })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")

    await waitFor(() =>
      expect(
        document.querySelector('[data-provider-agreement-content]')
      ).not.toBeNull()
    )
    const scrollPanel = document.querySelector(
      '[data-provider-agreement-scroll]'
    )
    expect(scrollPanel).not.toBeNull()
    expect(scrollPanel?.className).toContain("h-[min(24rem,50vh)]")
    expect(scrollPanel?.className).toContain("overflow-hidden")
    const enContent = document.querySelector(
      '[data-provider-agreement-content]'
    )
    expect(enContent?.textContent).toBe(longEn)

    fireEvent.click(
      screen.getByRole("tab", {
        name: dictionary.providerOnboardingAgreementLanguageArabic,
      })
    )
    const arContent = document.querySelector(
      '[data-provider-agreement-content]'
    )
    expect(arContent?.textContent).toBe(longAr)
  })

  it("does not POST when switching EN/AR tabs", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        return Response.json({ data: currentAgreement() })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept")) {
        throw new Error("accept POST must not run during tab switching")
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByText(TEST_EN)).toBeVisible())

    fireEvent.click(
      screen.getByRole("tab", {
        name: dictionary.providerOnboardingAgreementLanguageArabic,
      })
    )
    expect(screen.getByText(TEST_AR)).toBeVisible()
    fireEvent.click(
      screen.getByRole("tab", {
        name: dictionary.providerOnboardingAgreementLanguageEnglish,
      })
    )
    expect(screen.getByText(TEST_EN)).toBeVisible()

    const acceptPosts = fetchMock.mock.calls.filter(
      ([input, init]) =>
        String(input).endsWith("/api/v1/providers/agreement/accept") &&
        init?.method === "POST"
    )
    expect(acceptPosts).toHaveLength(0)
  })

  it("disables duplicate primary submission while accepting but keeps Back enabled until accepting starts", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    let resolveAcceptFn: (value: Response) => void = () => {}

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        return Response.json({ data: currentAgreement() })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        return new Promise<Response>((resolve) => {
          resolveAcceptFn = resolve
        })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))

    const acceptButton = screen.getByRole("button", {
      name: dictionary.providerOnboardingAgreementAcceptAndContinue,
    })
    const backButton = screen.getByRole("button", { name: dictionary.onboardingBack })
    expect(backButton).toBeEnabled()

    fireEvent.click(acceptButton)
    await waitFor(() => expect(acceptButton).toBeDisabled())
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-disabled", "true")
    expect(backButton).toBeDisabled()

    resolveAcceptFn(
      Response.json(
        {
          data: {
            version: "v1",
            contentHash: CONTENT_HASH,
            acceptedAt: "2026-08-01T10:00:00.000Z",
            alreadyAccepted: false,
          },
        },
        { status: 201 }
      )
    )
  })

  it("posts only version and contentHash with Idempotency-Key", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    let postBody: Record<string, unknown> | null = null
    let idempotencyKey: string | null = null
    let accepted = false

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        return Response.json({
          data: currentAgreement({
            acceptedCurrent: accepted,
            readiness: accepted ? "CURRENT_ACCEPTED" : "CURRENT_NOT_ACCEPTED",
          }),
        })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        postBody = JSON.parse(String(init.body))
        idempotencyKey = String(
          (init.headers as Record<string, string>)["Idempotency-Key"]
        )
        accepted = true
        return Response.json(
          {
            data: {
              version: "v1",
              contentHash: CONTENT_HASH,
              acceptedAt: "2026-08-01T10:00:00.000Z",
              alreadyAccepted: false,
            },
          },
          { status: 201 }
        )
      }
      if (isOnboardingGet(url, init)) {
        return Response.json({ data: agreementsProjection("en") })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )

    await waitFor(() => expect(postBody).not.toBeNull())
    const body = postBody as unknown as Record<string, unknown>
    expect(body).toEqual({
      version: "v1",
      contentHash: CONTENT_HASH,
    })
    expect(idempotencyKey).toBeTruthy()
    expect(JSON.stringify(body)).not.toContain("agreementKey")
    expect(JSON.stringify(body)).not.toContain("ownerUserId")
    expect(JSON.stringify(body)).not.toContain("providerCandidateId")
  })

  it.each([
    ["network failure", () => Promise.reject(new Error("network"))],
    [
      "WRITE_OUTCOME_UNCERTAIN",
      () =>
        Response.json(
          { error: { code: "WRITE_OUTCOME_UNCERTAIN" } },
          { status: 409 }
        ),
    ],
    [
      "IDEMPOTENCY_OPERATION_IN_PROGRESS",
      () =>
        Response.json(
          { error: { code: "IDEMPOTENCY_OPERATION_IN_PROGRESS" } },
          { status: 409 }
        ),
    ],
  ] as const)("reuses the same idempotency key after %s", async (_label, postResponse) => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const keys: string[] = []
    let postAttempts = 0

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        return Response.json({ data: currentAgreement() })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        keys.push(
          String((init.headers as Record<string, string>)["Idempotency-Key"])
        )
        postAttempts += 1
        if (postAttempts === 1) {
          return postResponse()
        }
        return Response.json(
          {
            data: {
              version: "v1",
              contentHash: CONTENT_HASH,
              acceptedAt: "2026-08-01T10:00:00.000Z",
              alreadyAccepted: false,
            },
          },
          { status: 201 }
        )
      }
      if (isOnboardingGet(url, init)) {
        return Response.json({
          data: agreementsProjection("en"),
        })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )
    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingAgreementUncertainMessage)
      ).toBeVisible()
    )
    fireEvent.click(screen.getByRole("button", { name: dictionary.retry }))
    await waitFor(() => expect(keys.length).toBeGreaterThan(1))
    expect(new Set(keys).size).toBe(1)
  })

  it("refreshes stale content and requires a new acceptance intent", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const keys: string[] = []
    let agreementGetCount = 0
    let accepted = false

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        agreementGetCount += 1
        const version =
          accepted || agreementGetCount > 1 ? "v2" : "v1"
        return Response.json({
          data: currentAgreement({
            acceptedCurrent: accepted,
            readiness: accepted ? "CURRENT_ACCEPTED" : "CURRENT_NOT_ACCEPTED",
            current: Object.freeze({
              version,
              effectiveAt: "2026-08-01T09:00:00.000Z",
              contentHash: CONTENT_HASH,
              contentByLocale: Object.freeze({
                en:
                  version === "v1"
                    ? TEST_EN
                    : "Updated test provider agreement.",
                ar:
                  version === "v1"
                    ? TEST_AR
                    : "اتفاقية اختبار محدّثة.",
              }),
            }),
            currentVersion: version,
          }),
        })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        keys.push(
          String((init.headers as Record<string, string>)["Idempotency-Key"])
        )
        if (keys.length === 1) {
          return Response.json(
            { error: { code: "PROVIDER_AGREEMENT_VERSION_STALE" } },
            { status: 409 }
          )
        }
        accepted = true
        return Response.json(
          {
            data: {
              version: "v2",
              contentHash: CONTENT_HASH,
              acceptedAt: "2026-08-01T10:00:00.000Z",
              alreadyAccepted: false,
            },
          },
          { status: 201 }
        )
      }
      if (isOnboardingGet(url, init)) {
        return Response.json({ data: agreementsProjection("en") })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByText("v1")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )
    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingAgreementStaleMessage)
      ).toBeVisible()
    )
    expect(screen.getByRole("checkbox")).not.toBeChecked()
    await waitFor(() => expect(screen.getByText("v2")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )
    await waitFor(() => expect(keys.length).toBe(2))
    expect(new Set(keys).size).toBe(2)
  })

  it("returns to unavailable state when acceptance reports NOT_AVAILABLE", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        if (init?.method === "GET" && fetchMock.mock.calls.length > 2) {
          return Response.json({ data: noCurrentAgreement() })
        }
        return Response.json({ data: currentAgreement() })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        return Response.json(
          { error: { code: "PROVIDER_AGREEMENT_NOT_AVAILABLE" } },
          { status: 503 }
        )
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )
    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingAgreementUnavailableDescription)
      ).toBeVisible()
    )
    expect(screen.queryByRole("checkbox")).toBeNull()
  })

  it("shows accepted state without another accept action", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({
          data: currentAgreement({
            acceptedCurrent: true,
            readiness: "CURRENT_ACCEPTED",
            acceptedAt: "2026-08-01T10:00:00.000Z",
          }),
        })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    await renderAgreementSection("en")

    await waitFor(() =>
      expect(
        screen.getByText(dictionary.providerOnboardingAgreementAcceptedLabel)
      ).toBeVisible()
    )
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(
      screen.queryByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    ).toBeNull()
  })

  it("renders agreement content as plain text without dangerouslySetInnerHTML", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({
          data: currentAgreement(
            {},
            { en: "<script>alert(1)</script>\nLine two" }
          ),
        })
      }
      return Response.json({})
    })

    await renderAgreementSection("en")
    await waitFor(() =>
      expect(screen.getByText("<script>alert(1)</script>", { exact: false })).toBeVisible()
    )
    expect(document.querySelector("[data-provider-agreement-content]")?.innerHTML).not.toContain(
      "<script>"
    )
  })

  it.each(["en", "ar"] as const)("applies %s view direction on agreement content", async (locale) => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({ data: currentAgreement() })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary(locale)
    await renderAgreementSection(locale)
    await waitFor(() =>
      expect(
        screen.getByRole("tab", {
          name: dictionary.providerOnboardingAgreementLanguageEnglish,
        })
      ).toBeVisible()
    )
    if (locale === "ar") {
      fireEvent.click(
        screen.getByRole("tab", {
          name: dictionary.providerOnboardingAgreementLanguageArabic,
        })
      )
      expect(
        document.querySelector('[data-provider-agreement-content][dir="rtl"]')
      ).not.toBeNull()
    } else {
      expect(
        document.querySelector('[data-provider-agreement-content][dir="ltr"]')
      ).not.toBeNull()
    }
  })

  it("does not persist agreement authority in localStorage", async () => {
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      if (isAgreementGet(String(input), init)) {
        return Response.json({ data: currentAgreement() })
      }
      return Response.json({})
    })
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    await renderAgreementSection("en")
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    expect(setItem).not.toHaveBeenCalled()
  })

  it("routes ACCEPT_AGREEMENTS to the agreement surface in the wizard", async () => {
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={agreementsProjection("en")}
      />
    )
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.providerOnboardingAgreementTitle,
      })
    ).toBeVisible()
  })
})

function reviewProjectionWithPendingAgreement(
  locale: "en" | "ar"
): ProviderOnboardingV1 {
  return Object.freeze({
    status: "IN_PROGRESS",
    locale,
    profileVersion: 4,
    providerType: "individual",
    deliveryMode: "remote",
    workFocus: Object.freeze([]),
    serviceTypeRequirements: Object.freeze([]),
    publicTitle: "Designer",
    publicSummary: "Summary",
    skills: Object.freeze([]),
    languages: Object.freeze([]),
    availabilitySummary: "Remote",
    background: Object.freeze({
      optional: true as const,
      workExperience: Object.freeze([]),
      education: Object.freeze([]),
      credentials: Object.freeze([]),
      portfolio: Object.freeze([]),
    }),
    requirements: Object.freeze([
      Object.freeze({ stage: "WORK_FOCUS", state: "SATISFIED" }),
      Object.freeze({ stage: "PROFESSIONAL_PROFILE", state: "SATISFIED" }),
      Object.freeze({ stage: "AVAILABILITY", state: "SATISFIED" }),
      Object.freeze({ stage: "FIRST_SERVICE", state: "SATISFIED" }),
      Object.freeze({ stage: "AGREEMENTS", state: "MISSING" }),
    ]),
    nextAction: "ACCEPT_AGREEMENTS",
    publicVisibility: false,
  })
}

function postAgreementProjection(
  locale: "en" | "ar",
  nextAction: ProviderOnboardingV1["nextAction"]
): ProviderOnboardingV1 {
  const requirements =
    nextAction === "CREATE_FIRST_SERVICE"
      ? Object.freeze([
          Object.freeze({ stage: "WORK_FOCUS", state: "SATISFIED" }),
          Object.freeze({ stage: "PROFESSIONAL_PROFILE", state: "SATISFIED" }),
          Object.freeze({ stage: "AVAILABILITY", state: "SATISFIED" }),
          Object.freeze({ stage: "FIRST_SERVICE", state: "MISSING" }),
          Object.freeze({ stage: "AGREEMENTS", state: "SATISFIED" }),
        ])
      : Object.freeze([
          Object.freeze({ stage: "WORK_FOCUS", state: "SATISFIED" }),
          Object.freeze({ stage: "PROFESSIONAL_PROFILE", state: "SATISFIED" }),
          Object.freeze({ stage: "AVAILABILITY", state: "SATISFIED" }),
          Object.freeze({ stage: "FIRST_SERVICE", state: "SATISFIED" }),
          Object.freeze({ stage: "AGREEMENTS", state: "SATISFIED" }),
        ])

  return Object.freeze({
    status: "IN_PROGRESS",
    locale,
    profileVersion: 4,
    providerType: "individual",
    deliveryMode: "remote",
    workFocus: Object.freeze([]),
    serviceTypeRequirements: Object.freeze([]),
    publicTitle: "Designer",
    publicSummary: "Summary",
    skills: Object.freeze([]),
    languages: Object.freeze([]),
    availabilitySummary: "Remote",
    background: Object.freeze({
      optional: true as const,
      workExperience: Object.freeze([]),
      education: Object.freeze([]),
      credentials: Object.freeze([]),
      portfolio: Object.freeze([]),
    }),
    requirements,
    nextAction,
    publicVisibility: false,
  })
}

describe("provider onboarding review agreement navigation", () => {
  it("shows Continue to Provider Agreement only when nextAction is ACCEPT_AGREEMENTS", async () => {
    const dictionary = await getDictionary("en")
    const copy = createProviderOnboardingCopy(dictionary)
    const onOpenAgreements = vi.fn()

    render(
      <ProviderOnboardingReviewSection
        locale="en"
        dictionary={copy}
        projection={reviewProjectionWithPendingAgreement("en")}
        onBack={vi.fn()}
        onOpenAgreements={onOpenAgreements}
      />
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: new RegExp(dictionary.providerOnboardingAgreementContinueAction),
      })
    )
    expect(onOpenAgreements).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole("link", {
        name: dictionary.providerOnboardingCreateFirstService,
      })
    ).toBeNull()
  })

  it("redirects to services workspace when authoritative refresh reports COMPLETED", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const refreshedProjection = Object.freeze({
      ...postAgreementProjection("en", "NONE"),
      status: "COMPLETED" as const,
      nextAction: "NONE" as const,
    })
    let accepted = false

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        return Response.json({
          data: currentAgreement({
            acceptedCurrent: accepted,
            readiness: accepted ? "CURRENT_ACCEPTED" : "CURRENT_NOT_ACCEPTED",
            acceptedAt: accepted ? "2026-08-01T10:00:00.000Z" : null,
          }),
        })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        accepted = true
        return Response.json(
          {
            data: {
              version: "v1",
              contentHash: CONTENT_HASH,
              acceptedAt: "2026-08-01T10:00:00.000Z",
              alreadyAccepted: false,
            },
          },
          { status: 201 }
        )
      }
      if (isOnboardingGet(url, init)) {
        return Response.json({ data: refreshedProjection })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={agreementsProjection("en")}
      />
    )

    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/en/dashboard/services")
    )
    expect(
      document.querySelector("[data-provider-onboarding-review]")
    ).toBeNull()
  })

  it("does not redirect when authoritative refresh remains incomplete", async () => {
    vi.stubGlobal("fetch", fetchMock)
    csrfMock.mockResolvedValue({ "X-JNBK-CSRF": "csrf-token" })
    const refreshedProjection = postAgreementProjection("en", "CREATE_FIRST_SERVICE")
    let accepted = false

    fetchMock.mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input)
      if (isAgreementGet(url, init)) {
        return Response.json({
          data: currentAgreement({
            acceptedCurrent: accepted,
            readiness: accepted ? "CURRENT_ACCEPTED" : "CURRENT_NOT_ACCEPTED",
            acceptedAt: accepted ? "2026-08-01T10:00:00.000Z" : null,
          }),
        })
      }
      if (url.endsWith("/api/v1/providers/agreement/accept") && init?.method === "POST") {
        accepted = true
        return Response.json(
          {
            data: {
              version: "v1",
              contentHash: CONTENT_HASH,
              acceptedAt: "2026-08-01T10:00:00.000Z",
              alreadyAccepted: false,
            },
          },
          { status: 201 }
        )
      }
      if (isOnboardingGet(url, init)) {
        return Response.json({ data: refreshedProjection })
      }
      return Response.json({})
    })

    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={agreementsProjection("en")}
      />
    )

    await waitFor(() => expect(screen.getByRole("checkbox")).toBeVisible())
    await userEvent.click(screen.getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: dictionary.providerOnboardingAgreementAcceptAndContinue,
      })
    )

    await waitFor(() =>
      expect(
        document.querySelector(
          '[data-provider-onboarding-review-cta="create-first-service"]'
        )
      ).not.toBeNull()
    )
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it("shows only the authoritative create-first-service review CTA", async () => {
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={postAgreementProjection("en", "CREATE_FIRST_SERVICE")}
      />
    )

    expect(
      document.querySelector(
        '[data-provider-onboarding-review-cta="create-first-service"]'
      )
    ).not.toBeNull()
    expect(
      document
        .querySelector('[data-provider-onboarding-review-cta="create-first-service"]')
        ?.getAttribute("href")
    ).toBe("/en/dashboard/services/provider/gigs")
  })

  it("does not show a manual activation CTA after onboarding prerequisites are satisfied", async () => {
    const dictionary = await getDictionary("en")
    render(
      <ProviderOnboardingWizard
        locale="en"
        dictionary={createProviderOnboardingCopy(dictionary)}
        bootstrap={buildProviderOnboardingPresentationBootstrap("en")}
        initialProjection={postAgreementProjection("en", "NONE")}
      />
    )

    expect(
      document.querySelector(
        '[data-provider-onboarding-review-cta="request-activation"]'
      )
    ).toBeNull()
    expect(
      document.querySelector('[data-provider-onboarding-review-cta="verify-phone"]')
    ).toBeNull()
    expect(screen.queryByRole("button", { name: /activate/i })).toBeNull()
    expect(screen.queryByRole("button", { name: /publish/i })).toBeNull()
  })
})
