import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  POLL_MS,
  SUMMARY_API,
  WallboardDisplay,
  formatRiyadhTimeOnly,
  resolveDashboardStatus,
} from "@/components/wallboard/wallboard-display"
import type { WallboardSummary } from "@/lib/wallboard/types"
import {
  WALLBOARD_API_VERSION,
  WALLBOARD_PII_KEYS,
  WALLBOARD_STALE_AFTER_SECONDS,
} from "@/lib/wallboard/types"

const baseSummary: WallboardSummary = {
  version: WALLBOARD_API_VERSION,
  generatedAt: "2026-09-13T12:00:00.000Z",
  staleAfterSeconds: WALLBOARD_STALE_AFTER_SECONDS,
  cacheAgeSeconds: 4,
  stale: false,
  users: {
    total: 120,
    new24h: 3,
    new7d: 11,
    providers: 8,
    connectedNow: 5,
  },
  marketplace: {
    shopPublished: 42,
    servicesPublished: 17,
    newPublications24h: 2,
  },
  orders: {
    scope: "managed_commerce_only_v1",
    note: "Managed commerce aggregates only.",
    shopOrdersImplemented: false,
    managedServiceOffers: {
      total: 4,
      byState: {
        draft: 1,
        sent: 1,
        withdrawn: 0,
        declined: 0,
        expired: 0,
        superseded: 0,
        accepted: 2,
      },
    },
    managedServiceCheckouts: {
      total: 2,
      byState: { draft: 1, cancelled: 1 },
    },
  },
  system: {
    live: true,
    ready: true,
    releaseSha: "fc620c9ae663ee5383d13733ab963c4396848a58",
    socketConnections: 5,
  },
}

function mockFetchSequence(
  responses: Array<{ ok: boolean; body?: WallboardSummary; delayMs?: number }>
) {
  let index = 0
  let inFlight = 0
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(SUMMARY_API)
      inFlight += 1
      expect(inFlight).toBeLessThanOrEqual(1)
      const next = responses[Math.min(index, responses.length - 1)]
      index += 1
      if (next.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, next.delayMs))
      }
      const result = {
        ok: next.ok,
        json: async () => next.body,
      } as Response
      inFlight -= 1
      return result
    })
  )
}

function getNavButton(label: string) {
  return screen.getByRole("button", { name: label })
}

