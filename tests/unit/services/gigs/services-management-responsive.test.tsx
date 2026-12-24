import { render, screen, waitFor, within } from "@testing-library/react"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  listServiceDrafts: vi.fn(),
  createServiceDraft: vi.fn(),
}))

vi.mock("@/components/jnbk/services/services-api-client", async () => {
  const actual = await vi.importActual<
    typeof import("@/components/jnbk/services/services-api-client")
  >("@/components/jnbk/services/services-api-client")
  return {
    ...actual,
    listServiceDrafts: mocks.listServiceDrafts,
    createServiceDraft: mocks.createServiceDraft,
  }
})

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))

import { ServicesManagementContent } from "@/components/jnbk/services/services-management-content"
import {
  selectServicesManagementCopy,
  type ServicesManagementCopy,
} from "@/components/jnbk/services/services-management-copy"
import {
  selectServiceStateCopy,
  type ServiceStateCopy,
} from "@/components/jnbk/services/service-state-copy"
import type { ServiceGigOwnerDraftSummaryDto } from "@/components/jnbk/services/services-api-client"
import { getDictionary } from "@/lib/i18n/get-dictionary"

let copy: ServicesManagementCopy
let arabicCopy: ServicesManagementCopy
let stateCopy: ServiceStateCopy

beforeAll(async () => {
  const english = await getDictionary("en")
  copy = selectServicesManagementCopy(english)
  stateCopy = selectServiceStateCopy(english)
  arabicCopy = selectServicesManagementCopy(await getDictionary("ar"))
})

let viewportWidth = 1440

function installViewport(width: number) {
  viewportWidth = width
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    get: () => viewportWidth,
  })
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("767") ? viewportWidth < 768 : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

/** One real owner summary row, exactly as the committed list DTO shapes it. */
const ROW: ServiceGigOwnerDraftSummaryDto = Object.freeze({
  serviceId: "b2cce3a6-d055-4d53-99ed-e4393212b0ac",
  title: "Development test service for logo design review",
  categoryKey: "graphics-design.logo-design",
  states: Object.freeze({
    draftState: "DRAFT",
    readinessState: "INCOMPLETE",
    moderationState: "NOT_SUBMITTED",
    visibilityState: "UNPUBLISHED",
    adminSuppressionState: "NONE",
  }),
  version: 5,
  createdAt: "2026-08-21T09:00:00.000Z",
  updatedAt: "2026-08-21T12:12:00.000Z",
})

const CATEGORY_LABELS = Object.freeze({
  "graphics-design.logo-design": "Logo Design",
})

beforeEach(() => {
  vi.clearAllMocks()
  installViewport(1440)
  mocks.listServiceDrafts.mockResolvedValue({ ok: true, items: [ROW] })
})

function renderList(
  overrides: Partial<Parameters<typeof ServicesManagementContent>[0]> = {}
) {
  return render(
    <ServicesManagementContent
      locale="en"
      copy={copy}
      stateCopy={stateCopy}
      activeState="DRAFT"
      categoryLabels={CATEGORY_LABELS}
      {...overrides}
    />
  )
}

