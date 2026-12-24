import type { ReactNode } from "react"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getWorkspaceAccess: vi.fn(),
  loadAccountProfileData: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("not found")
  }),
  redirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`)
  }),
}))

vi.mock("@/lib/auth/workspace-access", () => ({
  getWorkspaceAccess: mocks.getWorkspaceAccess,
}))

vi.mock("@/lib/account/page-data", () => ({
  loadAccountProfileData: mocks.loadAccountProfileData,
}))

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}))

import PublicProfilePreviewPage from "@/app/[locale]/(public)/profile/preview/page"
import DashboardProfilePreviewRedirect from "@/app/[locale]/(workspace)/dashboard/profile/preview/page"

const safeProfile = Object.freeze({
  userId: "owner-user-id-never-rendered",
  displayName: "Fahad",
  bio: "Public-safe bio",
  avatarUrl: null,
  locale: "en",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  version: 1,
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe("Public-layout owner profile preview route", () => {
  it.each(["en", "ar"] as const)(
    "redirects guests to sign-in with the preview return path for %s",
    async (locale) => {
      mocks.getWorkspaceAccess.mockResolvedValue({ status: "guest" })

      await expect(
        PublicProfilePreviewPage({ params: Promise.resolve({ locale }) })
      ).rejects.toThrow("redirect:")

      expect(mocks.redirect).toHaveBeenCalledWith(
        `/auth/login?returnTo=%2F${locale}%2Fprofile%2Fpreview`
      )
      expect(mocks.loadAccountProfileData).not.toHaveBeenCalled()
    }
  )

  it("loads the authenticated owner without a browser-selected user", async () => {
    mocks.getWorkspaceAccess.mockResolvedValue({
      status: "authenticated",
      principal: Object.freeze({
        userId: safeProfile.userId,
        identityLinkId: "identity-link-id",
      }),
    })
    mocks.loadAccountProfileData.mockResolvedValue(safeProfile)

    const result = await PublicProfilePreviewPage({
      params: Promise.resolve({ locale: "en" }),
    })
    render(result as ReactNode)

    expect(mocks.loadAccountProfileData).toHaveBeenCalledWith(
      expect.objectContaining({ userId: safeProfile.userId })
    )
    expect(screen.getAllByText(safeProfile.displayName).length).toBeGreaterThan(0)
    expect(screen.getByText(safeProfile.bio)).toBeVisible()
    expect(document.querySelector("[data-owner-preview-banner]")).toBeInTheDocument()
    expect(document.querySelector("[data-public-profile-body]")).toBeInTheDocument()
    expect(document.querySelector("[data-dashboard-sidebar]")).toBeNull()
    expect(document.querySelector("[data-dashboard-header]")).toBeNull()
    expect(document.body).not.toHaveTextContent(safeProfile.userId)
    expect(document.body).not.toHaveTextContent("identity-link-id")
  })

  it("redirects the obsolete dashboard preview route to the single preview", async () => {
    await expect(
      DashboardProfilePreviewRedirect({
        params: Promise.resolve({ locale: "en" }),
      })
    ).rejects.toThrow("redirect:/en/profile/preview")

    expect(mocks.redirect).toHaveBeenCalledWith("/en/profile/preview")
  })
})
