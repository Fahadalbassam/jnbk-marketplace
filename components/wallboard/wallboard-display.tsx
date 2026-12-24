"use client"

import {
  LayoutDashboard,
  Package,
  RefreshCw,
  ShoppingCart,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { MANAGED_OFFER_STATES } from "@/lib/contracts/services/managed-offer-v1"
import type { WallboardSummary } from "@/lib/wallboard/types"
import { WALLBOARD_STALE_AFTER_SECONDS } from "@/lib/wallboard/types"
import { cn } from "@/lib/utils"

export const POLL_MS = 20_000
const RIYADH_TZ = "Asia/Riyadh"
export const SUMMARY_API = "/api/internal/wallboard/v1/summary"

export type WallboardView = "overview" | "marketplace" | "orders" | "system"

export type DashboardStatus = "initial-loading" | "live" | "stale" | "offline"

type FetchPhase = "idle" | "initial" | "refresh"

const SIDEBAR_ITEMS = [
  { id: "overview" as const, label: "Overview", icon: LayoutDashboard },
  { id: "marketplace" as const, label: "Marketplace", icon: Package },
  { id: "orders" as const, label: "Orders", icon: ShoppingCart },
  { id: "system" as const, label: "System", icon: RefreshCw },
]

export function formatRiyadhTimeOnly(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: RIYADH_TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(value)
}

function formatRiyadhDateTime(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: RIYADH_TZ,
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(value)
}

function formatRelativeAge(seconds: number): string {
  if (seconds < 60) {
    return `${seconds}s ago`
  }
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    return `${minutes}m ago`
  }
  const hours = Math.floor(minutes / 60)
  return `${hours}h ago`
}

export function resolveDashboardStatus(
  summary: WallboardSummary | null,
  fetchPhase: FetchPhase,
  offline: boolean,
  now: Date
): DashboardStatus {
  if (fetchPhase === "initial" && !summary) {
    return "initial-loading"
  }
  if (offline && summary) {
    return "offline"
  }
  if (summary?.stale) {
    return "stale"
  }
  if (summary) {
    const generatedMs = new Date(summary.generatedAt).getTime()
    const ageSeconds = Math.max(0, Math.floor((now.getTime() - generatedMs) / 1000))
    if (ageSeconds > summary.staleAfterSeconds) {
      return "stale"
    }
    return "live"
  }
  return "initial-loading"
}

function MetricCard(props: {
  label: string
  value: string | number
  compact?: boolean
}) {
  return (
    <Card size="sm" className="bg-card/80 shadow-sm">
      <CardContent className="space-y-1 pt-0">
        <p className="text-[0.625rem] font-medium tracking-[0.16em] text-muted-foreground uppercase">
          {props.label}
        </p>
        <p
          className={cn(
            "font-semibold tabular-nums text-foreground",
            props.compact ? "text-2xl" : "text-3xl"
          )}
        >
          {props.value}
        </p>
      </CardContent>
    </Card>
  )
}

function MetricCardSkeleton() {
  return (
    <Card size="sm" className="bg-card/80">
      <CardContent className="space-y-2 pt-0">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-8 w-16" />
      </CardContent>
    </Card>
  )
}

function DashboardSection(props: {
  title: string
  children: React.ReactNode
  columns?: string
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h2 className="text-[0.6875rem] font-medium tracking-[0.2em] text-muted-foreground uppercase">
          {props.title}
        </h2>
        <Separator className="flex-1 bg-border/60" />
      </div>
      <div className={props.columns ?? "grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5"}>
        {props.children}
      </div>
    </section>
  )
}

function StatusBadge(props: { status: DashboardStatus; syncAgeLabel?: string }) {
  if (props.status === "initial-loading") {
    return <Badge variant="secondary">Loading</Badge>
  }
  if (props.status === "live") {
    return (
      <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
        Live
      </Badge>
    )
  }
  if (props.status === "stale") {
    return (
      <Badge className="border-amber-500/30 bg-amber-500/10 text-amber-400">
        Stale{props.syncAgeLabel ? ` · ${props.syncAgeLabel}` : ""}
      </Badge>
    )
  }
  return (
    <Badge variant="destructive">
      Offline{props.syncAgeLabel ? ` · ${props.syncAgeLabel}` : ""}
    </Badge>
  )
}

