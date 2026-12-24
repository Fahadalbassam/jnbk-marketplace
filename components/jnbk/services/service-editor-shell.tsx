"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CheckIcon } from "lucide-react"
import { toast } from "sonner"

import { JNBKPageHeader } from "@/components/jnbk/jnbk-page-header"
import {
  evaluateStepCompletion,
  firstIncompleteStep,
} from "@/components/jnbk/services/editor/draft-completeness"
import {
  SERVICE_EDITOR_STEPS,
  serviceEditorStepLabel,
  type ServiceEditorCopy,
  type ServiceEditorStep,
} from "@/components/jnbk/services/service-editor-copy"
import type { ServiceLifecycleCopy } from "@/components/jnbk/services/service-lifecycle-copy"
import type { ServiceStateCopy } from "@/components/jnbk/services/service-state-copy"
import { AddOnsStep } from "@/components/jnbk/services/steps/add-ons-step"
import { DescriptionStep } from "@/components/jnbk/services/steps/description-step"
import { OverviewStep } from "@/components/jnbk/services/steps/overview-step"
import { ReviewStep } from "@/components/jnbk/services/steps/review-step"
import { ScopePricingStep } from "@/components/jnbk/services/steps/scope-pricing-step"
import { ServiceLifecyclePanel } from "@/components/jnbk/services/service-lifecycle-panel"
import {
  generateIdempotencyKey,
  getAuthoringCategorySpec,
  getServiceDraft,
  updateServiceDraft,
  type ServiceGigDraftContent,
  type ServiceGigOwnerDraftDto,
} from "@/components/jnbk/services/services-api-client"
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
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import type {
  ServiceAuthoringCatalog,
  ServiceAuthoringCategorySpec,
} from "@/lib/services/gigs/authoring-catalog-types"

type EditorLoadState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error" }
  | { status: "ready"; draft: ServiceGigOwnerDraftDto }

type PendingNavigation =
  { kind: "step"; step: ServiceEditorStep } | { kind: "exit" }

function VersionConflictBanner({
  message,
  reloadLabel,
  onReload,
}: {
  message: string
  reloadLabel: string
  onReload: () => void
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-destructive">{message}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onReload}
        className="shrink-0"
      >
        {reloadLabel}
      </Button>
    </div>
  )
}

