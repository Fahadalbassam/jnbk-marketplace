import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FirstLoginRegistration } from "@/components/jnbk/onboarding/first-login-registration"
import {
  createOnboardingRegistrationCopy,
  ONBOARDING_REGISTRATION_COPY_KEYS,
} from "@/lib/account/onboarding/presentation"
import { getDictionary } from "@/lib/i18n/get-dictionary"

const mocks = vi.hoisted(() => ({ routerReplace: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.routerReplace }),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  mocks.routerReplace.mockReset()
})

describe("first-login registration presentation", () => {
  it.each(["en", "ar"] as const)(
    "renders a localized, sentinel-free first step for %s",
    async (locale) => {
      const dictionary = await getDictionary(locale)
      render(
        <FirstLoginRegistration
          locale={locale}
          dictionary={dictionary}
          initial={{
            displayName: " Member ",
            displayNameHint: "Safe Name",
            bio: "",
            locale,
            intents: [],
            expectedUserVersion: 1,
            expectedProfileVersion: 1,
          }}
        />
      )

      const displayName = screen.getByLabelText(
        dictionary.onboardingDisplayNameLabel
      )
      expect(displayName).toHaveValue("Safe Name")
      expect(displayName).toBeRequired()
      expect(displayName).toHaveAttribute("aria-required", "true")
      expect(displayName).toHaveAttribute("dir", "auto")
      expect(
        screen.getByLabelText(dictionary.onboardingBioLabel)
      ).toHaveAttribute("dir", "auto")
      const registration = document.querySelector(
        "[data-onboarding-registration]"
      )
      expect(registration).not.toBeNull()
      expect(registration?.querySelector('[data-slot="card"]')).toBeNull()
      expect(
        registration?.querySelector('[data-slot="progress-value"]')
      ).not.toBeNull()
      const progress = screen.getByRole("progressbar", {
        name: dictionary.onboardingProgressLabel,
      })
      expect(progress).toHaveAttribute(
        "aria-valuetext",
        locale === "en" ? "1 of 3" : "1 من 3"
      )
      expect(progress).toHaveTextContent(locale === "en" ? "1 of 3" : "1 من 3")
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: dictionary.onboardingProfileStepTitle,
        })
      ).toBeVisible()
      expect(document.body).not.toHaveTextContent("Member")
      expect(document.body).not.toHaveTextContent("First-time account setup")
      expect(document.body).not.toHaveTextContent("إعداد الحساب لأول مرة")
      expect(document.body).not.toHaveTextContent("public-safe")
      expect(document.body).not.toHaveTextContent("صلاحيات")
      expect(document.body).not.toHaveTextContent("%")
      expect(document.body).not.toHaveTextContent("Step 1 of 3")
      expect(document.body).not.toHaveTextContent("الخطوة 1 من 3")
      expect(document.body.textContent).not.toMatch(/onboarding[A-Z]/)

      if (locale === "en") {
        expect(dictionary.onboardingProfileStepTitle).toBe("Your profile")
        expect(dictionary.onboardingProfileStepDescription).toBe(
          "Choose the name people will see on JNBK."
        )
        expect(dictionary.onboardingBioLabel).toBe("Bio (optional)")
        expect(dictionary.onboardingBioDescription).toBe(
          "You can update this later."
        )
        expect(dictionary.onboardingLocaleLabel).toBe("Language")
      } else {
        expect(dictionary.onboardingProfileStepTitle).toBe("ملفك الشخصي")
        expect(dictionary.onboardingProfileStepDescription).toBe(
          "اختر الاسم الذي سيظهر للآخرين على JNBK."
        )
        expect(dictionary.onboardingBioLabel).toBe("نبذة (اختيارية)")
        expect(dictionary.onboardingBioDescription).toBe(
          "يمكنك تحديثها لاحقًا."
        )
        expect(dictionary.onboardingLocaleLabel).toBe("اللغة")
      }
    }
  )

  it("minimizes the client registration translation payload", async () => {
    const dictionary = await getDictionary("en")
    const copy = createOnboardingRegistrationCopy(dictionary)

    expect(Object.keys(copy)).toEqual([...ONBOARDING_REGISTRATION_COPY_KEYS])
    expect(Object.keys(copy)).toHaveLength(31)
    expect(copy).not.toHaveProperty("authenticationUnavailableTitle")
    expect(copy).not.toHaveProperty("onboardingEyebrow")
    expect(copy).not.toHaveProperty("onboardingPreferencesAuthorityNotice")
  })

  it("never uses an email-shaped hint as the display-name prefill", async () => {
    const dictionary = await getDictionary("en")
    render(
      <FirstLoginRegistration
        locale="en"
        dictionary={dictionary}
        initial={{
          displayName: "Member",
          displayNameHint: "owner@example.com",
          bio: "",
          locale: "en",
          intents: [],
          expectedUserVersion: 1,
          expectedProfileVersion: 1,
        }}
      />
    )

    expect(
      screen.getByLabelText(dictionary.onboardingDisplayNameLabel)
    ).toHaveValue("")
    expect(document.body).not.toHaveTextContent("owner@example.com")
  })

  it("supports multi-select review without making a browser mutation before Finish", async () => {
    const dictionary = await getDictionary("en")
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    render(
      <FirstLoginRegistration
        locale="en"
        dictionary={dictionary}
        initial={{
          displayName: "Fahad",
          bio: "A short profile",
          locale: "en",
          intents: [],
          expectedUserVersion: 3,
          expectedProfileVersion: 2,
        }}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )
    expect(
      screen.getByText(dictionary.onboardingPreferencesStepDescription)
    ).toBeVisible()
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.onboardingPreferencesStepTitle,
      })
    ).toHaveFocus()

    expect(dictionary.onboardingPreferencesStepTitle).toBe(
      "What brings you to JNBK?"
    )
    expect(dictionary.onboardingIntentHireServices).toBe("Hire for services")
    expect(dictionary.onboardingIntentProvideServices).toBe("Offer services")
    expect(document.body).not.toHaveTextContent("capabilities")
    expect(document.body).not.toHaveTextContent("provider capability")

    const buyProducts = screen.getByRole("checkbox", {
      name: dictionary.onboardingIntentBuyProducts,
    })
    fireEvent.click(buyProducts)
    expect(buyProducts).toBeChecked()
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: dictionary.onboardingIntentProvideServices,
      })
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: dictionary.onboardingReviewStepTitle,
      })
    ).toHaveFocus()
    expect(dictionary.onboardingReviewStepTitle).toBe("You're ready")
    expect(screen.getByText("Fahad")).toBeVisible()
    expect(
      screen.getByText(
        `${dictionary.onboardingIntentBuyProducts}, ${dictionary.onboardingIntentProvideServices}`
      )
    ).toBeVisible()
    expect(screen.getByText("A short profile")).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses natural Arabic choice and review punctuation", async () => {
    const dictionary = await getDictionary("ar")
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    render(
      <FirstLoginRegistration
        locale="ar"
        dictionary={dictionary}
        initial={{
          displayName: "فهد",
          bio: "",
          locale: "ar",
          intents: [],
          expectedUserVersion: 3,
          expectedProfileVersion: 2,
        }}
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )
    expect(dictionary.onboardingPreferencesStepTitle).toBe(
      "ما الذي أتى بك إلى JNBK؟"
    )
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: dictionary.onboardingIntentBuyProducts,
      })
    )
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: dictionary.onboardingIntentProvideServices,
      })
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )

    expect(
      screen.getByText(
        `${dictionary.onboardingIntentBuyProducts}، ${dictionary.onboardingIntentProvideServices}`
      )
    ).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("continues only to the server-validated destination after completion", async () => {
    const dictionary = await getDictionary("en")
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            csrfToken: "csrf-token",
            headerName: "X-JNBK-CSRF",
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: { onboardingState: "completed" } }),
      })
    vi.stubGlobal("fetch", fetchMock)
    render(
      <FirstLoginRegistration
        locale="en"
        dictionary={dictionary}
        initial={{
          displayName: "Fahad",
          bio: "",
          locale: "en",
          intents: [],
          expectedUserVersion: 3,
          expectedProfileVersion: 2,
        }}
        completionDestination="/ar/dashboard?from=onboarding#profile"
      />
    )

    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: dictionary.onboardingIntentBuyProducts,
      })
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingFinish })
    )

    await waitFor(() => {
      expect(mocks.routerReplace).toHaveBeenCalledWith(
        "/ar/dashboard?from=onboarding#profile"
      )
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("blocks an email-shaped display name from advancing", async () => {
    const dictionary = await getDictionary("en")
    render(
      <FirstLoginRegistration
        locale="en"
        dictionary={dictionary}
        initial={{
          displayName: "",
          bio: "",
          locale: "en",
          intents: [],
          expectedUserVersion: 1,
          expectedProfileVersion: 1,
        }}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.onboardingDisplayNameLabel),
      {
        target: { value: "owner@example.com" },
      }
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )

    expect(
      screen.getByText(dictionary.onboardingDisplayNameInvalid)
    ).toBeVisible()
    expect(
      screen.queryByText(dictionary.onboardingPreferencesStepTitle)
    ).toBeNull()
  })

  it("blocks a compatibility email-shaped display name from advancing", async () => {
    const dictionary = await getDictionary("en")
    render(
      <FirstLoginRegistration
        locale="en"
        dictionary={dictionary}
        initial={{
          displayName: "",
          bio: "",
          locale: "en",
          intents: [],
          expectedUserVersion: 1,
          expectedProfileVersion: 1,
        }}
      />
    )

    fireEvent.change(
      screen.getByLabelText(dictionary.onboardingDisplayNameLabel),
      {
        target: { value: "owner＠example.com" },
      }
    )
    fireEvent.click(
      screen.getByRole("button", { name: dictionary.onboardingContinue })
    )

    expect(
      screen.getByText(dictionary.onboardingDisplayNameInvalid)
    ).toBeVisible()
    expect(
      screen.queryByText(dictionary.onboardingPreferencesStepTitle)
    ).toBeNull()
  })

  it.each(["Unsafe\u202eName", "Unsafe\u2066Name"])(
    "blocks a visually deceptive display name from advancing: %s",
    async (displayName) => {
      const dictionary = await getDictionary("en")
      render(
        <FirstLoginRegistration
          locale="en"
          dictionary={dictionary}
          initial={{
            displayName: "",
            bio: "",
            locale: "en",
            intents: [],
            expectedUserVersion: 1,
            expectedProfileVersion: 1,
          }}
        />
      )

      fireEvent.change(
        screen.getByLabelText(dictionary.onboardingDisplayNameLabel),
        { target: { value: displayName } }
      )
      fireEvent.click(
        screen.getByRole("button", { name: dictionary.onboardingContinue })
      )

      expect(
        screen.getByText(dictionary.onboardingDisplayNameInvalid)
      ).toBeVisible()
      expect(
        screen.queryByText(dictionary.onboardingPreferencesStepTitle)
      ).toBeNull()
    }
  )
})
