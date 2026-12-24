import Link from "next/link"
import {
  ArrowUpRight,
  Bell,
  BriefcaseBusiness,
  CircleAlert,
  CircleCheck,
  Clock3,
  KeyRound,
  Mail,
  MapPin,
  PackageSearch,
  UserRound,
} from "lucide-react"

import { AccountUserText } from "@/components/jnbk/account/account-user-text"
import {
  DashboardMetricCard,
  DashboardPanelCard,
} from "@/components/jnbk/dashboard/dashboard-surface-card"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import type {
  WorkspaceAttentionTaskIdV1,
  WorkspaceSummaryV1,
} from "@/lib/account/marketplace-workspace-summary"
import type { CredentialMethod } from "@/lib/account/credential-method"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { toSafeProfileDisplayName } from "@/lib/profile/display-name"
import { getProviderDashboardState } from "@/lib/providers/dashboard-presentation"

type Readiness = "AVAILABLE" | "NEEDS_SETUP" | "UNAVAILABLE"
type DashboardIcon = typeof UserRound

function readinessLabel(dictionary: Dictionary, readiness: Readiness): string {
  if (readiness === "AVAILABLE") return dictionary.dashboardReady
  if (readiness === "NEEDS_SETUP") return dictionary.dashboardNeedsAttention
  return dictionary.dashboardUnavailable
}

function readinessVariant(
  readiness: Readiness
): "default" | "secondary" | "destructive" {
  if (readiness === "AVAILABLE") return "default"
  if (readiness === "NEEDS_SETUP") return "secondary"
  return "destructive"
}

function credentialMethodLabel(
  dictionary: Dictionary,
  method: CredentialMethod
): string {
  const labels: Record<CredentialMethod, string> = {
    password: dictionary.credentialMethodPassword,
    google: dictionary.credentialMethodGoogle,
    apple: dictionary.credentialMethodApple,
    microsoft: dictionary.credentialMethodMicrosoft,
    passkey: dictionary.credentialMethodPasskey,
    federated: dictionary.credentialMethodFederated,
    unknown: dictionary.credentialMethodUnknown,
  }
  return labels[method]
}

function attentionCopy(
  dictionary: Dictionary,
  id: WorkspaceAttentionTaskIdV1,
  method: CredentialMethod
): Readonly<{
  icon: DashboardIcon
  title: string
  description: string
  action: string
}> {
  const copies: Record<
    WorkspaceAttentionTaskIdV1,
    Readonly<{
      icon: DashboardIcon
      title: string
      description: string
      action: string
    }>
  > = {
    COMPLETE_PROFILE: {
      icon: UserRound,
      title: dictionary.dashboardProfileReadiness,
      description: dictionary.dashboardProfileNeedsAttentionDescription,
      action: dictionary.dashboardOpenProfile,
    },
    REVIEW_CREDENTIAL: {
      icon: KeyRound,
      title: dictionary.dashboardCredentialReadiness,
      description: credentialMethodLabel(dictionary, method),
      action: dictionary.dashboardOpenSecurity,
    },
    ADD_BUYER_ADDRESS: {
      icon: MapPin,
      title: dictionary.dashboardBuyerAddressReadiness,
      description: dictionary.dashboardAddressMissingDescription,
      action: dictionary.dashboardOpenAddresses,
    },
    SET_NOTIFICATION_PREFERENCES: {
      icon: Bell,
      title: dictionary.dashboardNotificationReadiness,
      description: dictionary.dashboardNotificationsMissingDescription,
      action: dictionary.dashboardOpenNotifications,
    },
  }
  return copies[id]
}

function MetricAction({
  href,
  label,
}: Readonly<{ href: string; label: string }>) {
  return (
    <Button
      nativeButton={false}
      render={<Link href={href} />}
      size="sm"
      variant="outline"
      className="h-8 rounded-[4px]"
    >
      {label}
    </Button>
  )
}

function setupCount(
  locale: Locale,
  dictionary: Dictionary,
  summary: WorkspaceSummaryV1
): string {
  if (summary.setupProgress.availability === "UNAVAILABLE") {
    return dictionary.dashboardUnavailable
  }

  const numberFormatter = new Intl.NumberFormat(
    locale === "ar" ? "ar-SA" : "en-US"
  )
  return dictionary.dashboardSetupCompleteCount
    .replace(
      "{completed}",
      numberFormatter.format(summary.setupProgress.completed)
    )
    .replace("{total}", numberFormatter.format(summary.setupProgress.total))
}

