"use client"

import Link from "next/link"
import * as React from "react"
import {
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  MapPin,
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react"

import { AccountUserText } from "@/components/jnbk/account/account-user-text"
import {
  ProviderActiveProfileEditor,
  ProviderActiveProfileUnavailable,
} from "@/components/jnbk/providers/profile/provider-active-profile-editor"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { JNBKEmptyState } from "@/components/jnbk/jnbk-empty-state"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import type { CredentialMethod } from "@/lib/account/credential-method"
import type { WorkspaceAttentionTaskIdV1 } from "@/lib/account/marketplace-workspace-summary"
import type { PrivateProfileResponseV1 } from "@/lib/db/repositories/profile-document"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import {
  profileIdentityAvatarClassName,
  profileIdentityAvatarFallbackIconClassName,
} from "@/lib/profile/profile-identity-avatar"
import {
  toProfileDisplayNameInputValue,
  toSafeProfileDisplayName,
} from "@/lib/profile/display-name"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import type { ProviderActiveProfileEditorCopy } from "@/lib/providers/profile/presentation"
import type { ProviderActiveProfilePresentationBootstrap } from "@/lib/providers/profile/presentation-bootstrap"
import type { ProviderActiveProfileEditorV1 } from "@/lib/providers/profile/private-projection"

type SaveState = "idle" | "saving" | "saved" | "error" | "conflict"

export type ProfileCenterAvailability =
  | "AVAILABLE"
  | "UNAVAILABLE"
  | "NOT_IMPLEMENTED"
  | "NOT_ACTIVATED"
  | "REQUIRES_CAPABILITY"
  | "NEEDS_SETUP"

export type ProfileCenterWorkspaceView = Readonly<{
  profileCompletionState: "AVAILABLE" | "NEEDS_SETUP" | "UNAVAILABLE"
  setupProgress:
    | Readonly<{
        availability: "AVAILABLE"
        completed: number
        total: number
        percentage: number
      }>
    | Readonly<{
        availability: "UNAVAILABLE"
        completed: null
        total: number
        percentage: null
      }>
  sellerAuthority: ProfileCenterAvailability
  providerAuthority: ProfileCenterAvailability
  needsAttention: readonly WorkspaceAttentionTaskIdV1[]
  credentialMethod: CredentialMethod
}>

export type AccountProfileViewV1 = Readonly<
  Pick<
    PrivateProfileResponseV1,
    "displayName" | "bio" | "avatarUrl" | "locale" | "version"
  >
>

export type AccountProfileCopy = Pick<
  Dictionary,
  | "accountProfileTitle"
  | "accountProfileDescription"
  | "accountProfileAvatar"
  | "accountProfileDisplayName"
  | "accountProfileBio"
  | "accountProfileLocale"
  | "accountProfileEmptyBio"
  | "accountProfileSave"
  | "accountProfileSaving"
  | "accountProfileSaved"
  | "accountProfileSaveError"
  | "accountProfileVersionConflict"
  | "dashboardSetupCompleteCount"
  | "dashboardUnavailable"
  | "dashboardStateActive"
  | "dashboardStateCandidate"
  | "dashboardStateNotSetUp"
  | "dashboardStatePolicyUnavailable"
  | "dashboardStateRestricted"
  | "dashboardStateComingLater"
  | "dashboardWorkspaceUnavailableDescription"
  | "dashboardProfileReadiness"
  | "dashboardProfileNeedsAttentionDescription"
  | "dashboardCredentialReadiness"
  | "dashboardBuyerAddressReadiness"
  | "dashboardAddressMissingDescription"
  | "dashboardNotificationReadiness"
  | "dashboardNotificationsMissingDescription"
  | "dashboardOpenProfile"
  | "dashboardOpenSecurity"
  | "dashboardOpenAddresses"
  | "dashboardOpenNotifications"
  | "dashboardNoNeedsAttention"
  | "navAccountAddresses"
  | "navAccountSecurity"
  | "navSettings"
  | "profileCenterAboutDescription"
  | "profileCenterAboutTitle"
  | "profileCenterComplete"
  | "profileCenterIncomplete"
  | "profileCenterProviderTitle"
  | "profileCenterProviderDisabledDescription"
  | "profileCenterProviderEnabledDescription"
  | "profileCenterProviderComingSoon"
  | "profileCenterProviderSetup"
  | "profileCenterProviderResume"
  | "profileCenterSellerDisabledDescription"
  | "profileCenterSellerEnabledDescription"
  | "profileCenterSetupDescription"
  | "profileCenterSetupTitle"
  | "profileCenterQuickLinksTitle"
  | "profileCenterPreviewProfile"
  | "profilePreviewDescription"
  | "profileCenterProfileDetailsTitle"
  | "profileCenterProfileVisibility"
  | "profileCenterMarketplaceProfilesTitle"
  | "profileCenterProvidingServices"
  | "profileCenterSellingProducts"
  | "profileCenterProviderTitle"
  | "profileCenterProviderEditorUnavailableTitle"
  | "profileCenterProviderEditorUnavailableDescription"
  | "retry"
  | "credentialMethodPassword"
  | "credentialMethodGoogle"
  | "credentialMethodApple"
  | "credentialMethodMicrosoft"
  | "credentialMethodPasskey"
  | "credentialMethodFederated"
  | "credentialMethodUnknown"
>

type ProfileApiResponse =
  | Readonly<{ data: PrivateProfileResponseV1 }>
  | Readonly<{ error: { code?: string } }>

function toAccountProfileView(
  profile: PrivateProfileResponseV1
): AccountProfileViewV1 {
  return Object.freeze({
    displayName: toProfileDisplayNameInputValue(profile.displayName),
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
    locale: profile.locale,
    version: profile.version,
  })
}

function credentialMethodLabel(
  dictionary: AccountProfileCopy,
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

function formatSetupCount(
  locale: Locale,
  template: string,
  completed: number,
  total: number
): string {
  const formatter = new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US")
  return template
    .replace("{completed}", formatter.format(completed))
    .replace("{total}", formatter.format(total))
}

function setupTaskCopy(
  dictionary: AccountProfileCopy,
  id: WorkspaceAttentionTaskIdV1,
  credentialMethod: CredentialMethod
): Readonly<{ title: string; description: string }> {
  const copies: Record<
    WorkspaceAttentionTaskIdV1,
    Readonly<{ title: string; description: string }>
  > = {
    COMPLETE_PROFILE: {
      title: dictionary.dashboardProfileReadiness,
      description: dictionary.dashboardProfileNeedsAttentionDescription,
    },
    REVIEW_CREDENTIAL: {
      title: dictionary.dashboardCredentialReadiness,
      description: credentialMethodLabel(dictionary, credentialMethod),
    },
    ADD_BUYER_ADDRESS: {
      title: dictionary.dashboardBuyerAddressReadiness,
      description: dictionary.dashboardAddressMissingDescription,
    },
    SET_NOTIFICATION_PREFERENCES: {
      title: dictionary.dashboardNotificationReadiness,
      description: dictionary.dashboardNotificationsMissingDescription,
    },
  }
  return copies[id]
}

function setupTaskAction(
  dictionary: AccountProfileCopy,
  id: WorkspaceAttentionTaskIdV1
): string {
  const actions: Record<WorkspaceAttentionTaskIdV1, string> = {
    COMPLETE_PROFILE: dictionary.dashboardOpenProfile,
    REVIEW_CREDENTIAL: dictionary.dashboardOpenSecurity,
    ADD_BUYER_ADDRESS: dictionary.dashboardOpenAddresses,
    SET_NOTIFICATION_PREFERENCES: dictionary.dashboardOpenNotifications,
  }
  return actions[id]
}

function setupTaskHref(
  locale: Locale,
  id: WorkspaceAttentionTaskIdV1
): string {
  const base = `/${locale}/dashboard`
  const hrefs: Record<WorkspaceAttentionTaskIdV1, string> = {
    COMPLETE_PROFILE: `${base}/profile`,
    REVIEW_CREDENTIAL: `${base}/settings/security`,
    ADD_BUYER_ADDRESS: `${base}/settings/addresses`,
    SET_NOTIFICATION_PREFERENCES: `${base}/settings/notifications`,
  }
  return hrefs[id]
}

export function AccountProfileContent({
  locale = "en",
  dictionary,
  profile: initialProfile,
  workspace,
  activeProviderEditor = null,
  activeProviderBootstrap = null,
  providerEditorCopy = null,
}: Readonly<{
  locale?: Locale
  dictionary: AccountProfileCopy
  profile: AccountProfileViewV1 | null
  workspace?: ProfileCenterWorkspaceView
  activeProviderEditor?: ProviderActiveProfileEditorV1 | null
  activeProviderBootstrap?: ProviderActiveProfilePresentationBootstrap | null
  providerEditorCopy?: ProviderActiveProfileEditorCopy | null
}>) {
  const [profile, setProfile] = React.useState<AccountProfileViewV1 | null>(() =>
    initialProfile
      ? Object.freeze({
          ...initialProfile,
          displayName: toProfileDisplayNameInputValue(initialProfile.displayName),
        })
      : null
  )
  const [displayName, setDisplayName] = React.useState(
    toProfileDisplayNameInputValue(initialProfile?.displayName)
  )
  const [bio, setBio] = React.useState(initialProfile?.bio ?? "")
  const [saveState, setSaveState] = React.useState<SaveState>("idle")

  if (!profile) {
    return (
      <JNBKEmptyState
        title={dictionary.accountProfileTitle}
        description={dictionary.accountProfileDescription}
      />
    )
  }

  const currentProfile = profile
  const workspaceView =
    workspace ??
    Object.freeze({
      profileCompletionState: "UNAVAILABLE" as const,
      setupProgress: Object.freeze({
        availability: "UNAVAILABLE" as const,
        completed: null,
        total: 4,
        percentage: null,
      }),
      sellerAuthority: "NOT_ACTIVATED" as const,
      providerAuthority: "NOT_ACTIVATED" as const,
      needsAttention: Object.freeze([]),
      credentialMethod: "unknown" as const,
    })
  const profileComplete = workspaceView.profileCompletionState === "AVAILABLE"
  const previewHref = `/${locale}/profile/preview`
  const base = `/${locale}/dashboard`
  const formId = "account-profile-form"

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaveState("saving")

    try {
      const csrfHeader = await getBrowserMutationCsrfHeader()
      const response = await fetch("/api/v1/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...csrfHeader },
        body: JSON.stringify({
          expectedVersion: currentProfile.version,
          displayName,
          bio,
        }),
      })
      const payload = (await response.json()) as ProfileApiResponse

      if (!response.ok || !("data" in payload)) {
        setSaveState(response.status === 409 ? "conflict" : "error")
        return
      }

      const updatedProfile = toAccountProfileView(payload.data)
      setProfile(updatedProfile)
      setDisplayName(updatedProfile.displayName)
      setBio(updatedProfile.bio)
      setSaveState("saved")
    } catch {
      setSaveState("error")
    }
  }

  const statusCopy: Partial<Record<SaveState, string>> = {
    saving: dictionary.accountProfileSaving,
    saved: dictionary.accountProfileSaved,
    error: dictionary.accountProfileSaveError,
    conflict: dictionary.accountProfileVersionConflict,
  }
  const statusMessage = statusCopy[saveState]
  const StatusIcon = saveState === "saved" ? CircleCheck : CircleAlert
  const isDirty =
    displayName !== currentProfile.displayName || bio !== currentProfile.bio
  const presentedDisplayName =
    toSafeProfileDisplayName(displayName) ??
    toSafeProfileDisplayName(currentProfile.displayName) ??
    dictionary.profileCenterIncomplete
  const saveDisabled =
    saveState === "saving" ||
    !toSafeProfileDisplayName(displayName) ||
    !isDirty

  return (
    <div
      className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]"
      data-profile-editor-legacy-presentation=""
    >
      <div className="min-w-0 space-y-8">
        <header className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar
              className={profileIdentityAvatarClassName}
              data-profile-header-avatar=""
            >
              {profile.avatarUrl ? (
                <AvatarImage src={profile.avatarUrl} alt={presentedDisplayName} />
              ) : null}
              <AvatarFallback>
                <UserRound
                  aria-hidden="true"
                  className={profileIdentityAvatarFallbackIconClassName}
                />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-[var(--marketplace-muted-foreground)] uppercase">
                {dictionary.accountProfileTitle}
              </p>
              <h1 className="mt-1 truncate text-3xl font-semibold tracking-tight">
                <AccountUserText>{presentedDisplayName}</AccountUserText>
              </h1>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[var(--marketplace-muted-foreground)]">
                <Badge
                  variant={profileComplete ? "default" : "secondary"}
                  className="font-normal"
                >
                  {profileComplete
                    ? dictionary.profileCenterComplete
                    : dictionary.profileCenterIncomplete}
                </Badge>
                <span>{profile.locale}</span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
            {isDirty ? (
              <Button
                type="button"
                variant="outline"
                disabled
                aria-describedby="profile-preview-dirty-guidance"
                className="marketplace-secondary-action min-h-11 rounded-[4px]"
              >
                {dictionary.profileCenterPreviewProfile}
              </Button>
            ) : (
              <Button
                nativeButton={false}
                render={<Link href={previewHref} />}
                variant="outline"
                className="marketplace-secondary-action min-h-11 rounded-[4px]"
              >
                {dictionary.profileCenterPreviewProfile}
              </Button>
            )}
            {isDirty ? (
              <p
                id="profile-preview-dirty-guidance"
                className="max-w-72 text-xs text-[var(--marketplace-muted-foreground)]"
                data-profile-preview-dirty-guidance=""
              >
                {dictionary.profilePreviewDescription}
              </p>
            ) : null}
          </div>
        </header>

        <WorkspaceCard className="overflow-hidden" data-profile-about-editor="">
          <CardHeader className="border-b border-[var(--marketplace-border)]">
            <CardTitle className="text-base" role="heading" aria-level={2}>
              {dictionary.profileCenterAboutTitle}
            </CardTitle>
            <CardDescription>
              {dictionary.profileCenterAboutDescription}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-1">
            <form id={formId} className="space-y-7" onSubmit={handleSubmit}>
              <div className="grid gap-2">
                <Label htmlFor="profile-display-name">
                  {dictionary.accountProfileDisplayName}
                </Label>
                <Input
                  id="profile-display-name"
                  dir="auto"
                  value={displayName}
                  maxLength={80}
                  required
                  onChange={(event) => {
                    setDisplayName(event.target.value)
                    setSaveState("idle")
                  }}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="profile-bio">{dictionary.accountProfileBio}</Label>
                <Textarea
                  id="profile-bio"
                  dir="auto"
                  value={bio}
                  maxLength={500}
                  rows={8}
                  onChange={(event) => {
                    setBio(event.target.value)
                    setSaveState("idle")
                  }}
                />
              </div>

              <div className="grid gap-1 border-t border-[var(--marketplace-border)] pt-6">
                <h3 className="text-sm font-medium">
                  {dictionary.profileCenterProfileDetailsTitle}
                </h3>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-1">
                    <span className="text-xs text-[var(--marketplace-muted-foreground)]">
                      {dictionary.accountProfileLocale}
                    </span>
                    <span className="text-sm">{profile.locale}</span>
                  </div>
                </div>
              </div>

              {statusMessage ? (
                <Alert
                  variant={
                    saveState === "error" || saveState === "conflict"
                      ? "destructive"
                      : "default"
                  }
                  aria-live="polite"
                >
                  <StatusIcon aria-hidden="true" />
                  <AlertTitle>{statusMessage}</AlertTitle>
                  {saveState === "conflict" ? (
                    <AlertDescription>
                      {dictionary.accountProfileVersionConflict}
                    </AlertDescription>
                  ) : null}
                </Alert>
              ) : null}
            </form>
          </CardContent>
        </WorkspaceCard>

        {workspaceView.providerAuthority === "AVAILABLE" &&
        activeProviderEditor &&
        activeProviderBootstrap &&
        providerEditorCopy ? (
          <WorkspaceCard
            className="overflow-hidden"
            data-profile-active-provider-editor=""
          >
            <CardHeader className="border-b border-[var(--marketplace-border)]">
              <CardTitle className="text-base" role="heading" aria-level={2}>
                {dictionary.profileCenterProviderTitle}
              </CardTitle>
              <CardDescription>
                {dictionary.profileCenterProviderEnabledDescription}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <ProviderActiveProfileEditor
                locale={locale}
                dictionary={providerEditorCopy}
                bootstrap={activeProviderBootstrap}
                initialEditor={activeProviderEditor}
              />
            </CardContent>
          </WorkspaceCard>
        ) : workspaceView.providerAuthority === "AVAILABLE" ? (
          <WorkspaceCard
            className="overflow-hidden"
            data-profile-active-provider-unavailable=""
          >
            <CardHeader className="border-b border-[var(--marketplace-border)]">
              <CardTitle className="text-base" role="heading" aria-level={2}>
                {dictionary.profileCenterProviderTitle}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6">
              <ProviderActiveProfileUnavailable dictionary={dictionary} />
            </CardContent>
          </WorkspaceCard>
        ) : (
          <WorkspaceCard
            className="overflow-hidden"
            data-profile-marketplace-provider=""
          >
            <CardHeader className="border-b border-[var(--marketplace-border)]">
              <CardTitle className="text-base" role="heading" aria-level={2}>
                {dictionary.profileCenterMarketplaceProfilesTitle}
              </CardTitle>
              <CardDescription>
                {dictionary.profileCenterProvidingServices}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-6">
              <div className="space-y-2">
                <h3 className="text-sm font-medium">
                  {dictionary.profileCenterProviderTitle}
                </h3>
                <p className="text-sm text-[var(--marketplace-muted-foreground)]">
                  {dictionary.profileCenterProviderDisabledDescription}
                </p>
              </div>
              {workspaceView.providerAuthority === "NEEDS_SETUP" ||
              workspaceView.providerAuthority === "NOT_ACTIVATED" ? (
                <Button
                  nativeButton={false}
                  render={
                    <Link
                      href={`/${locale}/dashboard/services/provider/onboarding`}
                    />
                  }
                  variant="outline"
                  className="marketplace-secondary-action min-h-11 rounded-[4px]"
                >
                  {workspaceView.providerAuthority === "NEEDS_SETUP"
                    ? dictionary.profileCenterProviderResume
                    : dictionary.profileCenterProviderSetup}
                </Button>
              ) : workspaceView.providerAuthority === "NOT_IMPLEMENTED" ||
                workspaceView.providerAuthority === "REQUIRES_CAPABILITY" ? (
                <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                  {dictionary.profileCenterProviderComingSoon}
                </p>
              ) : null}
            </CardContent>
          </WorkspaceCard>
        )}
      </div>

      <aside
        className="space-y-4 lg:sticky lg:top-16"
        aria-label={dictionary.profileCenterSetupTitle}
        data-profile-strength-rail=""
      >
        <Button
          type="submit"
          form={formId}
          size="lg"
          className="marketplace-primary-action min-h-11 w-full rounded-[4px]"
          disabled={saveDisabled}
        >
          {saveState === "saving"
            ? dictionary.accountProfileSaving
            : dictionary.accountProfileSave}
        </Button>

        <WorkspaceCard>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm" role="heading" aria-level={2}>
              {dictionary.profileCenterSetupTitle}
            </CardTitle>
            <CardDescription className="text-xs">
              {dictionary.profileCenterSetupDescription}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 pt-0">
            {workspaceView.setupProgress.availability === "AVAILABLE" ? (
              <>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {formatSetupCount(
                      locale,
                      dictionary.dashboardSetupCompleteCount,
                      workspaceView.setupProgress.completed,
                      workspaceView.setupProgress.total
                    )}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {new Intl.NumberFormat(locale === "ar" ? "ar-SA" : "en-US", {
                      style: "percent",
                      maximumFractionDigits: 0,
                    }).format(workspaceView.setupProgress.percentage / 100)}
                  </span>
                </div>
                <Progress value={workspaceView.setupProgress.percentage} />
              </>
            ) : (
              <div className="grid gap-2">
                <Badge variant="destructive" className="w-fit">
                  {dictionary.dashboardUnavailable}
                </Badge>
                <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                  {dictionary.dashboardWorkspaceUnavailableDescription}
                </p>
              </div>
            )}

            {workspaceView.setupProgress.availability === "AVAILABLE" ? (
              workspaceView.needsAttention.length === 0 ? (
                <div className="flex items-start gap-2 text-xs text-[var(--marketplace-muted-foreground)]">
                  <CircleCheck
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  />
                  <span>{dictionary.dashboardNoNeedsAttention}</span>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--marketplace-border)]">
                  {workspaceView.needsAttention.map((taskId) => {
                    const copy = setupTaskCopy(
                      dictionary,
                      taskId,
                      workspaceView.credentialMethod
                    )
                    const complete =
                      taskId === "COMPLETE_PROFILE" && profileComplete
                    return (
                      <li
                        key={taskId}
                        className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        {complete ? (
                          <CircleCheck
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                          />
                        ) : (
                          <CircleAlert
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0 text-[var(--marketplace-muted-foreground)]"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{copy.title}</p>
                          <p className="text-xs text-[var(--marketplace-muted-foreground)]">
                            {copy.description}
                          </p>
                          {!complete && taskId !== "COMPLETE_PROFILE" ? (
                            <Button
                              nativeButton={false}
                              render={<Link href={setupTaskHref(locale, taskId)} />}
                              variant="link"
                              className="mt-1 h-auto px-0 text-xs"
                            >
                              {setupTaskAction(dictionary, taskId)}
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )
            ) : null}
          </CardContent>
        </WorkspaceCard>

        <WorkspaceCard>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm" role="heading" aria-level={2}>
              {dictionary.profileCenterQuickLinksTitle}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="divide-y divide-[var(--marketplace-border)]">
              {(
                [
                  [
                    dictionary.navAccountSecurity,
                    `${base}/settings/security`,
                    ShieldCheck,
                  ],
                  [
                    dictionary.navAccountAddresses,
                    `${base}/settings/addresses`,
                    MapPin,
                  ],
                  [dictionary.navSettings, `${base}/settings`, Settings],
                ] as const satisfies ReadonlyArray<
                  readonly [string, string, typeof ShieldCheck]
                >
              ).map(([label, href, Icon]) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm transition-colors hover:text-[var(--marketplace-foreground)]"
                  >
                    <span className="flex items-center gap-2">
                      <Icon
                        aria-hidden="true"
                        className="size-4 text-[var(--marketplace-muted-foreground)]"
                      />
                      {label}
                    </span>
                    <ArrowUpRight
                      aria-hidden="true"
                      className="size-4 text-[var(--marketplace-muted-foreground)] rtl:-scale-x-100"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </WorkspaceCard>
      </aside>
    </div>
  )
}
