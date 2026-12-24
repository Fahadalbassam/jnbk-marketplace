"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import {
  archiveServiceGig,
  generateIdempotencyKey,
  pauseServicePublication,
  resumeServicePublication,
  startServiceReplacement,
  submitServicePublication,
  type ServiceGigOwnerDraftDto,
} from "@/components/jnbk/services/services-api-client"
import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import type { ServiceLifecycleCopy } from "@/components/jnbk/services/service-lifecycle-copy"
import {
  visibilityStateLabel,
  type ServiceStateCopy,
} from "@/components/jnbk/services/service-state-copy"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

type PendingAction =
  "publish" | "pause" | "resume" | "replacement" | "archive" | null

function lifecycleErrorMessage(
  copy: ServiceLifecycleCopy,
  editorCopy: ServiceEditorCopy,
  code: string
): string {
  switch (code) {
    case "VERSION_CONFLICT":
      return editorCopy.servicesEditorVersionConflict
    case "VALIDATION_FAILED":
      return editorCopy.servicesEditorValidationError
    case "FEATURE_UNAVAILABLE":
      return copy.servicesLifecycleFeatureUnavailable
    case "SETTLEMENT_BENEFICIARY_REQUIRED":
      return copy.servicesLifecycleBeneficiaryRequired
    case "PROVIDER_LIMIT_REACHED":
      return copy.servicesLifecycleProviderLimit
    case "RESOURCE_STATE_INVALID":
      return copy.servicesLifecycleStateConflict
    case "WRITE_OUTCOME_UNCERTAIN":
      return copy.servicesLifecycleUncertainOutcome
    default:
      return copy.servicesLifecycleCommandError
  }
}

