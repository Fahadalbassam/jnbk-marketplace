"use client"

import { useEffect, useMemo, useState } from "react"
import { PlusIcon } from "lucide-react"

import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { PackageMatrix } from "@/components/jnbk/services/editor/package-matrix"
import {
  PackageFields,
  emptyPackageForm,
  packageFormFromPackage,
  packageFromForm,
  validatePackageForm,
  type PackageForm,
  type PackageIssues,
} from "@/components/jnbk/services/editor/package-fields"
import { ResponsiveEditorPanel } from "@/components/jnbk/services/editor/responsive-editor-panel"
import { StepActions, StepSection } from "@/components/jnbk/services/editor/step-shell"
import { MAXIMUM_PACKAGES, tiersForMode } from "@/components/jnbk/services/editor/content-alignment"
import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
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
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type {
  ServiceGigDraftContent,
  ServiceGigPackageMode,
  ServiceGigPackageTier,
} from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringCategorySpec } from "@/lib/services/gigs/authoring-catalog-types"

/**
 * Pricing modes a provider may author today.
 *
 * `fixed-unit` is absent deliberately. The domain requires every fixed-unit
 * package to carry a governed `unit.unitKey` drawn from the category's
 * published unit catalogue, and no release publishes one, so a fixed-unit
 * draft cannot pass server validation. Offering the mode would be a control
 * that always fails.
 */
const PRICING_MODES: readonly ServiceGigPackageMode[] = ["fixed", "packages"]

function modeLabel(
  mode: ServiceGigPackageMode,
  copy: ServiceEditorCopy
): string {
  if (mode === "fixed") return copy.servicesEditorPackageModeFixed
  if (mode === "fixed-unit") return copy.servicesEditorPackageModeFixedUnit
  return copy.servicesEditorPackageModePackages
}

function tierLabel(
  tier: ServiceGigPackageTier,
  copy: ServiceEditorCopy
): string {
  if (tier === "standard") return copy.servicesEditorTierStandard
  if (tier === "premium") return copy.servicesEditorTierPremium
  return copy.servicesEditorTierBasic
}

function newPackageId(): string {
  return crypto.randomUUID()
}

/**
 * The mode the editor opens on.
 *
 * A stored mode the editor cannot author — today only `fixed-unit`, which the
 * schema still permits — would otherwise leave the tab strip with nothing
 * selected. Such a draft opens on the category's recommended mode instead, and
 * the provider's next save records that choice.
 */
function authorableMode(
  stored: ServiceGigPackageMode,
  spec: ServiceAuthoringCategorySpec | null
): ServiceGigPackageMode {
  if (PRICING_MODES.includes(stored)) return stored
  const recommended = spec?.pricingModeDefault
  return recommended !== undefined && PRICING_MODES.includes(recommended)
    ? recommended
    : "fixed"
}

/** Re-tiers and trims authored forms when the pricing mode changes. */
function convertFormsToMode(
  forms: readonly PackageForm[],
  mode: ServiceGigPackageMode,
  copy: ServiceEditorCopy
): readonly PackageForm[] {
  const tiers = tiersForMode(mode)
  const limit = mode === "packages" ? MAXIMUM_PACKAGES : 1
  const converted = forms.slice(0, limit).map((form, index) => {
    const tierKey = tiers[index] ?? tiers[tiers.length - 1]
    return { ...form, tierKey }
  })
  if (converted.length > 0) return converted
  const tier = tiers[0]
  return [
    emptyPackageForm(
      newPackageId(),
      tier,
      mode === "packages" ? tierLabel(tier, copy) : ""
    ),
  ]
}

