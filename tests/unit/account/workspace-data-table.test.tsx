import { readFileSync } from "node:fs"

import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildWorkspacePageHref,
  getWorkspacePaginationWindow,
  WorkspaceDataTable,
  type WorkspaceDataTableColumn,
  type WorkspaceDataTableProps,
} from "@/components/jnbk/dashboard/workspace-data-table"
import { Button } from "@/components/ui/button"
import { DirectionProvider } from "@/components/ui/direction"

type TestRow = {
  id: string
  name: string
  status: string
  internalReference: string
}

const rows: readonly TestRow[] = [
  {
    id: "alpha",
    name: "Alpha request",
    status: "Pending review",
    internalReference: "INT-001",
  },
]

const columns: readonly WorkspaceDataTableColumn<TestRow>[] = [
  {
    id: "name",
    header: "Request",
    renderCell: (row) => row.name,
    priority: "primary",
    mobile: "primary",
  },
  {
    id: "status",
    header: "Status",
    renderCell: (row) => row.status,
    priority: "secondary",
    mobile: "secondary",
  },
  {
    id: "reference",
    header: "Internal reference",
    renderCell: (row) => row.internalReference,
    priority: "tertiary",
    mobile: "hidden",
  },
]

const baseProps: WorkspaceDataTableProps<TestRow> = {
  caption: "Workspace requests",
  columns,
  rows,
  getRowKey: (row) => row.id,
  labels: {
    loading: "Loading requests",
    errorTitle: "Requests unavailable",
    errorDescription: "Try again later.",
    emptyTitle: "No requests yet",
    emptyDescription: "Requests will appear here when they exist.",
    actions: "Request actions",
  },
}

let viewportWidth = 1024
const mediaListeners = new Set<() => void>()