function ProviderDashboardCard({
  locale,
  dictionary,
  summary,
}: Readonly<{
  locale: Locale
  dictionary: Dictionary
  summary: WorkspaceSummaryV1
}>) {
  const state = getProviderDashboardState(summary)
  const onboardingHref = `/${locale}/dashboard/services/provider/onboarding`
  const servicesHref = `/${locale}/dashboard/services/provider/gigs`

  const content = {
    NOT_STARTED: {
      value: dictionary.dashboardProviderSetupEntryTitle,
      description: dictionary.dashboardProviderSetupDescription,
      href: onboardingHref,
      action: dictionary.providerOnboardingStart,
    },
    IN_PROGRESS: {
      value: dictionary.dashboardStateCandidate,
      description: dictionary.dashboardProviderContinueDescription,
      href: onboardingHref,
      action: dictionary.profileCenterProviderResume,
    },
    ACTIVE: {
      value: dictionary.servicesProviderGigsTitle,
      description: dictionary.dashboardProviderActiveDescription,
      href: servicesHref,
      action: dictionary.servicesProviderGigsTitle,
    },
    UNAVAILABLE: {
      value: dictionary.dashboardUnavailable,
      description: dictionary.dashboardWorkspaceUnavailableDescription,
      href: null,
      action: null,
    },
  }[state]

  return (
    <DashboardMetricCard
      label={dictionary.dashboardProviderSetupTitle}
      value={
        <span className="text-base leading-6 font-medium">{content.value}</span>
      }
    >
      <div className="grid gap-3">
        <p className="text-xs text-[var(--marketplace-muted-foreground)]">
          {content.description}
        </p>
        {content.href && content.action ? (
          <MetricAction href={content.href} label={content.action} />
        ) : null}
      </div>
    </DashboardMetricCard>
  )
}

function BuyerDashboardCard({
  locale,
  dictionary,
  summary,
}: Readonly<{
  locale: Locale
  dictionary: Dictionary
  summary: WorkspaceSummaryV1
}>) {
  const state = summary.buyerAddress.completionState
  const value =
    state === "AVAILABLE"
      ? dictionary.dashboardBuyerAddressSaved
      : state === "NEEDS_SETUP"
        ? dictionary.dashboardBuyerAddressAdd
        : dictionary.dashboardUnavailable
  const description =
    state === "AVAILABLE"
      ? dictionary.dashboardAddressReadyDescription
      : state === "NEEDS_SETUP"
        ? dictionary.dashboardAddressMissingDescription
        : dictionary.dashboardWorkspaceUnavailableDescription

  return (
    <DashboardMetricCard
      label={dictionary.dashboardBuyerCardLabel}
      value={<span className="text-base leading-6 font-medium">{value}</span>}
    >
      <div className="grid gap-3">
        <p className="text-xs text-[var(--marketplace-muted-foreground)]">
          {description}
        </p>
        {state !== "UNAVAILABLE" ? (
          <MetricAction
            href={`/${locale}/dashboard/settings/addresses`}
            label={dictionary.dashboardOpenAddresses}
          />
        ) : null}
      </div>
    </DashboardMetricCard>
  )
}