describe("My Services with a real owner row", () => {
  it("renders the saved service instead of a permanent skeleton", async () => {
    renderList()

    expect(await screen.findByText(ROW.title)).toBeInTheDocument()
    expect(
      screen.queryByText(copy.servicesProviderGigsEmpty)
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(copy.servicesProviderGigsErrorTitle)
    ).not.toBeInTheDocument()
    expect(document.querySelector("[data-slot='skeleton']")).toBeNull()
  })

  it("shows only safe DTO fields and never a raw governed key", async () => {
    renderList()
    await screen.findByText(ROW.title)

    expect(screen.getByText("Logo Design")).toBeInTheDocument()
    expect(screen.queryByText(String(ROW.categoryKey))).not.toBeInTheDocument()
    expect(screen.queryByText("INCOMPLETE")).not.toBeInTheDocument()
    expect(screen.queryByText("DRAFT")).not.toBeInTheDocument()
    expect(screen.getByText(stateCopy.servicesStateIncomplete)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(ROW.serviceId)
  })

  it("keeps the create action reachable alongside a populated list", async () => {
    renderList()
    await screen.findByText(ROW.title)

    expect(
      screen.getAllByRole("button", {
        name: copy.servicesProviderGigsCreateService,
      }).length
    ).toBeGreaterThan(0)
  })

  it("links the row to its editor", async () => {
    renderList()
    await screen.findByText(ROW.title)

    // The shared table renders row actions through Button with a Link render
    // target, which keeps the button role while still navigating.
    expect(
      screen.getByRole("button", {
        name: copy.servicesProviderGigsEditService,
      })
    ).toHaveAttribute(
      "href",
      `/en/dashboard/services/provider/gigs/${ROW.serviceId}`
    )
  })

  it("requests the bucket named by the active lifecycle tab", async () => {
    renderList({ activeState: "ARCHIVED" })

    await waitFor(() => {
      expect(mocks.listServiceDrafts).toHaveBeenCalledWith("ARCHIVED")
    })
  })
})

describe("My Services lifecycle tabs", () => {
  it("emits all four committed buckets as navigable links", async () => {
    renderList()
    await screen.findByText(ROW.title)

    const tabs = screen.getByRole("tablist", {
      name: copy.servicesProviderGigsTabsLabel,
    })
    for (const [label, value] of [
      [stateCopy.servicesStateDraft, "DRAFT"],
      [stateCopy.servicesStateSubmitted, "SUBMITTED"],
      [stateCopy.servicesStateRejected, "REJECTED"],
      [stateCopy.servicesStateArchived, "ARCHIVED"],
    ] as const) {
      expect(
        within(tabs).getByRole("tab", { name: label })
      ).toHaveAttribute(
        "href",
        `/en/dashboard/services/provider/gigs?state=${value}`
      )
    }
  })

  it("keeps the tab strip scrollable rather than clipping it on a phone", async () => {
    installViewport(320)
    renderList()
    await screen.findByText(ROW.title)

    const tabs = screen.getByRole("tablist", {
      name: copy.servicesProviderGigsTabsLabel,
    })
    const scroller = tabs.closest("[data-slot='workspace-table-tabs']")
    expect(scroller).not.toBeNull()
    expect(scroller?.className).toMatch(/overflow-x-auto/)
  })
})

describe("My Services responsive presentation", () => {
  it("uses a table on desktop", async () => {
    installViewport(1440)
    renderList()
    await screen.findByText(ROW.title)

    expect(screen.getByRole("table")).toBeInTheDocument()
  })

  it.each([430, 390, 320])(
    "replaces the table with card rows at %ipx",
    async (width) => {
      installViewport(width)
      renderList()
      await screen.findByText(ROW.title)

      expect(screen.queryByRole("table")).not.toBeInTheDocument()
      expect(screen.getByText(ROW.title)).toBeInTheDocument()
      expect(screen.getByText("Logo Design")).toBeInTheDocument()
    }
  )

  it("keeps the row action reachable on a phone", async () => {
    installViewport(390)
    renderList()
    await screen.findByText(ROW.title)

    expect(
      screen.getByRole("button", {
        name: copy.servicesProviderGigsEditService,
      })
    ).toBeVisible()
  })
})

describe("My Services in Arabic", () => {
  it("renders Arabic copy without leaking dictionary keys", async () => {
    render(
      <ServicesManagementContent
        locale="ar"
        copy={arabicCopy}
        stateCopy={stateCopy}
        activeState="DRAFT"
        categoryLabels={CATEGORY_LABELS}
      />
    )
    await screen.findByText(ROW.title)

    expect(
      screen.getByText(arabicCopy.servicesProviderGigsTitle)
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/servicesProviderGigs[A-Z]/)
  })
})

describe("My Services failure states", () => {
  it("names the provider requirement when the owner list is denied", async () => {
    mocks.listServiceDrafts.mockResolvedValue({
      ok: false,
      code: "AUTHORIZATION_DENIED",
    })
    renderList()

    expect(
      await screen.findByText(copy.servicesProviderGigsAuthError)
    ).toBeInTheDocument()
    expect(
      screen.queryByText(copy.servicesProviderGigsErrorTitle)
    ).not.toBeInTheDocument()
  })

  it("reports a dependency failure as a retryable error, not a permission problem", async () => {
    mocks.listServiceDrafts.mockResolvedValue({ ok: false, code: "unknown" })
    renderList()

    expect(
      await screen.findByText(copy.servicesProviderGigsErrorTitle)
    ).toBeInTheDocument()
    expect(
      screen.queryByText(copy.servicesProviderGigsAuthError)
    ).not.toBeInTheDocument()
  })
})
