"use client"

import { PencilIcon, Trash2Icon } from "lucide-react"

import {
  formatServiceAmount,
} from "@/components/jnbk/services/editor/service-money"
import type { PackageForm } from "@/components/jnbk/services/editor/package-fields"
import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useIsMobile } from "@/hooks/use-mobile"
import type { PackageFeatureValue } from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringFeatureDefinition } from "@/lib/services/gigs/authoring-catalog-types"

/** Renders one stored feature value using its published option labels. */
export function formatFeatureValue(
  value: PackageFeatureValue | undefined,
  definition: ServiceAuthoringFeatureDefinition,
  copy: ServiceEditorCopy,
  locale: string
): string {
  if (!value) return copy.servicesEditorNotSet
  if (value.kind === "boolean") {
    return value.value ? copy.servicesEditorYes : copy.servicesEditorNo
  }
  if (value.kind === "integer") return value.value
  if (value.kind === "single") {
    return (
      definition.options.find((option) => option.value === value.optionKey)
        ?.label ?? copy.servicesEditorNotSet
    )
  }
  const labels = value.optionKeys
    .map(
      (key) =>
        definition.options.find((option) => option.value === key)?.label
    )
    .filter((label): label is string => Boolean(label))
  if (labels.length === 0) return copy.servicesEditorNotSet
  return new Intl.ListFormat(locale, {
    style: "short",
    type: "unit",
  }).format(labels)
}

function revisionsText(form: PackageForm, copy: ServiceEditorCopy): string {
  return form.revisionsIncluded
    ? form.revisionsCount
    : copy.servicesEditorRevisionsNotIncluded
}

function priceText(
  form: PackageForm,
  locale: string,
  copy: ServiceEditorCopy
): string {
  return form.amount.trim() === ""
    ? copy.servicesEditorNotSet
    : formatServiceAmount(form.amount, locale, copy.servicesEditorCurrencySar)
}

function deliveryText(form: PackageForm, copy: ServiceEditorCopy): string {
  return form.deliveryDays.trim() === ""
    ? copy.servicesEditorNotSet
    : `${form.deliveryDays} ${copy.servicesEditorDeliveryDays}`
}

type RowDefinition = Readonly<{
  key: string
  label: string
  render: (form: PackageForm) => string
}>

function buildRows(
  featureRows: readonly ServiceAuthoringFeatureDefinition[],
  locale: string,
  copy: ServiceEditorCopy
): readonly RowDefinition[] {
  return [
    {
      key: "price",
      label: copy.servicesEditorPriceLabel,
      render: (form) => priceText(form, locale, copy),
    },
    {
      key: "delivery",
      label: copy.servicesEditorDeliveryLabel,
      render: (form) => deliveryText(form, copy),
    },
    {
      key: "revisions",
      label: copy.servicesEditorRevisionsLabel,
      render: (form) => revisionsText(form, copy),
    },
    ...featureRows.map((definition) => ({
      key: `feature-${definition.key}`,
      label: definition.label,
      render: (form: PackageForm) =>
        formatFeatureValue(
          form.featureValues[definition.key],
          definition,
          copy,
          locale
        ),
    })),
  ]
}

function PackageActions({
  form,
  copy,
  onEdit,
  onRemove,
}: {
  form: PackageForm
  copy: ServiceEditorCopy
  onEdit: (packageId: string) => void
  onRemove: (packageId: string) => void
}) {
  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`${copy.servicesEditorPackageEdit}: ${form.title}`}
              onClick={() => onEdit(form.packageId)}
            />
          }
        >
          <PencilIcon />
        </TooltipTrigger>
        <TooltipContent>{copy.servicesEditorPackageEdit}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`${copy.servicesEditorPackageRemove}: ${form.title}`}
              onClick={() => onRemove(form.packageId)}
            />
          }
        >
          <Trash2Icon />
        </TooltipTrigger>
        <TooltipContent>{copy.servicesEditorPackageRemove}</TooltipContent>
      </Tooltip>
    </div>
  )
}

/**
 * Side-by-side comparison of the authored package tiers.
 *
 * Three price columns do not survive a 390px viewport, so mobile switches to
 * one tab per tier and shows the same rows stacked. Both representations read
 * from the same authored values; neither invents a row the category does not
 * publish.
 */
export function PackageMatrix({
  packages,
  featureRows,
  locale,
  copy,
  onEdit,
  onRemove,
}: {
  packages: readonly PackageForm[]
  featureRows: readonly ServiceAuthoringFeatureDefinition[]
  locale: string
  copy: ServiceEditorCopy
  onEdit: (packageId: string) => void
  onRemove: (packageId: string) => void
}) {
  const isMobile = useIsMobile()
  const rows = buildRows(featureRows, locale, copy)

  if (isMobile) {
    return (
      <Tabs defaultValue={packages[0]?.packageId} data-slot="package-matrix">
        <TabsList className="w-full">
          {packages.map((form) => (
            <TabsTrigger key={form.packageId} value={form.packageId}>
              {form.title || copy.servicesEditorPackageColumn}
            </TabsTrigger>
          ))}
        </TabsList>
        {packages.map((form) => (
          <TabsContent
            key={form.packageId}
            value={form.packageId}
            className="space-y-3 pt-4"
          >
            <dl className="grid gap-2">
              {rows.map((row) => (
                <div
                  key={row.key}
                  className="flex items-start justify-between gap-4 border-b border-[var(--marketplace-border)] pb-2 last:border-b-0"
                >
                  <dt className="text-xs text-muted-foreground">{row.label}</dt>
                  <dd className="text-xs font-medium text-foreground">
                    {row.render(form)}
                  </dd>
                </div>
              ))}
            </dl>
            <PackageActions
              form={form}
              copy={copy}
              onEdit={onEdit}
              onRemove={onRemove}
            />
          </TabsContent>
        ))}
      </Tabs>
    )
  }

  return (
    <Table data-slot="package-matrix">
      <caption className="sr-only">
        {copy.servicesEditorPackagesCaption}
      </caption>
      <TableHeader>
        <TableRow>
          <TableHead className="w-48">
            {copy.servicesEditorPackageColumn}
          </TableHead>
          {packages.map((form) => (
            <TableHead key={form.packageId} scope="col">
              {form.title || copy.servicesEditorPackageColumn}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.key}>
            <TableCell className="text-xs text-muted-foreground">
              {row.label}
            </TableCell>
            {packages.map((form) => (
              <TableCell key={form.packageId} className="text-xs">
                {row.render(form)}
              </TableCell>
            ))}
          </TableRow>
        ))}
        <TableRow>
          <TableCell className="text-xs text-muted-foreground">
            {copy.servicesEditorActions}
          </TableCell>
          {packages.map((form) => (
            <TableCell key={form.packageId}>
              <PackageActions
                form={form}
                copy={copy}
                onEdit={onEdit}
                onRemove={onRemove}
              />
            </TableCell>
          ))}
        </TableRow>
      </TableBody>
    </Table>
  )
}
