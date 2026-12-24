"use client"

import { InfoIcon } from "lucide-react"
import { ServiceFulfillmentSummary } from "@/components/jnbk/checkout/service-fulfillment-summary"

import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { formatServiceAmount } from "@/components/jnbk/services/editor/service-money"
import {
  StepActions,
  StepSection,
} from "@/components/jnbk/services/editor/step-shell"
import type {
  ServiceEditorCopy,
  ServiceEditorStep,
} from "@/components/jnbk/services/service-editor-copy"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  draftStateLabel,
  readinessStateLabel,
  type ServiceStateCopy,
} from "@/components/jnbk/services/service-state-copy"
import type { ServiceGigOwnerDraftDto } from "@/components/jnbk/services/services-api-client"
import type { ServiceAuthoringCategorySpec } from "@/lib/services/gigs/authoring-catalog-types"

function SummaryRow({
  label,
  value,
  step,
  editLabel,
  onEdit,
}: {
  label: string
  value: string
  step: ServiceEditorStep
  editLabel: string
  onEdit: (step: ServiceEditorStep) => void
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--marketplace-border)] py-3 last:border-b-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-3 text-xs font-medium text-foreground">
        <span dir="auto">{value}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onEdit(step)}
        >
          {editLabel}
        </Button>
      </dd>
    </div>
  )
}

/** Read-only summary of what is actually saved on the draft. */
export function ReviewStep({
  draft,
  spec,
  locale,
  copy,
  stateCopy,
  onEditStep,
  actions,
}: {
  draft: ServiceGigOwnerDraftDto
  spec: ServiceAuthoringCategorySpec | null
  locale: string
  copy: ServiceEditorCopy
  stateCopy: ServiceStateCopy
  onEditStep: (step: ServiceEditorStep) => void
  actions: React.ReactNode
}) {
  const { content } = draft
  const notSet = copy.servicesEditorNotSet

  const packageMode =
    content.packageMode === "fixed"
      ? copy.servicesEditorPackageModeFixed
      : content.packageMode === "fixed-unit"
        ? copy.servicesEditorPackageModeFixedUnit
        : copy.servicesEditorPackageModePackages

  const priceSummary =
    content.packages.length === 0
      ? notSet
      : content.packages
          .map((item) =>
            formatServiceAmount(
              item.price.amount,
              locale,
              copy.servicesEditorCurrencySar
            )
          )
          .join(" · ")

  const blockers = [
    copy.servicesEditorReviewBlockerGallery,
    copy.servicesEditorReviewBlockerRequirements,
  ]

  return (
    <WorkspaceCard className="overflow-hidden" data-slot="review-step">
      <StepSection
        title={copy.servicesEditorReviewTitle}
        description={copy.servicesEditorReviewDescription}
      >
        <ServiceFulfillmentSummary
          mode={content.fulfillmentIntent?.mode ?? null}
          locale={locale}
        />
        <dl className="grid">
          <SummaryRow
            label={copy.servicesEditorTitleLabel}
            value={content.title.trim() === "" ? notSet : content.title}
            step="overview"
            editLabel={copy.servicesEditorReviewEdit}
            onEdit={onEditStep}
          />
          <SummaryRow
            label={copy.servicesEditorCategoryLabel}
            value={spec?.categoryLabel ?? notSet}
            step="overview"
            editLabel={copy.servicesEditorReviewEdit}
            onEdit={onEditStep}
          />
          <SummaryRow
            label={copy.servicesEditorPricingModeLabel}
            value={packageMode}
            step="scope"
            editLabel={copy.servicesEditorReviewEdit}
            onEdit={onEditStep}
          />
          <SummaryRow
            label={copy.servicesEditorPriceLabel}
            value={priceSummary}
            step="scope"
            editLabel={copy.servicesEditorReviewEdit}
            onEdit={onEditStep}
          />
          <SummaryRow
            label={copy.servicesEditorAddOnsTitle}
            value={
              content.extras.length === 0
                ? notSet
                : new Intl.NumberFormat(locale).format(content.extras.length)
            }
            step="add-ons"
            editLabel={copy.servicesEditorReviewEdit}
            onEdit={onEditStep}
          />
          <SummaryRow
            label={copy.servicesEditorDescriptionLabel}
            value={
              content.description.trim() === ""
                ? notSet
                : new Intl.NumberFormat(locale).format(
                    [...content.description].length
                  )
            }
            step="description"
            editLabel={copy.servicesEditorReviewEdit}
            onEdit={onEditStep}
          />
        </dl>
      </StepSection>

      <StepSection title={copy.servicesEditorReviewStateTitle} bordered>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {draftStateLabel(stateCopy, draft.states.draftState)}
          </Badge>
          <Badge variant="outline">
            {readinessStateLabel(stateCopy, draft.states.readinessState)}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {copy.servicesEditorReviewVersion}{" "}
            {new Intl.NumberFormat(locale).format(draft.version)}
          </span>
          <span className="text-xs text-muted-foreground">
            {copy.servicesEditorReviewLastSaved}{" "}
            {new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(draft.updatedAt))}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {copy.servicesEditorReviewSavedNote}
        </p>
      </StepSection>

      <StepSection title={copy.servicesEditorReviewBlockersTitle} bordered>
        <div className="flex items-start gap-3 rounded-md border border-[var(--marketplace-border)] bg-muted/40 px-4 py-3">
          <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {copy.servicesEditorReviewBlockersDescription}
            </p>
            <ul className="list-inside list-disc space-y-1 text-xs text-foreground">
              {blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          </div>
        </div>
      </StepSection>

      <StepActions>{actions}</StepActions>
    </WorkspaceCard>
  )
}