function StepRail({
  current,
  completion,
  copy,
  onSelect,
}: {
  current: ServiceEditorStep
  completion: Readonly<Record<ServiceEditorStep, string>>
  copy: ServiceEditorCopy
  onSelect: (step: ServiceEditorStep) => void
}) {
  return (
    <nav aria-label={copy.servicesEditorStepsLabel}>
      <ol className="flex flex-wrap gap-2 [&_button]:min-h-11 sm:[&_button]:min-h-0">
        {SERVICE_EDITOR_STEPS.map((step, index) => {
          const isCurrent = step === current
          const isComplete = completion[step] === "complete"
          return (
            <li key={step}>
              <Button
                type="button"
                size="sm"
                variant={isCurrent ? "secondary" : "ghost"}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => onSelect(step)}
                className={cn("gap-2", isCurrent && "font-medium")}
              >
                <span className="text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                {serviceEditorStepLabel(copy, step)}
                {isComplete ? (
                  <CheckIcon
                    className="size-3.5 text-muted-foreground"
                    aria-label={copy.servicesEditorStepDone}
                  />
                ) : null}
              </Button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/**
 * The private Service authoring wizard.
 *
 * Every step writes through the committed owner PATCH with the draft's
 * `expectedVersion`, and the authoritative response replaces local state, so
 * the browser never holds draft authority. Steps that current server truth
 * cannot back — gallery media and buyer requirements — are not
 * rendered at all rather than shown as placeholders.
 */
export function ServiceEditorShell({
  serviceId,
  locale,
  copy,
  lifecycleCopy,
  stateCopy,
  initialCatalog,
}: {
  serviceId: string
  locale: string
  copy: ServiceEditorCopy
  lifecycleCopy: ServiceLifecycleCopy
  stateCopy: ServiceStateCopy
  initialCatalog: ServiceAuthoringCatalog
}) {
  const router = useRouter()
  const [loadState, setLoadState] = useState<EditorLoadState>({
    status: "loading",
  })
  const [spec, setSpec] = useState<ServiceAuthoringCategorySpec | null>(
    initialCatalog.category
  )
  const [isLoadingSpec, setIsLoadingSpec] = useState(false)
  const [step, setStep] = useState<ServiceEditorStep>("overview")
  const [isDirty, setIsDirty] = useState(false)
  const [versionConflict, setVersionConflict] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [pending, setPending] = useState<PendingNavigation | null>(null)
  const loadedRef = useRef(false)

  const listHref = `/${locale}/dashboard/services/provider/gigs`

  const loadDraft = useCallback(
    async (options: { resetStep: boolean }) => {
      setLoadState({ status: "loading" })
      const result = await getServiceDraft(serviceId)
      if (!result.ok) {
        setLoadState(
          result.code === "RESOURCE_NOT_FOUND"
            ? { status: "not_found" }
            : { status: "error" }
        )
        return
      }

      setLoadState({ status: "ready", draft: result.draft })
      setVersionConflict(false)
      setIsDirty(false)

      const categoryKey = result.draft.content.categoryKey
      let resolved = initialCatalog.category
      if (categoryKey !== null && resolved?.categoryKey !== categoryKey) {
        const spec = await getAuthoringCategorySpec(
          serviceId,
          categoryKey,
          initialCatalog.locale
        )
        resolved = spec.ok ? spec.category : null
      } else if (categoryKey === null) {
        resolved = null
      }
      setSpec(resolved)

      if (options.resetStep) {
        setStep(
          firstIncompleteStep(
            evaluateStepCompletion(result.draft.content, resolved)
          )
        )
      }
    },
    [serviceId, initialCatalog]
  )

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true
    void loadDraft({ resetStep: true })
  }, [loadDraft])

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (isDirty) event.preventDefault()
    }
    window.addEventListener("beforeunload", handler)
    return () => window.removeEventListener("beforeunload", handler)
  }, [isDirty])

  const handleCategoryPreview = useCallback(
    async (categoryKey: string | null) => {
      if (categoryKey === null) {
        setSpec(null)
        return
      }
      setIsLoadingSpec(true)
      const result = await getAuthoringCategorySpec(
        serviceId,
        categoryKey,
        initialCatalog.locale
      )
      setIsLoadingSpec(false)
      if (result.ok) {
        setSpec(result.category)
      } else {
        toast.error(copy.servicesEditorLoadError)
      }
    },
    [serviceId, initialCatalog.locale, copy]
  )

  async function save(
    patch: Partial<ServiceGigDraftContent>,
    after: PendingNavigation | null
  ) {
    if (loadState.status !== "ready" || isSaving) return

    setIsSaving(true)
    const result = await updateServiceDraft(
      serviceId,
      generateIdempotencyKey(),
      loadState.draft.version,
      patch
    )
    setIsSaving(false)

    if (result.ok) {
      setLoadState({ status: "ready", draft: result.draft })
      setIsDirty(false)
      toast.success(copy.servicesEditorSaved)
      if (after?.kind === "exit") router.push(listHref)
      else if (after?.kind === "step") setStep(after.step)
      return
    }

    if (result.code === "VERSION_CONFLICT") {
      setVersionConflict(true)
      toast.error(copy.servicesEditorVersionConflict)
      return
    }
    toast.error(
      result.code === "VALIDATION_FAILED"
        ? copy.servicesEditorValidationError
        : copy.servicesEditorSaveError
    )
  }

  function navigate(target: PendingNavigation) {
    if (isDirty) {
      setPending(target)
      return
    }
    if (target.kind === "exit") router.push(listHref)
    else setStep(target.step)
  }

  const draft = loadState.status === "ready" ? loadState.draft : null

  const completion = useMemo(
    () =>
      draft
        ? evaluateStepCompletion(draft.content, spec)
        : ({
            overview: "incomplete",
            scope: "incomplete",
            "add-ons": "optional",
            description: "incomplete",
            review: "optional",
          } as const),
    [draft, spec]
  )

  const stepIndex = SERVICE_EDITOR_STEPS.indexOf(step)
  const nextStep = SERVICE_EDITOR_STEPS[stepIndex + 1] ?? null
  const previousStep = SERVICE_EDITOR_STEPS[stepIndex - 1] ?? null

  /**
   * Where to go once the in-progress save succeeds. A step owns its own
   * validation, so the shell records the intent, asks the step to submit, and
   * only navigates if the step actually produced a patch that saved.
   */
  const pendingAfterRef = useRef<PendingNavigation | null>(null)

  function handleSave(patch: Partial<ServiceGigDraftContent>) {
    const after = pendingAfterRef.current
    pendingAfterRef.current = null
    void save(patch, after)
  }

  function renderActions(submit: () => void) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSaving}
          onClick={() =>
            navigate(
              previousStep === null
                ? { kind: "exit" }
                : { kind: "step", step: previousStep }
            )
          }
        >
          {copy.servicesEditorBack}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isSaving}
            onClick={() => {
              pendingAfterRef.current = { kind: "exit" }
              submit()
            }}
          >
            {copy.servicesEditorSaveAndExit}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isSaving}
            aria-busy={isSaving}
            onClick={() => {
              pendingAfterRef.current =
                nextStep === null ? null : { kind: "step", step: nextStep }
              submit()
            }}
          >
            {isSaving
              ? copy.servicesEditorSaving
              : nextStep === null
                ? copy.servicesEditorSaveDraft
                : copy.servicesEditorSaveAndContinue}
          </Button>
        </div>
      </>
    )
  }

  return (
    <div className="space-y-6">
      <JNBKPageHeader
        title={copy.servicesEditorTitle}
        description={draft?.content.title || ""}
      />

      {loadState.status === "loading" ? (
        <div
          className="space-y-4"
          aria-busy="true"
          aria-label={copy.servicesEditorTitle}
        >
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-3/4" />
        </div>
      ) : null}

      {loadState.status === "not_found" ? (
        <p className="text-sm text-muted-foreground">
          {copy.servicesEditorNotFound}
        </p>
      ) : null}

      {loadState.status === "error" ? (
        <p className="text-sm text-destructive">
          {copy.servicesEditorLoadError}
        </p>
      ) : null}

      {draft !== null ? (
        <div className="space-y-6">
          {versionConflict ? (
            <VersionConflictBanner
              message={copy.servicesEditorVersionConflict}
              reloadLabel={copy.servicesEditorReloadLatest}
              onReload={() => void loadDraft({ resetStep: false })}
            />
          ) : null}

          <ServiceLifecyclePanel
            draft={draft}
            copy={lifecycleCopy}
            editorCopy={copy}
            stateCopy={stateCopy}
            onReload={() => void loadDraft({ resetStep: false })}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <StepRail
              current={step}
              completion={completion}
              copy={copy}
              onSelect={(next) => navigate({ kind: "step", step: next })}
            />
            {isDirty ? (
              <Badge variant="outline">{copy.servicesEditorUnsaved}</Badge>
            ) : null}
          </div>

          {step === "overview" ? (
            <OverviewStep
              locale={locale}
              key={`overview-${draft.version}`}
              content={draft.content}
              categories={initialCatalog.categories}
              spec={spec}
              isSaving={isSaving}
              isLoadingSpec={isLoadingSpec}
              copy={copy}
              onDirtyChange={setIsDirty}
              onCategoryPreview={(key) => void handleCategoryPreview(key)}
              onSave={handleSave}
              actions={renderActions}
            />
          ) : null}

          {step === "scope" ? (
            <ScopePricingStep
              key={`scope-${draft.version}`}
              content={draft.content}
              spec={spec}
              isSaving={isSaving}
              locale={locale}
              copy={copy}
              onDirtyChange={setIsDirty}
              onSave={handleSave}
              actions={renderActions}
            />
          ) : null}

          {step === "add-ons" ? (
            <AddOnsStep
              key={`add-ons-${draft.version}`}
              content={draft.content}
              spec={spec}
              isSaving={isSaving}
              locale={locale}
              copy={copy}
              onDirtyChange={setIsDirty}
              onSave={handleSave}
              actions={renderActions}
            />
          ) : null}

          {step === "description" ? (
            <DescriptionStep
              key={`description-${draft.version}`}
              content={draft.content}
              isSaving={isSaving}
              locale={locale}
              copy={copy}
              onDirtyChange={setIsDirty}
              onSave={handleSave}
              actions={renderActions}
            />
          ) : null}

          {step === "review" ? (
            <ReviewStep
              key={`review-${draft.version}`}
              draft={draft}
              spec={spec}
              locale={locale}
              copy={copy}
              stateCopy={stateCopy}
              onEditStep={(next) => navigate({ kind: "step", step: next })}
              actions={
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      navigate({ kind: "step", step: "description" })
                    }
                  >
                    {copy.servicesEditorBack}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => navigate({ kind: "exit" })}
                  >
                    {copy.servicesEditorClose}
                  </Button>
                </>
              }
            />
          ) : null}
        </div>
      ) : null}

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {copy.servicesEditorDiscardTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {copy.servicesEditorDiscardDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {copy.servicesEditorDiscardCancel}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pending
                setPending(null)
                setIsDirty(false)
                if (target?.kind === "exit") router.push(listHref)
                else if (target?.kind === "step") setStep(target.step)
              }}
            >
              {copy.servicesEditorDiscardConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
