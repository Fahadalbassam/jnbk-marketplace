"use client"

import * as React from "react"
import { CircleAlert, CircleCheck } from "lucide-react"

import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { JNBKEmptyState } from "@/components/jnbk/jnbk-empty-state"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { CardContent } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import type { NotificationPreferencesV1 } from "@/lib/db/repositories/notification-preferences-document"
import type { Dictionary } from "@/lib/i18n/dictionary"
import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"

type MutablePreferenceKey =
  | "inAppEnabled"
  | "transactionalEmailEnabled"
  | "shopOrderUpdatesEnabled"
  | "shopPaymentUpdatesEnabled"
  | "shopShippingUpdatesEnabled"
  | "shopRefundUpdatesEnabled"
  | "shopSettlementUpdatesEnabled"
  | "servicesInquiryEnabled"
  | "servicesMessageEnabled"
  | "marketingEnabled"

type SaveState = "idle" | "saving" | "saved" | "error" | "conflict"

export type AccountNotificationsCopy = Pick<
  Dictionary,
  | "accountNotificationsTitle"
  | "accountNotificationsDescription"
  | "accountNotificationsInApp"
  | "accountNotificationsTransactionalEmail"
  | "accountNotificationsSecurityAlerts"
  | "accountNotificationsShopOrders"
  | "accountNotificationsShopPayments"
  | "accountNotificationsShopShipping"
  | "accountNotificationsShopRefunds"
  | "accountNotificationsShopSettlement"
  | "accountNotificationsServicesInquiry"
  | "accountNotificationsServicesMessages"
  | "accountNotificationsMarketing"
  | "accountNotificationsGeneralGroup"
  | "accountNotificationsShopGroup"
  | "accountNotificationsServicesGroup"
  | "accountNotificationsOptionalGroup"
  | "accountNotificationsSecurityRequired"
  | "accountNotificationsSaving"
  | "accountNotificationsSaved"
  | "accountNotificationsSaveError"
  | "accountNotificationsVersionConflict"
>

type NotificationApiResponse =
  | Readonly<{ data: NotificationPreferencesV1 }>
  | Readonly<{ error: { code?: string } }>

type PreferenceRow = Readonly<{
  key: MutablePreferenceKey | "securityAlertsEnabled"
  label: string
  required?: boolean
}>