function ProfilePanel({
  locale,
  dictionary,
  summary,
}: Readonly<{
  locale: Locale
  dictionary: Dictionary
  summary: WorkspaceSummaryV1
}>) {
  const displayName =
    toSafeProfileDisplayName(summary.profile.displayName) ??
    dictionary.profileCenterIncomplete
  const previewHref = `/${locale}/profile/preview`

  return (
    <DashboardPanelCard data-dashboard-profile-panel="">
      <CardHeader className="pb-2">
        <CardTitle className="text-base" role="heading" aria-level={2}>
          {dictionary.dashboardSetupProgressTitle}
        </CardTitle>
        <CardDescription className="text-xs">
          {dictionary.dashboardSetupProgressDescription}
        </CardDescription>
        <CardAction>
          <Badge
            variant={readinessVariant(summary.profile.completionState)}
            className="font-normal"
          >
            {readinessLabel(dictionary, summary.profile.completionState)}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 pt-0">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar size="lg" className="size-12 after:hidden">
            {summary.profile.avatarUrl ? (
              <AvatarImage src={summary.profile.avatarUrl} alt={displayName} />
            ) : null}
            <AvatarFallback className="text-xs">
              <UserRound aria-hidden="true" className="size-5" />
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <AccountUserText as="p" className="truncate text-sm font-semibold">
              {displayName}
            </AccountUserText>
            <p className="text-xs text-[var(--marketplace-muted-foreground)]">
              {summary.setupProgress.availability === "AVAILABLE"
                ? dictionary.dashboardSetupCompleteCount
                    .replace(
                      "{completed}",
                      new Intl.NumberFormat(
                        locale === "ar" ? "ar-SA" : "en-US"
                      ).format(summary.setupProgress.completed)
                    )
                    .replace(
                      "{total}",
                      new Intl.NumberFormat(
                        locale === "ar" ? "ar-SA" : "en-US"
                      ).format(summary.setupProgress.total)
                    )
                : dictionary.dashboardUnavailable}
            </p>
          </div>
        </div>

        {summary.setupProgress.availability === "AVAILABLE" ? (
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span>{dictionary.profileCenterSetupTitle}</span>
              <span className="font-semibold tabular-nums">
                {new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US", {
                  style: "percent",
                  maximumFractionDigits: 0,
                }).format(summary.setupProgress.percentage / 100)}
              </span>
            </div>
            <Progress
              value={summary.setupProgress.percentage}
              className="h-1.5"
            />
          </div>
        ) : (
          <p className="text-xs text-[var(--marketplace-muted-foreground)]">
            {dictionary.dashboardWorkspaceUnavailableDescription}
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            nativeButton={false}
            render={<Link href={`/${locale}/dashboard/profile`} />}
            size="sm"
            className="h-8 rounded-[4px]"
          >
            {dictionary.dashboardOpenProfile}
          </Button>
          <Button
            nativeButton={false}
            render={<Link href={previewHref} />}
            size="sm"
            variant="outline"
            className="h-8 rounded-[4px]"
          >
            {dictionary.profileCenterPreviewProfile}
          </Button>
        </div>
        <div className="mt-auto border-t border-[var(--marketplace-border)] pt-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium">
                {dictionary.dashboardCredentialReadiness}
              </p>
              <p className="truncate text-xs text-[var(--marketplace-muted-foreground)]">
                {summary.credential.availability === "AVAILABLE"
                  ? credentialMethodLabel(dictionary, summary.credential.method)
                  : dictionary.dashboardUnavailable}
              </p>
            </div>
            <MetricAction
              href={`/${locale}/dashboard/settings/security`}
              label={dictionary.dashboardOpenSecurity}
            />
          </div>
        </div>
      </CardContent>
    </DashboardPanelCard>
  )
}

