"use client"

import type { Key, ReactNode } from "react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useDirection } from "@/components/ui/direction"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"
import { CircleAlertIcon } from "lucide-react"

export type WorkspaceDataTableColumnPriority =
  "primary" | "secondary" | "tertiary"

export type WorkspaceDataTableMobileRole = "primary" | "secondary" | "hidden"

export type WorkspacePaginationWindowItem =
  number | "ellipsis-start" | "ellipsis-end"

export interface WorkspaceDataTableColumn<Row> {
  id: string
  header: ReactNode
  renderCell: (row: Row) => ReactNode
  priority?: WorkspaceDataTableColumnPriority
  mobile?: WorkspaceDataTableMobileRole
  mobileLabel?: ReactNode
  renderMobileCell?: (row: Row) => ReactNode
  visible?: boolean
  headerClassName?: string
  cellClassName?: string
}

export interface WorkspaceDataTableSelection<Row> {
  columnLabel: string
  getRowLabel: (row: Row) => string
  isSelected: (row: Row) => boolean
  onSelectionChange: (row: Row, selected: boolean) => void
  isDisabled?: (row: Row) => boolean
}

export interface WorkspaceDataTableTab {
  value: string
  label: ReactNode
  href: string
  disabled?: boolean
}

export interface WorkspaceDataTableTabs {
  activeValue: string
  ariaLabel: string
  items: readonly WorkspaceDataTableTab[]
}

export interface WorkspaceDataTableFilter {
  id: string
  label: ReactNode
  href: string
  active?: boolean
}

export interface WorkspaceDataTableFilters {
  ariaLabel: string
  items: readonly WorkspaceDataTableFilter[]
}

export interface WorkspaceDataTablePagination {
  currentPage: number
  totalPages: number
  baseHref: string
  ariaLabel: string
  previousLabel: string
  nextLabel: string
  getPageLabel: (page: number) => string
  pageParameter?: string
}

export interface WorkspaceDataTableDetail<Row> {
  getTriggerLabel: (row: Row) => string
  getTitle: (row: Row) => ReactNode
  getDescription?: (row: Row) => ReactNode
  renderContent: (row: Row) => ReactNode
  closeLabel: string
  sheetSide?: "inline-start" | "inline-end"
}

export interface WorkspaceDataTableStateLabels {
  loading: string
  errorTitle: string
  errorDescription: string
  emptyTitle: string
  emptyDescription?: string
  actions: string
}

export interface WorkspaceDataTableProps<Row> {
  caption: string
  columns: readonly WorkspaceDataTableColumn<Row>[]
  rows: readonly Row[]
  getRowKey: (row: Row) => Key
  labels: WorkspaceDataTableStateLabels
  isLoading?: boolean
  error?: unknown
  emptyAction?: ReactNode
  tabs?: WorkspaceDataTableTabs
  filters?: WorkspaceDataTableFilters
  pagination?: WorkspaceDataTablePagination
  renderRowActions?: (row: Row) => ReactNode
  selection?: WorkspaceDataTableSelection<Row>
  detail?: WorkspaceDataTableDetail<Row>
  className?: string
}

function normalizePositivePage(value: number, fallback: number) {
  if (!Number.isFinite(value)) {
    return fallback
  }

  const integer = Math.trunc(value)
  return Number.isSafeInteger(integer) && integer > 0 ? integer : fallback
}

export function getWorkspacePaginationWindow(
  currentPage: number,
  totalPages: number
): readonly WorkspacePaginationWindowItem[] {
  if (!Number.isSafeInteger(totalPages) || totalPages < 1) {
    return []
  }

  const current = Math.min(normalizePositivePage(currentPage, 1), totalPages)

  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }

  if (current <= 4) {
    return [1, 2, 3, 4, 5, "ellipsis-end", totalPages]
  }

  if (current >= totalPages - 3) {
    return [
      1,
      "ellipsis-start",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ]
  }

  return [
    1,
    "ellipsis-start",
    current - 1,
    current,
    current + 1,
    "ellipsis-end",
    totalPages,
  ]
}

export function buildWorkspacePageHref(
  baseHref: string,
  page: number,
  pageParameter = "page"
) {
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    pageParameter.trim().length === 0
  ) {
    return baseHref
  }

  const hashIndex = baseHref.indexOf("#")
  const hash = hashIndex >= 0 ? baseHref.slice(hashIndex) : ""
  const hrefWithoutHash =
    hashIndex >= 0 ? baseHref.slice(0, hashIndex) : baseHref
  const queryIndex = hrefWithoutHash.indexOf("?")
  const pathname =
    queryIndex >= 0 ? hrefWithoutHash.slice(0, queryIndex) : hrefWithoutHash
  const query = queryIndex >= 0 ? hrefWithoutHash.slice(queryIndex + 1) : ""
  const searchParams = new URLSearchParams(query)

  searchParams.set(pageParameter.trim(), String(page))

  const nextQuery = searchParams.toString()
  return `${pathname}${nextQuery ? `?${nextQuery}` : ""}${hash}`
}