function WallboardSidebar(props: {
  activeView: WallboardView
  onViewChange: (view: WallboardView) => void
  releaseSha?: string
}) {
  return (
    <aside
      data-wallboard-sidebar=""
      className="flex w-40 shrink-0 flex-col border-r border-border/60 bg-card/30 xl:w-44"
    >
      <div className="flex items-center gap-2 border-b border-border/60 px-3 py-3">
        <div
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-[0.625rem] font-bold tracking-[0.12em] text-primary-foreground"
        >
          JNBK
        </div>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">Operations</p>
          <p className="truncate text-[0.625rem] text-muted-foreground">Wallboard</p>
        </div>
      </div>

      <nav aria-label="Wallboard sections" className="flex-1 space-y-1 px-2 py-3">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon
          const active = props.activeView === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => props.onViewChange(item.id)}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-muted/60 font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/30 hover:text-foreground"
              )}
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="border-t border-border/60 px-3 py-2 text-[0.625rem] text-muted-foreground">
        <p className="truncate">v1 · {props.releaseSha?.slice(0, 7) ?? "—"}</p>
      </div>
    </aside>
  )
}

function OrderStateDistribution(props: {
  summary: WallboardSummary | null
  loading: boolean
}) {
  const offerStates = props.summary?.orders.managedServiceOffers.byState
  const offerTotal = props.summary?.orders.managedServiceOffers.total ?? 0
  const checkoutStates = props.summary?.orders.managedServiceCheckouts.byState
  const checkoutTotal = props.summary?.orders.managedServiceCheckouts.total ?? 0

  if (props.loading && !props.summary) {
    return (
      <Card size="sm" className="bg-card/80">
        <CardHeader className="pb-2">
          <Skeleton className="h-4 w-32" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-3/4" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card size="sm" className="bg-card/80">
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase">
          Managed commerce
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[0.625rem] tracking-[0.14em] text-muted-foreground uppercase">
              Service offers
            </p>
            <p className="text-2xl font-semibold tabular-nums">{offerTotal}</p>
          </div>
          <div>
            <p className="text-[0.625rem] tracking-[0.14em] text-muted-foreground uppercase">
              Checkout sessions
            </p>
            <p className="text-2xl font-semibold tabular-nums">{checkoutTotal}</p>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {MANAGED_OFFER_STATES.map((state) => {
            const count = offerStates?.[state] ?? 0
            const ratio = offerTotal > 0 ? Math.round((count / offerTotal) * 100) : 0
            return (
              <div key={state} className="space-y-1 rounded-md bg-muted/20 px-2 py-1.5">
                <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
                  <span className="capitalize text-muted-foreground">{state}</span>
                  <span className="font-medium tabular-nums text-foreground">{count}</span>
                </div>
                <Progress value={ratio} className="gap-0">
                  <ProgressTrack className="h-1">
                    <ProgressIndicator className="bg-primary/70" />
                  </ProgressTrack>
                </Progress>
              </div>
            )
          })}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {(["draft", "cancelled"] as const).map((state) => {
            const count = checkoutStates?.[state] ?? 0
            const ratio =
              checkoutTotal > 0 ? Math.round((count / checkoutTotal) * 100) : 0
            return (
              <div key={state} className="space-y-1 rounded-md bg-muted/20 px-2 py-1.5">
                <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
                  <span className="capitalize text-muted-foreground">
                    Checkout {state}
                  </span>
                  <span className="font-medium tabular-nums text-foreground">{count}</span>
                </div>
                <Progress value={ratio} className="gap-0">
                  <ProgressTrack className="h-1">
                    <ProgressIndicator className="bg-primary/70" />
                  </ProgressTrack>
                </Progress>
              </div>
            )
          })}
        </div>

        {props.summary?.orders.note ? (
          <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
            {props.summary.orders.note}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function OverviewPanel(props: {
  summary: WallboardSummary | null
  loading: boolean
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 xl:gap-3">
      <DashboardSection title="Users">
        {props.loading && !props.summary ? (
          <>
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
          </>
        ) : (
          <>
            <MetricCard label="Total users" value={props.summary?.users.total ?? "—"} compact />
            <MetricCard label="New 24h" value={props.summary?.users.new24h ?? "—"} compact />
            <MetricCard label="Providers" value={props.summary?.users.providers ?? "—"} compact />
            {props.summary?.users.connectedNow !== undefined ? (
              <MetricCard
                label="Connected now"
                value={props.summary.users.connectedNow}
                compact
              />
            ) : null}
          </>
        )}
      </DashboardSection>

      <DashboardSection title="Marketplace" columns="grid grid-cols-3 gap-2">
        {props.loading && !props.summary ? (
          <>
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
          </>
        ) : (
          <>
            <MetricCard
              label="Shop listings"
              value={props.summary?.marketplace.shopPublished ?? "—"}
              compact
            />
            <MetricCard
              label="Services"
              value={props.summary?.marketplace.servicesPublished ?? "—"}
              compact
            />
            <MetricCard
              label="New 24h"
              value={props.summary?.marketplace.newPublications24h ?? "—"}
              compact
            />
          </>
        )}
      </DashboardSection>

      <DashboardSection title="Orders" columns="grid grid-cols-2 gap-2">
        {props.loading && !props.summary ? (
          <>
            <MetricCardSkeleton />
            <MetricCardSkeleton />
          </>
        ) : (
          <>
            <MetricCard
              label="Service offers"
              value={props.summary?.orders.managedServiceOffers.total ?? "—"}
              compact
            />
            <MetricCard
              label="Checkout sessions"
              value={props.summary?.orders.managedServiceCheckouts.total ?? "—"}
              compact
            />
          </>
        )}
      </DashboardSection>

      <DashboardSection title="System" columns="grid grid-cols-3 gap-2">
        {props.loading && !props.summary ? (
          <>
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
          </>
        ) : (
          <>
            <MetricCard
              label="Live"
              value={
                props.summary?.system.live === undefined
                  ? "—"
                  : props.summary.system.live
                    ? "Yes"
                    : "No"
              }
              compact
            />
            <MetricCard
              label="Ready"
              value={
                props.summary?.system.ready === undefined
                  ? "—"
                  : props.summary.system.ready
                    ? "Yes"
                    : "No"
              }
              compact
            />
            <MetricCard
              label="Release"
              value={props.summary?.system.releaseSha.slice(0, 7) ?? "—"}
              compact
            />
          </>
        )}
      </DashboardSection>
    </div>
  )
}

function MarketplacePanel(props: {
  summary: WallboardSummary | null
  loading: boolean
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <DashboardSection title="Marketplace" columns="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {props.loading && !props.summary ? (
          <>
            <MetricCardSkeleton />
            <MetricCardSkeleton />
            <MetricCardSkeleton />
          </>
        ) : (
          <>
            <MetricCard
              label="Published shop listings"
              value={props.summary?.marketplace.shopPublished ?? "—"}
            />
            <MetricCard
              label="Published services"
              value={props.summary?.marketplace.servicesPublished ?? "—"}
            />
            <MetricCard
              label="New publications 24h"
              value={props.summary?.marketplace.newPublications24h ?? "—"}
            />
          </>
        )}
      </DashboardSection>
    </div>
  )
}

function OrdersPanel(props: {
  summary: WallboardSummary | null
  loading: boolean
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[0.6875rem] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Orders
          </h2>
          <Separator className="flex-1 bg-border/60" />
        </div>
        <OrderStateDistribution summary={props.summary} loading={props.loading} />
      </section>
    </div>
  )
}

function SystemPanel(props: {
  summary: WallboardSummary | null
  loading: boolean
  lastSuccessfulFetchAt: Date | null
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[0.6875rem] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            System
          </h2>
          <Separator className="flex-1 bg-border/60" />
        </div>
        {props.loading && !props.summary ? (
          <Card size="sm" className="bg-card/80">
            <CardContent className="grid gap-2 pt-0 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </CardContent>
          </Card>
        ) : (
          <Card size="sm" className="bg-card/80">
            <CardContent className="grid gap-x-4 gap-y-2 pt-0 text-[0.6875rem] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              <div>
                <p className="text-muted-foreground uppercase">Live</p>
                <p className="text-sm font-medium text-foreground">
                  {props.summary?.system.live === undefined
                    ? "—"
                    : props.summary.system.live
                      ? "Yes"
                      : "No"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground uppercase">Ready</p>
                <p className="text-sm font-medium text-foreground">
                  {props.summary?.system.ready === undefined
                    ? "—"
                    : props.summary.system.ready
                      ? "Yes"
                      : "No"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground uppercase">Release</p>
                <p className="font-mono text-sm font-medium text-foreground">
                  {props.summary?.system.releaseSha.slice(0, 7) ?? "—"}
                </p>
              </div>
              {props.summary?.system.socketConnections !== undefined ? (
                <div>
                  <p className="text-muted-foreground uppercase">Socket.IO</p>
                  <p className="text-sm font-medium tabular-nums text-foreground">
                    {props.summary.system.socketConnections}
                  </p>
                </div>
              ) : null}
              {props.summary?.users.connectedNow !== undefined ? (
                <div>
                  <p className="text-muted-foreground uppercase">Connected now</p>
                  <p className="text-sm font-medium tabular-nums text-foreground">
                    {props.summary.users.connectedNow}
                  </p>
                </div>
              ) : null}
              <div>
                <p className="text-muted-foreground uppercase">Data generated</p>
                <p className="text-sm font-medium tabular-nums text-foreground">
                  {props.summary
                    ? formatRiyadhDateTime(new Date(props.summary.generatedAt))
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground uppercase">Last client sync</p>
                <p className="text-sm font-medium tabular-nums text-foreground">
                  {props.lastSuccessfulFetchAt
                    ? formatRiyadhDateTime(props.lastSuccessfulFetchAt)
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground uppercase">Cache age</p>
                <p className="text-sm font-medium tabular-nums text-foreground">
                  {props.summary ? `${props.summary.cacheAgeSeconds}s` : "—"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground uppercase">Stale threshold</p>
                <p className="text-sm font-medium tabular-nums text-foreground">
                  {WALLBOARD_STALE_AFTER_SECONDS}s
                </p>
              </div>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  )
}

export function WallboardDisplay() {
  const [summary, setSummary] = useState<WallboardSummary | null>(null)
  const summaryRef = useRef<WallboardSummary | null>(null)
  const fetchInFlightRef = useRef(false)
  const [fetchPhase, setFetchPhase] = useState<FetchPhase>("initial")
  const [offline, setOffline] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastSuccessfulFetchAt, setLastSuccessfulFetchAt] = useState<Date | null>(null)
  const [clock, setClock] = useState(() => new Date())
  const [activeView, setActiveView] = useState<WallboardView>("overview")

  const fetchSummary = useCallback(async (signal: AbortSignal) => {
    if (fetchInFlightRef.current) {
      return
    }
    fetchInFlightRef.current = true
    const hasSnapshot = summaryRef.current !== null
    if (hasSnapshot) {
      setIsRefreshing(true)
    }

    try {
      const response = await fetch(SUMMARY_API, {
        cache: "no-store",
        signal,
      })
      if (!response.ok) {
        if (summaryRef.current) {
          setOffline(true)
        }
        return
      }
      const body = (await response.json()) as WallboardSummary
      summaryRef.current = body
      setSummary(body)
      setOffline(false)
      setFetchPhase("idle")
      setLastSuccessfulFetchAt(new Date())
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return
      }
      if (summaryRef.current) {
        setOffline(true)
      }
    } finally {
      fetchInFlightRef.current = false
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    const abortController = new AbortController()
    let pollTimeout: ReturnType<typeof setTimeout> | null = null
    let unmounted = false

    const scheduleNext = () => {
      if (unmounted || abortController.signal.aborted) {
        return
      }
      pollTimeout = setTimeout(() => {
        void runPoll()
      }, POLL_MS)
    }

    const runPoll = async () => {
      if (unmounted || abortController.signal.aborted) {
        return
      }
      await fetchSummary(abortController.signal)
      scheduleNext()
    }

    void runPoll()

    return () => {
      unmounted = true
      abortController.abort()
      if (pollTimeout) {
        clearTimeout(pollTimeout)
      }
    }
  }, [fetchSummary])

  useEffect(() => {
    const tick = setInterval(() => {
      setClock(new Date())
    }, 1000)
    return () => clearInterval(tick)
  }, [])

  const dashboardStatus = resolveDashboardStatus(summary, fetchPhase, offline, clock)
  const isInitialLoading = dashboardStatus === "initial-loading"

  const dataGeneratedLabel = useMemo(() => {
    if (!summary) {
      return "—"
    }
    return formatRiyadhTimeOnly(new Date(summary.generatedAt))
  }, [summary])

  const syncedLabel = useMemo(() => {
    if (!lastSuccessfulFetchAt) {
      return "—"
    }
    return formatRiyadhTimeOnly(lastSuccessfulFetchAt)
  }, [lastSuccessfulFetchAt])

  const clockLabel = formatRiyadhTimeOnly(clock)

  const syncAgeSeconds = useMemo(() => {
    if (!lastSuccessfulFetchAt) {
      return null
    }
    return Math.max(0, Math.floor((clock.getTime() - lastSuccessfulFetchAt.getTime()) / 1000))
  }, [clock, lastSuccessfulFetchAt])

  const syncAgeLabel =
    syncAgeSeconds === null ? undefined : `Synced ${formatRelativeAge(syncAgeSeconds)}`

  return (
    <div
      data-wallboard-root=""
      className="flex h-dvh overflow-hidden bg-background text-foreground"
    >
      <WallboardSidebar
        activeView={activeView}
        onViewChange={setActiveView}
        releaseSha={summary?.system.releaseSha}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          data-wallboard-topbar=""
          className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-card/20 px-4 py-2.5"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">JNBK Operations</p>
            <p className="text-[0.625rem] text-muted-foreground">
              Production operations dashboard
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 text-[0.6875rem] text-muted-foreground">
            <Badge variant="outline">Production</Badge>
            <StatusBadge status={dashboardStatus} syncAgeLabel={syncAgeLabel} />
            <span
              data-wallboard-data-time=""
              className="inline-block min-w-[5.75rem] tabular-nums"
            >
              Data {dataGeneratedLabel}
            </span>
            <span
              data-wallboard-sync-time=""
              className="inline-block min-w-[6.75rem] tabular-nums"
            >
              Synced {syncedLabel}
            </span>
            <span
              data-wallboard-clock=""
              className="inline-block min-w-[5.5rem] tabular-nums"
            >
              {clockLabel} AST
            </span>
            {isRefreshing ? (
              <span
                aria-hidden="true"
                data-wallboard-refresh-indicator=""
                className="inline-block size-1.5 shrink-0 rounded-full bg-primary/70"
              />
            ) : null}
          </div>
        </header>

        <main
          data-wallboard-main=""
          data-wallboard-view={activeView}
          className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 xl:p-4"
        >
          {activeView === "overview" ? (
            <OverviewPanel summary={summary} loading={isInitialLoading} />
          ) : null}
          {activeView === "marketplace" ? (
            <MarketplacePanel summary={summary} loading={isInitialLoading} />
          ) : null}
          {activeView === "orders" ? (
            <OrdersPanel summary={summary} loading={isInitialLoading} />
          ) : null}
          {activeView === "system" ? (
            <SystemPanel
              summary={summary}
              loading={isInitialLoading}
              lastSuccessfulFetchAt={lastSuccessfulFetchAt}
            />
          ) : null}
        </main>
      </div>
    </div>
  )
}