function PreferenceSwitchRow({
  row,
  preferences,
  disabled,
  onChange,
  requiredDescription,
}: {
  row: PreferenceRow
  preferences: NotificationPreferencesV1
  disabled: boolean
  onChange: (key: MutablePreferenceKey, checked: boolean) => void
  requiredDescription: string
}) {
  const id = `notification-${row.key}`
  const isRequired = row.required === true

  return (
    <div className="flex min-h-14 items-center justify-between gap-4 border-b border-[var(--marketplace-border)] py-3 last:border-b-0">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {row.label}
        </Label>
        {isRequired ? (
          <p className="mt-1 text-xs text-[var(--marketplace-muted-foreground)]">
            {requiredDescription}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={preferences[row.key]}
        disabled={disabled || isRequired}
        aria-label={row.label}
        onCheckedChange={(checked) => {
          if (row.key !== "securityAlertsEnabled") {
            onChange(row.key, checked)
          }
        }}
      />
    </div>
  )
}

export function AccountNotificationsContent({
  dictionary,
  preferences: initialPreferences,
}: {
  dictionary: AccountNotificationsCopy
  preferences: NotificationPreferencesV1 | null
}) {
  const [preferences, setPreferences] = React.useState(initialPreferences)
  const [saveState, setSaveState] = React.useState<SaveState>("idle")

  if (!preferences) {
    return (
      <JNBKEmptyState
        title={dictionary.accountNotificationsTitle}
        description={dictionary.accountNotificationsDescription}
      />
    )
  }

  const currentPreferences = preferences

  const groups: ReadonlyArray<
    Readonly<{ label: string; rows: readonly PreferenceRow[] }>
  > = [
    {
      label: dictionary.accountNotificationsGeneralGroup,
      rows: [
        {
          key: "inAppEnabled",
          label: dictionary.accountNotificationsInApp,
        },
        {
          key: "transactionalEmailEnabled",
          label: dictionary.accountNotificationsTransactionalEmail,
        },
        {
          key: "securityAlertsEnabled",
          label: dictionary.accountNotificationsSecurityAlerts,
          required: true,
        },
      ],
    },
    {
      label: dictionary.accountNotificationsShopGroup,
      rows: [
        {
          key: "shopOrderUpdatesEnabled",
          label: dictionary.accountNotificationsShopOrders,
        },
        {
          key: "shopPaymentUpdatesEnabled",
          label: dictionary.accountNotificationsShopPayments,
        },
        {
          key: "shopShippingUpdatesEnabled",
          label: dictionary.accountNotificationsShopShipping,
        },
        {
          key: "shopRefundUpdatesEnabled",
          label: dictionary.accountNotificationsShopRefunds,
        },
        {
          key: "shopSettlementUpdatesEnabled",
          label: dictionary.accountNotificationsShopSettlement,
        },
      ],
    },
    {
      label: dictionary.accountNotificationsServicesGroup,
      rows: [
        {
          key: "servicesInquiryEnabled",
          label: dictionary.accountNotificationsServicesInquiry,
        },
        {
          key: "servicesMessageEnabled",
          label: dictionary.accountNotificationsServicesMessages,
        },
      ],
    },
    {
      label: dictionary.accountNotificationsOptionalGroup,
      rows: [
        {
          key: "marketingEnabled",
          label: dictionary.accountNotificationsMarketing,
        },
      ],
    },
  ]

  async function updatePreference(key: MutablePreferenceKey, checked: boolean) {
    setSaveState("saving")

    try {
      const csrfHeader = await getBrowserMutationCsrfHeader()
      const response = await fetch("/api/v1/account/notification-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...csrfHeader },
        body: JSON.stringify({
          expectedVersion: currentPreferences.version,
          [key]: checked,
        }),
      })
      const payload = (await response.json()) as NotificationApiResponse

      if (!response.ok || !("data" in payload)) {
        setSaveState(response.status === 409 ? "conflict" : "error")
        return
      }

      setPreferences(payload.data)
      setSaveState("saved")
    } catch {
      setSaveState("error")
    }
  }

  const statusCopy: Partial<Record<SaveState, string>> = {
    saving: dictionary.accountNotificationsSaving,
    saved: dictionary.accountNotificationsSaved,
    error: dictionary.accountNotificationsSaveError,
    conflict: dictionary.accountNotificationsVersionConflict,
  }
  const statusMessage = statusCopy[saveState]
  const StatusIcon = saveState === "saved" ? CircleCheck : CircleAlert

  return (
    <div className="grid gap-4">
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
              {dictionary.accountNotificationsVersionConflict}
            </AlertDescription>
          ) : null}
        </Alert>
      ) : null}

      <WorkspaceCard>
        <CardContent className="grid gap-6">
          {groups.map((group) => (
            <section key={group.label}>
              <h2 className="border-b border-[var(--marketplace-border)] pb-2 text-xs font-semibold tracking-wider text-[var(--marketplace-muted-foreground)] uppercase">
                {group.label}
              </h2>
              {group.rows.map((row) => (
                <PreferenceSwitchRow
                  key={row.key}
                  row={row}
                  preferences={preferences}
                  disabled={saveState === "saving"}
                  onChange={(key, checked) => {
                    void updatePreference(key, checked)
                  }}
                  requiredDescription={
                    dictionary.accountNotificationsSecurityRequired
                  }
                />
              ))}
            </section>
          ))}
        </CardContent>
      </WorkspaceCard>
    </div>
  )
}