export function ScopePricingStep({
  content,
  spec,
  isSaving,
  locale,
  copy,
  onDirtyChange,
  onSave,
  actions,
}: {
  content: ServiceGigDraftContent
  spec: ServiceAuthoringCategorySpec | null
  isSaving: boolean
  locale: string
  copy: ServiceEditorCopy
  onDirtyChange: (dirty: boolean) => void
  onSave: (patch: Partial<ServiceGigDraftContent>) => void
  actions: (submit: () => void) => React.ReactNode
}) {
  const [mode, setMode] = useState<ServiceGigPackageMode>(() =>
    authorableMode(content.packageMode, spec)
  )
  const [forms, setForms] = useState<readonly PackageForm[]>(() =>
    convertFormsToMode(
      content.packages.map(packageFormFromPackage),
      authorableMode(content.packageMode, spec),
      copy
    )
  )
  const [initialSnapshot] = useState(() =>
    JSON.stringify({
      mode: authorableMode(content.packageMode, spec),
      packages: content.packages,
    })
  )
  const [submitted, setSubmitted] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  const featureRows = spec?.featureRows ?? []

  const issuesByPackage = useMemo(() => {
    if (!submitted) return new Map<string, PackageIssues>()
    return new Map(
      forms.map((form) => [
        form.packageId,
        validatePackageForm(form, mode, copy),
      ])
    )
  }, [submitted, forms, mode, copy])

  useEffect(() => {
    const current = JSON.stringify({
      mode,
      packages: forms
        .map((form) => packageFromForm(form, mode))
        .filter((item) => item !== null),
    })
    onDirtyChange(current !== initialSnapshot)
  }, [mode, forms, initialSnapshot, onDirtyChange])

  function updateForm(next: PackageForm) {
    setForms((previous) =>
      previous.map((form) =>
        form.packageId === next.packageId ? next : form
      )
    )
  }

  function handleModeChange(nextMode: ServiceGigPackageMode) {
    if (nextMode === mode) return
    setMode(nextMode)
    setForms((previous) => convertFormsToMode(previous, nextMode, copy))
    setEditingId(null)
  }

  function handleAddPackage() {
    if (forms.length >= MAXIMUM_PACKAGES) return
    const tiers = tiersForMode("packages")
    const used = new Set(forms.map((form) => form.tierKey))
    const tier = tiers.find((entry) => !used.has(entry)) ?? tiers[0]
    const created = emptyPackageForm(
      newPackageId(),
      tier,
      tierLabel(tier, copy)
    )
    setForms((previous) => [...previous, created])
    setEditingId(created.packageId)
  }

  function handleSubmit() {
    setSubmitted(true)
    const packages: ReturnType<typeof packageFromForm>[] = []
    for (const form of forms) {
      const issues = validatePackageForm(form, mode, copy)
      if (Object.keys(issues).length > 0) return
      packages.push(packageFromForm(form, mode))
    }
    if (packages.some((item) => item === null)) return

    onSave({
      packageMode: mode,
      packages: packages.filter((item) => item !== null),
    })
  }

  const editingForm =
    forms.find((form) => form.packageId === editingId) ?? null
  const singleForm = mode === "packages" ? null : (forms[0] ?? null)

  if (spec === null) {
    return (
      <WorkspaceCard data-slot="scope-step">
        <StepSection
          title={copy.servicesEditorScopeTitle}
          description={copy.servicesEditorScopeDescription}
        >
          <Empty>
            <EmptyTitle>{copy.servicesEditorScopeSelectCategory}</EmptyTitle>
          </Empty>
        </StepSection>
        <StepActions>{actions(handleSubmit)}</StepActions>
      </WorkspaceCard>
    )
  }

  return (
    <>
      <WorkspaceCard className="overflow-hidden" data-slot="scope-step">
        <StepSection
          title={copy.servicesEditorScopeTitle}
          description={copy.servicesEditorScopeDescription}
        >
          <div className="space-y-3">
            <Tabs
              value={mode}
              onValueChange={(next) =>
                handleModeChange(next as ServiceGigPackageMode)
              }
            >
              <TabsList aria-label={copy.servicesEditorPricingModeLabel}>
                {PRICING_MODES.map((entry) => (
                  <TabsTrigger key={entry} value={entry}>
                    {modeLabel(entry, copy)}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <p className="text-xs text-muted-foreground">
              <Badge variant="outline">
                {modeLabel(spec.pricingModeDefault, copy)}
              </Badge>{" "}
              {copy.servicesEditorPricingModeRecommended}
            </p>
          </div>
        </StepSection>

        {singleForm !== null ? (
          <StepSection
            title={modeLabel(mode, copy)}
            bordered
          >
            <PackageFields
              form={singleForm}
              issues={issuesByPackage.get(singleForm.packageId) ?? {}}
              mode={mode}
              featureRows={featureRows}
              disabled={isSaving}
              locale={locale}
              copy={copy}
              onChange={updateForm}
            />
          </StepSection>
        ) : (
          <StepSection
            title={copy.servicesEditorFeaturesTitle}
            description={
              featureRows.length === 0
                ? copy.servicesEditorFeaturesNone
                : copy.servicesEditorFeaturesDescription
            }
            bordered
          >
            {forms.length === 0 ? (
              <Empty>
                <EmptyTitle>{copy.servicesEditorPackageEmpty}</EmptyTitle>
                <EmptyDescription>
                  {copy.servicesEditorPackageEmptyDescription}
                </EmptyDescription>
              </Empty>
            ) : (
              <div className="overflow-x-auto">
                <PackageMatrix
                  packages={forms}
                  featureRows={featureRows}
                  locale={locale}
                  copy={copy}
                  onEdit={setEditingId}
                  onRemove={setRemovingId}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving || forms.length >= MAXIMUM_PACKAGES}
                onClick={handleAddPackage}
              >
                <PlusIcon />
                {copy.servicesEditorPackageAdd}
              </Button>
              {forms.length >= MAXIMUM_PACKAGES ? (
                <span className="text-xs text-muted-foreground">
                  {copy.servicesEditorPackageLimit}
                </span>
              ) : null}
            </div>
          </StepSection>
        )}

        <StepActions>{actions(handleSubmit)}</StepActions>
      </WorkspaceCard>

      <ResponsiveEditorPanel
        open={editingForm !== null}
        onOpenChange={(open) => {
          if (!open) setEditingId(null)
        }}
        title={copy.servicesEditorPackageEdit}
        description={editingForm ? tierLabel(editingForm.tierKey, copy) : ""}
        footer={
          <Button
            type="button"
            size="sm"
            onClick={() => setEditingId(null)}
          >
            {copy.servicesEditorClose}
          </Button>
        }
      >
        {editingForm !== null ? (
          <PackageFields
            form={editingForm}
            issues={issuesByPackage.get(editingForm.packageId) ?? {}}
            mode={mode}
            featureRows={featureRows}
            disabled={isSaving}
            locale={locale}
            copy={copy}
            onChange={updateForm}
          />
        ) : null}
      </ResponsiveEditorPanel>

      <AlertDialog
        open={removingId !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {copy.servicesEditorPackageRemoveTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {copy.servicesEditorPackageRemoveDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy.servicesEditorCancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setForms((previous) =>
                  // The domain requires package tiers in published order, so
                  // the survivors are re-tiered rather than left with a gap.
                  convertFormsToMode(
                    previous.filter((form) => form.packageId !== removingId),
                    mode,
                    copy
                  )
                )
                setRemovingId(null)
              }}
            >
              {copy.servicesEditorRemove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