function installMatchMedia() {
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
      addEventListener: (_event: string, listener: () => void) => {
        mediaListeners.add(listener)
      },
      removeEventListener: (_event: string, listener: () => void) => {
        mediaListeners.delete(listener)
      },
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

beforeEach(() => {
  viewportWidth = 1024
  mediaListeners.clear()
  installMatchMedia()
})

afterEach(() => {
  document.documentElement.dir = "ltr"
})

describe("workspace pagination helpers", () => {
  it("bounds the pagination window without iterating over untrusted totals", () => {
    expect(getWorkspacePaginationWindow(1, 0)).toEqual([])
    expect(getWorkspacePaginationWindow(1, Number.POSITIVE_INFINITY)).toEqual(
      []
    )
    expect(getWorkspacePaginationWindow(Number.NaN, 20)).toEqual([
      1,
      2,
      3,
      4,
      5,
      "ellipsis-end",
      20,
    ])
    expect(getWorkspacePaginationWindow(10, 20)).toEqual([
      1,
      "ellipsis-start",
      9,
      10,
      11,
      "ellipsis-end",
      20,
    ])
    expect(getWorkspacePaginationWindow(999, 20)).toEqual([
      1,
      "ellipsis-start",
      16,
      17,
      18,
      19,
      20,
    ])
  })

  it("updates only the requested URL parameter and preserves query and hash", () => {
    expect(
      buildWorkspacePageHref(
        "/en/dashboard/orders?status=open&page=2#results",
        7
      )
    ).toBe("/en/dashboard/orders?status=open&page=7#results")
    expect(buildWorkspacePageHref("/orders?view=all", 2, "current page")).toBe(
      "/orders?view=all&current+page=2"
    )
    expect(buildWorkspacePageHref("/orders?page=2", Number.NaN)).toBe(
      "/orders?page=2"
    )
  })
})

describe("WorkspaceDataTable", () => {
  it("renders an accessible table and URL-native tabs, filters, and pagination", () => {
    render(
      <WorkspaceDataTable
        {...baseProps}
        tabs={{
          activeValue: "open",
          ariaLabel: "Request views",
          items: [
            { value: "open", label: "Open", href: "/requests?view=open" },
            { value: "closed", label: "Closed", href: "/requests?view=closed" },
          ],
        }}
        filters={{
          ariaLabel: "Filter requests",
          items: [
            { id: "all", label: "All", href: "/requests?status=all" },
            {
              id: "pending",
              label: "Pending",
              href: "/requests?status=pending",
              active: true,
            },
          ],
        }}
        pagination={{
          currentPage: 3,
          totalPages: 10,
          baseHref: "/requests?status=pending#results",
          ariaLabel: "Request pages",
          previousLabel: "Previous requests page",
          nextLabel: "Next requests page",
          getPageLabel: (page) => `Go to requests page ${page}`,
        }}
      />
    )

    expect(
      screen.getByRole("table", { name: baseProps.caption })
    ).toBeInTheDocument()
    expect(screen.getByRole("tablist", { name: "Request views" })).toBeVisible()
    expect(screen.getByRole("tab", { name: "Open" })).toHaveAttribute(
      "href",
      "/requests?view=open"
    )
    expect(screen.getByRole("tab", { name: "Open" })).toHaveAttribute(
      "aria-selected",
      "true"
    )
    expect(
      screen.getByRole("navigation", { name: "Filter requests" })
    ).toBeVisible()
    expect(screen.getByRole("button", { name: "Pending" })).toHaveAttribute(
      "href",
      "/requests?status=pending"
    )
    expect(screen.getByRole("button", { name: "Pending" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(
      screen.getByRole("navigation", { name: "Request pages" })
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Previous requests page" })
    ).toHaveAttribute("href", "/requests?status=pending&page=2#results")
    expect(
      screen.getByRole("button", { name: "Go to requests page 3" })
    ).toHaveAttribute("aria-current", "page")
    expect(
      screen.getByRole("button", { name: "Next requests page" })
    ).toHaveAttribute("href", "/requests?status=pending&page=4#results")
  })

  it("uses only supplied safe copy for errors and gives loading precedence", () => {
    const { rerender } = render(
      <WorkspaceDataTable
        {...baseProps}
        error={new Error("database token=secret")}
      />
    )

    expect(screen.getByRole("alert")).toHaveTextContent("Requests unavailable")
    expect(screen.getByRole("alert")).toHaveTextContent("Try again later.")
    expect(document.body).not.toHaveTextContent("database token=secret")
    expect(screen.queryByRole("table")).not.toBeInTheDocument()

    rerender(
      <WorkspaceDataTable
        {...baseProps}
        isLoading
        error={new Error("database token=secret")}
      />
    )

    expect(
      screen.getByRole("status", { name: "Loading requests" })
    ).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("renders a truthful empty state without a table or pagination", () => {
    render(
      <WorkspaceDataTable
        {...baseProps}
        rows={[]}
        pagination={{
          currentPage: 1,
          totalPages: 8,
          baseHref: "/requests",
          ariaLabel: "Request pages",
          previousLabel: "Previous requests page",
          nextLabel: "Next requests page",
          getPageLabel: (page) => `Go to requests page ${page}`,
        }}
      />
    )

    expect(screen.getByText("No requests yet")).toBeVisible()
    expect(
      screen.getByText("Requests will appear here when they exist.")
    ).toBeVisible()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("navigation", { name: "Request pages" })
    ).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/0 requests/i)
  })

  it("honors mobile column roles and exposes row actions", () => {
    viewportWidth = 480

    render(
      <WorkspaceDataTable
        {...baseProps}
        renderRowActions={() => <Button variant="outline">Archive</Button>}
      />
    )

    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.getByRole("list", { name: baseProps.caption })).toBeVisible()
    expect(screen.getByText("Alpha request")).toBeVisible()
    expect(screen.getByText("Pending review")).toBeVisible()
    expect(screen.queryByText("INT-001")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Archive" })).toBeVisible()
  })

  it("supports controlled row selection and explicit column visibility", async () => {
    const user = userEvent.setup()
    const onSelectionChange = vi.fn()

    render(
      <WorkspaceDataTable
        {...baseProps}
        columns={columns.map((column) =>
          column.id === "reference" ? { ...column, visible: false } : column
        )}
        selection={{
          columnLabel: "Select requests",
          getRowLabel: (row) => `Select ${row.name}`,
          isSelected: () => false,
          onSelectionChange,
        }}
      />
    )

    expect(
      screen.queryByRole("columnheader", { name: "Internal reference" })
    ).not.toBeInTheDocument()
    expect(screen.getByText("Select requests")).toHaveClass("sr-only")

    await user.click(
      screen.getByRole("checkbox", { name: "Select Alpha request" })
    )
    expect(onSelectionChange).toHaveBeenCalledWith(rows[0], true)
  })

  it("opens row detail in a desktop Sheet and a mobile Drawer", async () => {
    const user = userEvent.setup()
    const detail = {
      getTriggerLabel: (row: TestRow) => `View ${row.name}`,
      getTitle: (row: TestRow) => row.name,
      getDescription: (row: TestRow) => `Current status: ${row.status}`,
      renderContent: (row: TestRow) => <p>Detail {row.internalReference}</p>,
      closeLabel: "Close details",
    }
    const { unmount } = render(
      <WorkspaceDataTable {...baseProps} detail={detail} />
    )

    await user.click(screen.getByRole("button", { name: "View Alpha request" }))
    expect(document.querySelector("[data-slot='sheet-content']")).not.toBeNull()
    expect(document.querySelector("[data-slot='drawer-popup']")).toBeNull()
    expect(screen.getByText("Detail INT-001")).toBeVisible()
    expect(screen.getByRole("button", { name: "Close details" })).toBeVisible()

    unmount()
    viewportWidth = 480
    const mobileUser = userEvent.setup()
    render(<WorkspaceDataTable {...baseProps} detail={detail} />)

    await mobileUser.click(
      screen.getByRole("button", { name: "View Alpha request" })
    )
    expect(document.querySelector("[data-slot='drawer-popup']")).not.toBeNull()
    expect(document.querySelector("[data-slot='sheet-content']")).toBeNull()
    expect(screen.getByRole("button", { name: "Close details" })).toBeVisible()
  })

  it("maps the desktop detail Sheet to the logical end in RTL", async () => {
    document.documentElement.dir = "rtl"
    const user = userEvent.setup()

    render(
      <DirectionProvider direction="rtl">
        <WorkspaceDataTable
          {...baseProps}
          detail={{
            getTriggerLabel: (row) => `View ${row.name}`,
            getTitle: (row) => row.name,
            renderContent: (row) => <p>Detail {row.internalReference}</p>,
            closeLabel: "Close details",
          }}
        />
      </DirectionProvider>
    )

    await user.click(screen.getByRole("button", { name: "View Alpha request" }))

    expect(
      document.querySelector("[data-slot='sheet-content']")
    ).toHaveAttribute("data-side", "left")
  })

  it("keeps Base UI composition and logical-direction styling in the source", () => {
    const source = readFileSync(
      "components/jnbk/dashboard/workspace-data-table.tsx",
      "utf8"
    )

    expect(source).toContain("render={<Link href={tab.href} scroll={false} />}")
    expect(source).toContain("nativeButton={false}")
    expect(source).not.toContain("asChild")
    expect(source).not.toMatch(/\b(?:ml|mr|pl|pr|text-left|text-right)-/)
  })
})
