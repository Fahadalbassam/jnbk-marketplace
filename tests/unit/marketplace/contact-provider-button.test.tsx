// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ContactProviderButton } from "@/components/jnbk/marketplace/contact-provider-button"

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  startServiceInquiry: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}))

vi.mock("@/features/inbox/inbox-api-client", () => ({
  generateClientEventId: () => "inquiry-client-event-0001",
  generateInboxIdempotencyKey: () => "inquiry-idempotency-key-0001",
  startServiceInquiry: mocks.startServiceInquiry,
}))

describe("ContactProviderButton", () => {
  beforeEach(() => {
    mocks.push.mockReset()
    mocks.startServiceInquiry.mockReset()
  })

  it("is absent for service owners", () => {
    const { container } = render(
      <ContactProviderButton
        locale="en"
        serviceId="11111111-1111-4111-8111-111111111111"
        contactAccess="owner"
        signInHref="/auth/login"
        copy={{
          contactProvider: "Contact provider",
          contactProviderStarting: "Opening conversation",
          contactProviderError: "Could not start",
        }}
      />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it("is absent when the owner presentation check is unavailable", () => {
    const { container } = render(
      <ContactProviderButton
        locale="en"
        serviceId="11111111-1111-4111-8111-111111111111"
        contactAccess="unavailable"
        signInHref="/auth/login"
        copy={{
          contactProvider: "Contact provider",
          contactProviderStarting: "Opening conversation",
          contactProviderError: "Could not start",
        }}
      />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it("links anonymous viewers to sign in", () => {
    render(
      <ContactProviderButton
        locale="en"
        serviceId="11111111-1111-4111-8111-111111111111"
        contactAccess="anonymous"
        signInHref="/auth/login?returnTo=%2Fen%2Fservices%2Fabc"
        copy={{
          contactProvider: "Contact provider",
          contactProviderStarting: "Opening conversation",
          contactProviderError: "Could not start",
        }}
      />
    )
    const link = screen.getByRole("button", { name: /contact provider/i })
    expect(link).toHaveAttribute(
      "href",
      "/auth/login?returnTo=%2Fen%2Fservices%2Fabc"
    )
  })

  it("retries an ambiguous inquiry with the exact same command identity", async () => {
    mocks.startServiceInquiry
      .mockResolvedValueOnce({
        ok: false,
        code: "WRITE_OUTCOME_UNCERTAIN",
      })
      .mockResolvedValueOnce({
        ok: true,
        detail: {
          conversationId: "30000000-0000-4000-8000-000000000111",
        },
      })
    render(
      <ContactProviderButton
        locale="en"
        serviceId="11111111-1111-4111-8111-111111111111"
        contactAccess="eligible"
        signInHref="/auth/login"
        copy={{
          contactProvider: "Contact provider",
          contactProviderStarting: "Opening conversation",
          contactProviderError: "Could not start",
        }}
      />
    )

    const button = screen.getByRole("button", { name: "Contact provider" })
    fireEvent.click(button)
    await waitFor(() =>
      expect(mocks.startServiceInquiry).toHaveBeenCalledTimes(1)
    )
    fireEvent.click(button)
    await waitFor(() =>
      expect(mocks.startServiceInquiry).toHaveBeenCalledTimes(2)
    )

    expect(mocks.startServiceInquiry.mock.calls[0]?.[0]).toEqual(
      mocks.startServiceInquiry.mock.calls[1]?.[0]
    )
    expect(mocks.startServiceInquiry).toHaveBeenLastCalledWith({
      serviceId: "11111111-1111-4111-8111-111111111111",
      clientEventId: "inquiry-client-event-0001",
      idempotencyKey: "inquiry-idempotency-key-0001",
    })
    expect(mocks.push).toHaveBeenCalledWith(
      "/en/dashboard/messages?conversation=30000000-0000-4000-8000-000000000111"
    )
  })
})