describe("WallboardDisplay", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("defaults to Overview and shows compact summary sections", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(screen.getByText("Total users")).toBeInTheDocument()
    })

    expect(document.querySelector('[data-wallboard-view="overview"]')).toBeTruthy()
    expect(getNavButton("Overview")).toHaveAttribute("aria-current", "page")
    expect(screen.getByText("Shop listings")).toBeInTheDocument()
    expect(screen.getByText("Service offers")).toBeInTheDocument()
    expect(screen.getByText("Connected now")).toBeInTheDocument()
    expect(screen.queryByText(/active users/i)).not.toBeInTheDocument()
    expect(screen.queryByText("Published shop listings")).not.toBeInTheDocument()
  })

  it("switches views via sidebar navigation and updates active nav state", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])
    const user = userEvent.setup()

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(screen.getByText("Total users")).toBeInTheDocument()
    })

    await user.click(getNavButton("Marketplace"))
    expect(document.querySelector('[data-wallboard-view="marketplace"]')).toBeTruthy()
    expect(getNavButton("Marketplace")).toHaveAttribute("aria-current", "page")
    expect(getNavButton("Overview")).not.toHaveAttribute("aria-current")
    expect(screen.getByText("Published shop listings")).toBeInTheDocument()

    await user.click(getNavButton("Orders"))
    expect(document.querySelector('[data-wallboard-view="orders"]')).toBeTruthy()
    expect(getNavButton("Orders")).toHaveAttribute("aria-current", "page")
    expect(screen.getByText("Managed commerce")).toBeInTheDocument()

    await user.click(getNavButton("System"))
    expect(document.querySelector('[data-wallboard-view="system"]')).toBeTruthy()
    expect(getNavButton("System")).toHaveAttribute("aria-current", "page")
    expect(screen.getByText("Data generated")).toBeInTheDocument()
    expect(screen.getByText("Last client sync")).toBeInTheDocument()
  })

  it("supports keyboard activation on sidebar controls", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])
    const user = userEvent.setup()

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(screen.getByText("Total users")).toBeInTheDocument()
    })

    const marketplace = getNavButton("Marketplace")
    marketplace.focus()
    await user.keyboard("{Enter}")
    expect(document.querySelector('[data-wallboard-view="marketplace"]')).toBeTruthy()
  })

  it("shows skeleton cards only during initial loading", () => {
    mockFetchSequence([{ ok: true, body: baseSummary, delayMs: 5_000 }])

    render(<WallboardDisplay />)

    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(
      0
    )
  })

  it("does not re-enter loading skeletons on normal poll refresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    const refreshedSummary: WallboardSummary = {
      ...baseSummary,
      users: { ...baseSummary.users, total: 121 },
    }

    mockFetchSequence([
      { ok: true, body: baseSummary },
      { ok: true, body: refreshedSummary },
    ])

    render(<WallboardDisplay />)

    expect(await screen.findByText("120")).toBeInTheDocument()
    const skeletonCountAfterLoad = document.querySelectorAll('[data-slot="skeleton"]').length
    expect(skeletonCountAfterLoad).toBe(0)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })

    expect(await screen.findByText("121")).toBeInTheDocument()
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBe(0)
  })

  it("separates data generated from client sync timestamps", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date("2026-09-13T12:00:05.000Z"))

    mockFetchSequence([{ ok: true, body: baseSummary }])

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(screen.getByText("120")).toBeInTheDocument()
    })

    const dataTime = document.querySelector('[data-wallboard-data-time=""]')?.textContent
    const syncTime = document.querySelector('[data-wallboard-sync-time=""]')?.textContent

    expect(dataTime).toMatch(/^Data /)
    expect(syncTime).toMatch(/^Synced /)
    expect(dataTime).not.toEqual(syncTime)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000)
    })

    const dataTimeLater = document.querySelector('[data-wallboard-data-time=""]')?.textContent
    const syncTimeLater = document.querySelector('[data-wallboard-sync-time=""]')?.textContent

    expect(dataTimeLater).toEqual(dataTime)
    expect(syncTimeLater).toEqual(syncTime)
  })

  it("renders stale state while preserving metrics", async () => {
    const generatedAt = new Date(Date.now() - 60_000).toISOString()
    mockFetchSequence([
      {
        ok: true,
        body: {
          ...baseSummary,
          stale: true,
          generatedAt,
        },
      },
    ])

    render(<WallboardDisplay />)

    expect(await screen.findByText(/Stale · Synced/i)).toBeInTheDocument()
    expect(screen.getByText("120")).toBeInTheDocument()
  })

  it("keeps the last snapshot visible when offline", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    mockFetchSequence([
      { ok: true, body: baseSummary },
      { ok: false },
    ])

    render(<WallboardDisplay />)

    expect(await screen.findByText("120")).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })

    expect(await screen.findByText(/Offline · Synced/i)).toBeInTheDocument()
    expect(screen.getByText("120")).toBeInTheDocument()
    expect(screen.getByText("42")).toBeInTheDocument()
    expect(screen.getByText("Connected now")).toBeInTheDocument()
  })

  it("does not overlap poll requests", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    mockFetchSequence([
      { ok: true, body: baseSummary, delayMs: 500 },
      { ok: true, body: { ...baseSummary, users: { ...baseSummary.users, total: 130 } } },
    ])

    render(<WallboardDisplay />)

    expect(await screen.findByText("120")).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS)
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })

    expect(await screen.findByText("130")).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("does not render PII field labels", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(screen.getByText("Total users")).toBeInTheDocument()
    })

    const rendered = document.body.textContent ?? ""
    for (const key of WALLBOARD_PII_KEYS) {
      expect(rendered.toLowerCase()).not.toContain(key.toLowerCase())
    }
  })

  it("consumes only the existing wallboard summary API", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        SUMMARY_API,
        expect.objectContaining({ cache: "no-store" })
      )
    })
  })

  it("has no mutation controls beyond navigation", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])

    render(<WallboardDisplay />)

    await waitFor(() => {
      expect(screen.getByText("Total users")).toBeInTheDocument()
    })

    const buttons = screen.getAllByRole("button")
    expect(buttons).toHaveLength(4)
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      "Overview",
      "Marketplace",
      "Orders",
      "System",
    ])
  })

  it("fits the primary dashboard within a 1366x768 viewport", async () => {
    mockFetchSequence([{ ok: true, body: baseSummary }])

    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1366,
    })
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 768,
    })

    render(
      <div style={{ width: 1366, height: 768, overflow: "hidden" }}>
        <WallboardDisplay />
      </div>
    )

    await waitFor(() => {
      expect(screen.getByText("Total users")).toBeInTheDocument()
    })

    const root = document.querySelector('[data-wallboard-root=""]')
    expect(root).toBeTruthy()
    expect(root?.scrollHeight ?? 0).toBeLessThanOrEqual(768)
  })
})

describe("resolveDashboardStatus", () => {
  it("returns stale when snapshot age exceeds threshold", () => {
    const now = new Date("2026-09-13T12:01:00.000Z")
    const summary: WallboardSummary = {
      ...baseSummary,
      generatedAt: "2026-09-13T12:00:00.000Z",
      stale: false,
    }

    expect(resolveDashboardStatus(summary, "idle", false, now)).toBe("stale")
  })

  it("returns offline when fetch failed with existing snapshot", () => {
    expect(resolveDashboardStatus(baseSummary, "idle", true, new Date())).toBe("offline")
  })
})

describe("formatRiyadhTimeOnly", () => {
  it("formats stable absolute Riyadh time", () => {
    const formatted = formatRiyadhTimeOnly(new Date("2026-09-13T12:00:00.000Z"))
    expect(formatted).toMatch(/\d{2}:\d{2}:\d{2}/)
  })
})
