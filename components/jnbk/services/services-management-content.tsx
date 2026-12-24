"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { WorkspaceDataTable } from "@/components/jnbk/dashboard/workspace-data-table"
import { JNBKPageHeader } from "@/components/jnbk/jnbk-page-header"
import {
  draftStateLabel,
  readinessStateLabel,
  visibilityStateLabel,
  type ServiceStateCopy,
} from "@/components/jnbk/services/service-state-copy"
import {
  createServiceDraft,
  generateIdempotencyKey,
  listServiceDrafts,
  SERVICE_DRAFT_STATES,
  type ServiceGigOwnerDraftSummaryDto,
  type ServiceOwnerListState,
} from "@/components/jnbk/services/services-api-client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { ServicesManagementCopy } from "@/components/jnbk/services/services-management-copy"

type LoadState =
  | { status: "loading" }
  | { status: "error"; unauthorized: boolean }
  | { status: "ready"; items: readonly ServiceGigOwnerDraftSummaryDto[] }

/**
 * Bucket-specific empty copy. Each bucket is a real server query, so an empty
 * result is a fact about the account, not a missing feature.
 */
function emptyTitleFor(
  state: ServiceOwnerListState,
  copy: ServicesManagementCopy
): string {
  switch (state) {
    case "SUBMITTED":
      return copy.servicesProviderGigsEmptySubmitted
    case "REJECTED":
      return copy.servicesProviderGigsEmptyRejected
    case "ARCHIVED":
      return copy.servicesProviderGigsEmptyArchived
    default:
      return copy.servicesProviderGigsEmpty
  }
}

export function ServicesManagementContent({
  locale,
  copy,
  stateCopy,
  activeState,
  categoryLabels,
}: {
  locale: string
  copy: ServicesManagementCopy
  stateCopy: ServiceStateCopy
  activeState: ServiceOwnerListState
  categoryLabels: Readonly<Record<string, string>>
}) {
  const router = useRouter()
  const [state, setState] = useState<LoadState>({ status: "loading" })
  const [creating, setCreating] = useState(false)
  const requestedState = useRef<ServiceOwnerListState | null>(null)

  useEffect(() => {
    if (requestedState.current === activeState) return
    requestedState.current = activeState
    setState({ status: "loading" })

    void listServiceDrafts(activeState).then((result) => {
      if (result.ok) {
        setState({ status: "ready", items: result.items })
        return
      }
      // A denial means this account is not a provider yet, which is a
      // different fact from a transient failure and must not be reported as
      // one the provider can retry away.
      const unauthorized = result.code === "AUTHORIZATION_DENIED"
      setState({ status: "error", unauthorized })
      toast.error(
        unauthorized
          ? copy.servicesProviderGigsAuthError
          : copy.servicesProviderGigsLoadError
      )
    })
  }, [
    activeState,
    copy.servicesProviderGigsAuthError,
    copy.servicesProviderGigsLoadError,
  ])

  async function handleCreate() {
    if (creating) return
    setCreating(true)
    const result = await createServiceDraft(
      generateIdempotencyKey(),
      locale === "ar" ? "ar" : "en"
    )
    setCreating(false)
    if (result.ok) {
      router.push(
        `/${locale}/dashboard/services/provider/gigs/${result.serviceId}`
      )
      return
    }
    toast.error(
      result.code === "AUTHORIZATION_DENIED"
        ? copy.servicesProviderGigsAuthError
        : copy.servicesProviderGigsCreateError
    )
  }

  const createButton = (
    <Button
      size="sm"
      onClick={handleCreate}
      disabled={creating}
      aria-busy={creating}
    >
      {creating
        ? copy.servicesProviderGigsCreating
        : copy.servicesProviderGigsCreateService}
    </Button>
  )

  const basePath = `/${locale}/dashboard/services/provider/gigs`

  return (
    <div className="space-y-6">
      <JNBKPageHeader
        title={copy.servicesProviderGigsTitle}
        description={copy.servicesProviderGigsDescription}
        actions={createButton}
      />

      <WorkspaceDataTable<ServiceGigOwnerDraftSummaryDto>
        caption={copy.servicesProviderGigsCaption}
        rows={state.status === "ready" ? state.items : []}
        getRowKey={(row) => row.serviceId}
        isLoading={state.status === "loading"}
        error={state.status === "error" ? true : undefined}
        emptyAction={activeState === "DRAFT" ? createButton : undefined}
        labels={{
          loading: copy.servicesProviderGigsLoading,
          errorTitle:
            state.status === "error" && state.unauthorized
              ? copy.servicesProviderGigsAuthError
              : copy.servicesProviderGigsErrorTitle,
          errorDescription:
            state.status === "error" && state.unauthorized
              ? copy.servicesProviderGigsAuthErrorDescription
              : copy.servicesProviderGigsErrorDescription,
          emptyTitle: emptyTitleFor(activeState, copy),
          emptyDescription:
            activeState === "DRAFT"
              ? copy.servicesProviderGigsEmptyDescription
              : undefined,
          actions: copy.servicesProviderGigsActions,
        }}
        tabs={{
          activeValue: activeState,
          ariaLabel: copy.servicesProviderGigsTabsLabel,
          items: SERVICE_DRAFT_STATES.map((value) => ({
            value,
            label: draftStateLabel(stateCopy, value),
            href: `${basePath}?state=${value}`,
          })),
        }}
        columns={[
          {
            id: "title",
            header: copy.servicesProviderGigsColumnTitle,
            priority: "primary",
            mobile: "primary",
            renderCell: (row) => (
              <span className="font-medium" dir="auto">
                {row.title.trim() || copy.servicesProviderGigsUntitled}
              </span>
            ),
          },
          {
            id: "category",
            header: copy.servicesProviderGigsColumnCategory,
            priority: "secondary",
            mobile: "secondary",
            mobileLabel: copy.servicesProviderGigsColumnCategory,
            renderCell: (row) =>
              row.categoryKey === null
                ? copy.servicesProviderGigsNoCategory
                : (categoryLabels[row.categoryKey] ??
                  copy.servicesProviderGigsNoCategory),
          },
          {
            id: "readiness",
            header: copy.servicesProviderGigsColumnReadiness,
            priority: "secondary",
            mobile: "secondary",
            mobileLabel: copy.servicesProviderGigsColumnReadiness,
            renderCell: (row) => (
              <Badge variant="outline" className="font-normal">
                {readinessStateLabel(stateCopy, row.states.readinessState)}
              </Badge>
            ),
          },
          {
            id: "visibility",
            header: copy.servicesProviderGigsColumnVisibility,
            priority: "secondary",
            mobile: "secondary",
            mobileLabel: copy.servicesProviderGigsColumnVisibility,
            renderCell: (row) => (
              <Badge variant="secondary" className="font-normal">
                {visibilityStateLabel(stateCopy, row.states.visibilityState)}
              </Badge>
            ),
          },
          {
            id: "updated",
            header: copy.servicesProviderGigsColumnUpdated,
            priority: "tertiary",
            mobile: "secondary",
            mobileLabel: copy.servicesProviderGigsColumnUpdated,
            renderCell: (row) =>
              new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
                new Date(row.updatedAt)
              ),
          },
        ]}
        renderRowActions={(row) => (
          <Button
            nativeButton={false}
            render={<Link href={`${basePath}/${row.serviceId}`} />}
            size="sm"
            variant="outline"
          >
            {copy.servicesProviderGigsEditService}
          </Button>
        )}
      />
    </div>
  )
}