export function AccountOverviewContent({
  locale,
  dictionary,
  summary,
}: Readonly<{
  locale: Locale
  dictionary: Dictionary
  summary: WorkspaceSummaryV1
}>) {
  const profileHref = `/${locale}/dashboard/profile`

  return (
    <div className="space-y-8 pb-8" data-dashboard-legacy-presentation="">
      <section
        className="grid gap-3 md:grid-cols-3 md:gap-4"
        aria-label={dictionary.dashboardReadinessTitle}
        data-dashboard-metric-grid=""
      >
        <div data-dashboard-profile-card="" className="min-w-0">
          <DashboardMetricCard
            label={dictionary.dashboardProfileCardLabel}
            value={
              <span className="text-base leading-6 font-medium">
                {setupCount(locale, dictionary, summary)}
              </span>
            }
          >
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span>{dictionary.profileCenterSetupTitle}</span>
                  <span className="font-semibold tabular-nums">
                    {summary.setupProgress.availability === "AVAILABLE"
                      ? new Intl.NumberFormat(
                          locale === "ar" ? "ar-SA" : "en-US",
                          { style: "percent", maximumFractionDigits: 0 }
                        ).format(summary.setupProgress.percentage / 100)
                      : "—"}
                  </span>
                </div>
                {summary.setupProgress.availability === "AVAILABLE" ? (
                  <Progress
                    value={summary.setupProgress.percentage}
                    className="h-1.5"
                  />
                ) : null}
              </div>
              <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                {summary.profile.completionState === "AVAILABLE"
                  ? dictionary.dashboardProfileReadyDescription
                  : summary.profile.completionState === "NEEDS_SETUP"
                    ? dictionary.dashboardProfileNeedsAttentionDescription
                    : dictionary.dashboardWorkspaceUnavailableDescription}
              </p>
              <MetricAction
                href={profileHref}
                label={
                  summary.profile.completionState === "NEEDS_SETUP"
                    ? dictionary.dashboardCompleteProfile
                    : dictionary.dashboardOpenProfile
                }
              />
            </div>
          </DashboardMetricCard>
        </div>
        <div data-dashboard-provider-card="" className="min-w-0">
          <ProviderDashboardCard
            locale={locale}
            dictionary={dictionary}
            summary={summary}
          />
        </div>
        <div data-dashboard-buyer-card="" className="min-w-0">
          <BuyerDashboardCard
            locale={locale}
            dictionary={dictionary}
            summary={summary}
          />
        </div>
      </section>

      <section className="grid items-stretch gap-3 lg:grid-cols-3 lg:gap-4">
        <ProfilePanel
          locale={locale}
          dictionary={dictionary}
          summary={summary}
        />

        <DashboardPanelCard data-dashboard-inbox="">
          <CardHeader className="pb-2">
            <CardTitle className="text-base" role="heading" aria-level={2}>
              {dictionary.dashboardInboxTitle}
            </CardTitle>
            <CardDescription className="text-xs">
              {dictionary.dashboardInboxDescription}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-end pt-0">
            <Button
              nativeButton={false}
              render={<Link href={`/${locale}/dashboard/messages`} />}
              variant="outline"
              className="marketplace-secondary-action h-auto min-h-12 justify-start rounded-[4px]"
            >
              <Mail aria-hidden="true" className="size-4" />
              {dictionary.dashboardOpenInbox}
            </Button>
          </CardContent>
        </DashboardPanelCard>

        <DashboardPanelCard data-dashboard-buyer-discovery="">
          <CardHeader className="pb-2">
            <CardTitle className="text-base" role="heading" aria-level={2}>
              {dictionary.dashboardDiscoverTitle}
            </CardTitle>
            <CardDescription className="text-xs">
              {dictionary.dashboardDiscoverDescription}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 pt-0">
            <Button
              nativeButton={false}
              render={<Link href={`/${locale}/shop`} />}
              variant="outline"
              className="marketplace-secondary-action h-auto min-h-12 justify-start rounded-[4px]"
            >
              <PackageSearch aria-hidden="true" className="size-4" />
              {dictionary.dashboardBrowseProducts}
            </Button>
            <Button
              nativeButton={false}
              render={<Link href={`/${locale}/services`} />}
              variant="outline"
              className="marketplace-secondary-action h-auto min-h-12 justify-start rounded-[4px]"
            >
              <BriefcaseBusiness aria-hidden="true" className="size-4" />
              {dictionary.dashboardBrowseServices}
            </Button>
          </CardContent>
        </DashboardPanelCard>
      </section>

      <DashboardPanelCard data-dashboard-recent-activity-unavailable="">
        <CardHeader className="pb-2">
          <CardTitle className="text-base" role="heading" aria-level={2}>
            {dictionary.dashboardRecentActivityTitle}
          </CardTitle>
          <CardDescription className="text-xs">
            {dictionary.dashboardRecentActivityDescription}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="flex items-start gap-3 rounded-lg border border-dashed border-[var(--marketplace-border)] px-4 py-4 text-sm">
            <Clock3
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-[var(--marketplace-muted-foreground)]"
            />
            <p className="text-[var(--marketplace-muted-foreground)]">
              {dictionary.dashboardRecentActivityUnavailable}
            </p>
          </div>
        </CardContent>
      </DashboardPanelCard>

      <DashboardPanelCard data-dashboard-needs-attention="">
        <CardHeader className="pb-2">
          <CardTitle className="text-base" role="heading" aria-level={2}>
            {dictionary.dashboardNeedsAttentionTitle}
          </CardTitle>
          <CardDescription className="text-xs">
            {dictionary.dashboardNeedsAttentionDescription}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {summary.setupProgress.availability === "UNAVAILABLE" ? (
            <div className="flex items-start gap-3 rounded-lg border border-[var(--marketplace-border)] p-3 text-sm">
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <p>{dictionary.dashboardWorkspaceUnavailableDescription}</p>
            </div>
          ) : summary.needsAttention.length === 0 ? (
            <div className="flex items-start gap-3 rounded-lg border border-[var(--marketplace-border)] p-3 text-sm">
              <CircleCheck
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              />
              <p>{dictionary.dashboardNoNeedsAttention}</p>
            </div>
          ) : (
            <ul>
              {summary.needsAttention.map((task, index) => {
                const copy = attentionCopy(
                  dictionary,
                  task.id,
                  summary.credential.method
                )
                const Icon = copy.icon
                return (
                  <li key={task.id}>
                    {index > 0 ? <Separator /> : null}
                    <div className="grid gap-3 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
                      <span className="flex size-9 items-center justify-center rounded-[6px] bg-[var(--marketplace-secondary)]">
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold">{copy.title}</h3>
                        <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                          {copy.description}
                        </p>
                      </div>
                      <Button
                        nativeButton={false}
                        render={<Link href={task.action.href} />}
                        variant="ghost"
                        className="min-h-11 justify-start sm:justify-center"
                      >
                        {copy.action}
                        <ArrowUpRight
                          aria-hidden="true"
                          className="size-4 rtl:-scale-x-100"
                        />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </DashboardPanelCard>
    </div>
  )
}