export function ServiceLifecyclePanel({
  draft,
  copy,
  editorCopy,
  stateCopy,
  onReload,
}: {
  draft: ServiceGigOwnerDraftDto
  copy: ServiceLifecycleCopy
  editorCopy: ServiceEditorCopy
  stateCopy: ServiceStateCopy
  onReload: () => void
}) {
  const [pending, setPending] = useState<PendingAction>(null)
  const [busy, setBusy] = useState(false)
  const commandKeys = useRef(
    new Map<
      Exclude<PendingAction, null>,
      Readonly<{ version: number; key: string }>
    >()
  )

  useEffect(() => {
    for (const [action, attempt] of commandKeys.current) {
      if (attempt.version !== draft.version) commandKeys.current.delete(action)
    }
  }, [draft.version])

  const visibility = draft.states.visibilityState
  const isReplacementDraft =
    draft.states.draftState === "DRAFT" &&
    (visibility === "ACTIVE" || visibility === "PAUSED")
  const canPublish =
    draft.states.readinessState === "READY" &&
    (visibility === "UNPUBLISHED" || isReplacementDraft) &&
    draft.states.draftState !== "ARCHIVED"
  const canPause = visibility === "ACTIVE"
  const canResume = visibility === "PAUSED"
  const canStartReplacement =
    (visibility === "ACTIVE" || visibility === "PAUSED") &&
    draft.states.draftState !== "DRAFT"
  const canArchive =
    visibility === "ACTIVE" ||
    visibility === "PAUSED" ||
    draft.states.draftState === "REJECTED"

  async function runCommand(action: PendingAction) {
    if (!action || busy) return
    setBusy(true)
    const expectedVersion = draft.version
    const previousAttempt = commandKeys.current.get(action)
    const idempotencyKey =
      previousAttempt?.version === expectedVersion
        ? previousAttempt.key
        : generateIdempotencyKey()
    commandKeys.current.set(action, {
      version: expectedVersion,
      key: idempotencyKey,
    })
    let ok = false

    if (action === "publish") {
      const result = await submitServicePublication(
        draft.serviceId,
        idempotencyKey,
        expectedVersion
      )
      if (result.ok) {
        toast.success(copy.servicesLifecyclePublishSuccess)
        ok = true
      } else {
        toast.error(lifecycleErrorMessage(copy, editorCopy, result.code))
        if (
          result.code === "VERSION_CONFLICT" ||
          result.code === "RESOURCE_STATE_INVALID" ||
          result.code === "WRITE_OUTCOME_UNCERTAIN" ||
          result.code === "IDEMPOTENCY_OPERATION_IN_PROGRESS" ||
          result.code === "DEPENDENCY_UNAVAILABLE" ||
          result.code === "SERVICE_UNAVAILABLE" ||
          result.code === "FEATURE_UNAVAILABLE" ||
          result.code === "unknown"
        )
          onReload()
      }
    } else if (action === "pause") {
      const result = await pauseServicePublication(
        draft.serviceId,
        idempotencyKey,
        expectedVersion
      )
      if (result.ok) {
        toast.success(copy.servicesLifecyclePauseSuccess)
        ok = true
      } else {
        toast.error(lifecycleErrorMessage(copy, editorCopy, result.code))
        if (result.code !== "VALIDATION_FAILED") onReload()
      }
    } else if (action === "resume") {
      const result = await resumeServicePublication(
        draft.serviceId,
        idempotencyKey,
        expectedVersion
      )
      if (result.ok) {
        toast.success(copy.servicesLifecycleResumeSuccess)
        ok = true
      } else {
        toast.error(lifecycleErrorMessage(copy, editorCopy, result.code))
        if (result.code !== "VALIDATION_FAILED") onReload()
      }
    } else if (action === "replacement") {
      const result = await startServiceReplacement(
        draft.serviceId,
        idempotencyKey,
        expectedVersion
      )
      if (result.ok) {
        toast.success(copy.servicesLifecycleReplacementSuccess)
        ok = true
      } else {
        toast.error(lifecycleErrorMessage(copy, editorCopy, result.code))
        if (result.code !== "VALIDATION_FAILED") onReload()
      }
    } else if (action === "archive") {
      const result = await archiveServiceGig(
        draft.serviceId,
        idempotencyKey,
        expectedVersion,
        "owner-archive"
      )
      if (result.ok) {
        toast.success(copy.servicesLifecycleArchiveSuccess)
        ok = true
      } else {
        toast.error(lifecycleErrorMessage(copy, editorCopy, result.code))
        if (result.code !== "VALIDATION_FAILED") onReload()
      }
    }

    setBusy(false)
    setPending(null)
    if (ok) {
      commandKeys.current.delete(action)
      onReload()
    }
  }

  return (
    <div
      className="space-y-4 rounded-xl border border-[var(--marketplace-border)] bg-card p-4"
      data-service-lifecycle=""
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">
          {visibilityStateLabel(stateCopy, visibility)}
        </Badge>
        {draft.states.readinessState !== "READY" ? (
          <Badge variant="outline">{copy.servicesLifecycleNotReady}</Badge>
        ) : null}
      </div>

      <p className="text-sm text-muted-foreground">
        {copy.servicesLifecycleDescription}
      </p>

      <div className="flex flex-wrap gap-2">
        {canPublish ? (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            aria-busy={busy}
            onClick={() => setPending("publish")}
          >
            {copy.servicesLifecyclePublish}
          </Button>
        ) : null}
        {canPause ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setPending("pause")}
          >
            {copy.servicesLifecyclePause}
          </Button>
        ) : null}
        {canResume ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setPending("resume")}
          >
            {copy.servicesLifecycleResume}
          </Button>
        ) : null}
        {canStartReplacement ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setPending("replacement")}
          >
            {copy.servicesLifecycleStartReplacement}
          </Button>
        ) : null}
        {canArchive ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => setPending("archive")}
          >
            {copy.servicesLifecycleArchive}
          </Button>
        ) : null}
      </div>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending === "publish"
                ? copy.servicesLifecyclePublishConfirmTitle
                : pending === "pause"
                  ? copy.servicesLifecyclePauseConfirmTitle
                  : pending === "resume"
                    ? copy.servicesLifecycleResumeConfirmTitle
                    : pending === "replacement"
                      ? copy.servicesLifecycleReplacementConfirmTitle
                      : copy.servicesLifecycleArchiveConfirmTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending === "publish"
                ? copy.servicesLifecyclePublishConfirmDescription
                : pending === "pause"
                  ? copy.servicesLifecyclePauseConfirmDescription
                  : pending === "resume"
                    ? copy.servicesLifecycleResumeConfirmDescription
                    : pending === "replacement"
                      ? copy.servicesLifecycleReplacementConfirmDescription
                      : copy.servicesLifecycleArchiveConfirmDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>
              {editorCopy.servicesEditorDiscardCancel}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault()
                void runCommand(pending)
              }}
            >
              {busy
                ? editorCopy.servicesEditorSaving
                : copy.servicesLifecycleConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