function hasError(error: unknown) {
  return error !== undefined && error !== null && error !== false
}

function getDesktopColumnClassName(
  priority: WorkspaceDataTableColumnPriority | undefined
) {
  return priority === "tertiary" ? "hidden lg:table-cell" : undefined
}

function getMobileRole<Row>(column: WorkspaceDataTableColumn<Row>) {
  if (column.mobile) {
    return column.mobile
  }

  if (column.priority === "primary") {
    return "primary"
  }

  return column.priority === "tertiary" ? "hidden" : "secondary"
}

function WorkspaceTableFilters({
  filters,
}: {
  filters: WorkspaceDataTableFilters
}) {
  return (
    <nav aria-label={filters.ariaLabel}>
      <ul className="flex flex-wrap items-center gap-2">
        {filters.items.map((filter) => (
          <li key={filter.id}>
            <Button
              nativeButton={false}
              render={
                <Link
                  href={filter.href}
                  scroll={false}
                  aria-current={filter.active ? "page" : undefined}
                />
              }
              variant={filter.active ? "secondary" : "outline"}
              size="sm"
            >
              {filter.label}
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function WorkspaceRowDetail<Row>({
  detail,
  isMobile,
  row,
}: {
  detail: WorkspaceDataTableDetail<Row>
  isMobile: boolean
  row: Row
}) {
  const direction = useDirection()
  const triggerLabel = detail.getTriggerLabel(row)
  const title = detail.getTitle(row)
  const description = detail.getDescription?.(row)
  const trigger = <Button variant="ghost" size="sm" />

  if (isMobile) {
    return (
      <Drawer showSwipeHandle>
        <DrawerTrigger render={trigger}>{triggerLabel}</DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>{title}</DrawerTitle>
            {description ? (
              <DrawerDescription>{description}</DrawerDescription>
            ) : null}
          </DrawerHeader>
          <div className="flex-1 overflow-y-auto p-4">
            {detail.renderContent(row)}
          </div>
          <DrawerFooter>
            <DrawerClose render={<Button variant="outline" />}>
              {detail.closeLabel}
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Sheet>
      <SheetTrigger render={trigger}>{triggerLabel}</SheetTrigger>
      <SheetContent
        side={
          (detail.sheetSide ?? "inline-end") === "inline-end"
            ? direction === "rtl"
              ? "left"
              : "right"
            : direction === "rtl"
              ? "right"
              : "left"
        }
        showCloseButton={false}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description ? (
            <SheetDescription>{description}</SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-6 pb-6">
          {detail.renderContent(row)}
        </div>
        <SheetFooter>
          <SheetClose render={<Button variant="outline" />}>
            {detail.closeLabel}
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function WorkspaceRowActions<Row>({
  detail,
  isMobile,
  renderRowActions,
  row,
}: {
  detail: WorkspaceDataTableDetail<Row> | undefined
  isMobile: boolean
  renderRowActions: ((row: Row) => ReactNode) | undefined
  row: Row
}) {
  return (
    <>
      {renderRowActions?.(row)}
      {detail ? (
        <WorkspaceRowDetail detail={detail} isMobile={isMobile} row={row} />
      ) : null}
    </>
  )
}

function WorkspaceDesktopTable<Row>({
  caption,
  columns,
  detail,
  labels,
  renderRowActions,
  selection,
  rows,
  getRowKey,
}: Pick<
  WorkspaceDataTableProps<Row>,
  | "caption"
  | "columns"
  | "detail"
  | "labels"
  | "renderRowActions"
  | "selection"
  | "rows"
  | "getRowKey"
>) {
  const hasActions = Boolean(renderRowActions || detail)

  return (
    <Table>
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          {selection ? (
            <TableHead className="w-px" scope="col">
              <span className="sr-only">{selection.columnLabel}</span>
            </TableHead>
          ) : null}
          {columns.map((column) => (
            <TableHead
              key={column.id}
              scope="col"
              className={cn(
                getDesktopColumnClassName(column.priority),
                column.headerClassName
              )}
            >
              {column.header}
            </TableHead>
          ))}
          {hasActions ? (
            <TableHead className="w-px" scope="col">
              <span className="sr-only">{labels.actions}</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow
            key={getRowKey(row)}
            data-state={selection?.isSelected(row) ? "selected" : undefined}
          >
            {selection ? (
              <TableCell className="w-px">
                <Checkbox
                  checked={selection.isSelected(row)}
                  disabled={selection.isDisabled?.(row)}
                  aria-label={selection.getRowLabel(row)}
                  onCheckedChange={(checked) =>
                    selection.onSelectionChange(row, checked)
                  }
                />
              </TableCell>
            ) : null}
            {columns.map((column) => (
              <TableCell
                key={column.id}
                dir="auto"
                className={cn(
                  getDesktopColumnClassName(column.priority),
                  column.cellClassName
                )}
              >
                {column.renderCell(row)}
              </TableCell>
            ))}
            {hasActions ? (
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  <WorkspaceRowActions
                    detail={detail}
                    isMobile={false}
                    renderRowActions={renderRowActions}
                    row={row}
                  />
                </div>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function WorkspaceMobileList<Row>({
  caption,
  columns,
  detail,
  labels,
  renderRowActions,
  selection,
  rows,
  getRowKey,
}: Pick<
  WorkspaceDataTableProps<Row>,
  | "caption"
  | "columns"
  | "detail"
  | "labels"
  | "renderRowActions"
  | "selection"
  | "rows"
  | "getRowKey"
>) {
  const visibleColumns = columns.filter(
    (column) => getMobileRole(column) !== "hidden"
  )
  const declaredPrimaryColumns = visibleColumns.filter(
    (column) => getMobileRole(column) === "primary"
  )
  const primaryColumns =
    declaredPrimaryColumns.length > 0
      ? declaredPrimaryColumns
      : visibleColumns.slice(0, 1)
  const primaryIds = new Set(primaryColumns.map((column) => column.id))
  const secondaryColumns = visibleColumns.filter(
    (column) => !primaryIds.has(column.id)
  )
  const hasActions = Boolean(renderRowActions || detail)

  return (
    <ItemGroup aria-label={caption}>
      {rows.map((row) => (
        <Item
          key={getRowKey(row)}
          role="listitem"
          variant="outline"
          data-selected={selection?.isSelected(row) || undefined}
        >
          {selection ? (
            <Checkbox
              checked={selection.isSelected(row)}
              disabled={selection.isDisabled?.(row)}
              aria-label={selection.getRowLabel(row)}
              onCheckedChange={(checked) =>
                selection.onSelectionChange(row, checked)
              }
            />
          ) : null}
          <ItemContent className="min-w-0">
            <ItemTitle className="line-clamp-none flex-wrap">
              {primaryColumns.map((column) => (
                <span key={column.id} dir="auto">
                  {column.renderMobileCell
                    ? column.renderMobileCell(row)
                    : column.renderCell(row)}
                </span>
              ))}
            </ItemTitle>
            {secondaryColumns.length > 0 ? (
              <dl className="grid gap-1.5 text-xs text-muted-foreground">
                {secondaryColumns.map((column) => (
                  <div
                    key={column.id}
                    className="grid grid-cols-[minmax(0,0.75fr)_minmax(0,1fr)] gap-2"
                  >
                    <dt className="font-medium text-foreground">
                      {column.mobileLabel ?? column.header}
                    </dt>
                    <dd className="min-w-0 text-start" dir="auto">
                      {column.renderMobileCell
                        ? column.renderMobileCell(row)
                        : column.renderCell(row)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </ItemContent>
          {hasActions ? (
            <ItemActions
              className="basis-full justify-end"
              aria-label={labels.actions}
            >
              <WorkspaceRowActions
                detail={detail}
                isMobile
                renderRowActions={renderRowActions}
                row={row}
              />
            </ItemActions>
          ) : null}
        </Item>
      ))}
    </ItemGroup>
  )
}

function WorkspaceTableLoading({
  caption,
  label,
}: {
  caption: string
  label: string
}) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      aria-live="polite"
      className="space-y-3"
      data-workspace-table-state="loading"
    >
      <span className="sr-only">{caption}</span>
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  )
}

function WorkspaceTableError({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <Alert variant="destructive" data-workspace-table-state="error">
      <CircleAlertIcon aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
    </Alert>
  )
}

function WorkspaceTableEmpty({
  action,
  description,
  title,
}: {
  action: ReactNode
  description?: string
  title: string
}) {
  return (
    <Empty className="border" data-workspace-table-state="empty">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? (
          <EmptyDescription>{description}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  )
}

function WorkspaceTablePagination({
  pagination,
}: {
  pagination: WorkspaceDataTablePagination
}) {
  const pages = getWorkspacePaginationWindow(
    pagination.currentPage,
    pagination.totalPages
  )

  if (pages.length < 2) {
    return null
  }

  const currentPage = Math.min(
    normalizePositivePage(pagination.currentPage, 1),
    pagination.totalPages
  )
  const pageParameter = pagination.pageParameter ?? "page"

  return (
    <Pagination aria-label={pagination.ariaLabel}>
      <PaginationContent>
        {currentPage > 1 ? (
          <PaginationItem>
            <PaginationPrevious
              href={buildWorkspacePageHref(
                pagination.baseHref,
                currentPage - 1,
                pageParameter
              )}
              aria-label={pagination.previousLabel}
              text={pagination.previousLabel}
            />
          </PaginationItem>
        ) : null}
        {pages.map((page) =>
          typeof page === "number" ? (
            <PaginationItem key={page}>
              <PaginationLink
                href={buildWorkspacePageHref(
                  pagination.baseHref,
                  page,
                  pageParameter
                )}
                isActive={page === currentPage}
                aria-label={pagination.getPageLabel(page)}
              >
                {page}
              </PaginationLink>
            </PaginationItem>
          ) : (
            <PaginationItem key={page}>
              <PaginationEllipsis />
            </PaginationItem>
          )
        )}
        {currentPage < pagination.totalPages ? (
          <PaginationItem>
            <PaginationNext
              href={buildWorkspacePageHref(
                pagination.baseHref,
                currentPage + 1,
                pageParameter
              )}
              aria-label={pagination.nextLabel}
              text={pagination.nextLabel}
            />
          </PaginationItem>
        ) : null}
      </PaginationContent>
    </Pagination>
  )
}

export function WorkspaceDataTable<Row>({
  caption,
  className,
  columns,
  detail,
  emptyAction,
  error,
  filters,
  getRowKey,
  isLoading = false,
  labels,
  pagination,
  renderRowActions,
  rows,
  selection,
  tabs,
}: WorkspaceDataTableProps<Row>) {
  const isMobile = useIsMobile()
  const visibleColumns = columns.filter((column) => column.visible !== false)
  const content = (
    <div className="space-y-4">
      {filters ? <WorkspaceTableFilters filters={filters} /> : null}
      <section aria-label={caption}>
        {isLoading ? (
          <WorkspaceTableLoading caption={caption} label={labels.loading} />
        ) : hasError(error) ? (
          <WorkspaceTableError
            title={labels.errorTitle}
            description={labels.errorDescription}
          />
        ) : rows.length === 0 ? (
          <WorkspaceTableEmpty
            action={emptyAction}
            description={labels.emptyDescription}
            title={labels.emptyTitle}
          />
        ) : isMobile ? (
          <WorkspaceMobileList
            caption={caption}
            columns={visibleColumns}
            detail={detail}
            getRowKey={getRowKey}
            labels={labels}
            renderRowActions={renderRowActions}
            rows={rows}
            selection={selection}
          />
        ) : (
          <WorkspaceDesktopTable
            caption={caption}
            columns={visibleColumns}
            detail={detail}
            getRowKey={getRowKey}
            labels={labels}
            renderRowActions={renderRowActions}
            rows={rows}
            selection={selection}
          />
        )}
      </section>
      {!isLoading && !hasError(error) && rows.length > 0 && pagination ? (
        <WorkspaceTablePagination pagination={pagination} />
      ) : null}
    </div>
  )

  if (!tabs) {
    return <div className={cn("w-full", className)}>{content}</div>
  }

  return (
    <Tabs value={tabs.activeValue} className={cn("w-full", className)}>
      {/* Lifecycle labels are translated, so the strip can exceed a narrow
          phone. It scrolls instead of clipping, and the vertical padding keeps
          the focus ring from being cut by the scroll container. */}
      <div
        data-slot="workspace-table-tabs"
        className="max-w-full overflow-x-auto py-1"
      >
        <TabsList aria-label={tabs.ariaLabel}>
          {tabs.items.map((tab) =>
            tab.disabled ? (
              <TabsTrigger key={tab.value} value={tab.value} disabled>
                {tab.label}
              </TabsTrigger>
            ) : (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                nativeButton={false}
                render={<Link href={tab.href} scroll={false} />}
              >
                {tab.label}
              </TabsTrigger>
            )
          )}
        </TabsList>
      </div>
      <TabsContent value={tabs.activeValue}>{content}</TabsContent>
    </Tabs>
  )
}
