import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import {
  selectServiceEditorCopy,
  type ServiceEditorCopy,
} from "@/components/jnbk/services/service-editor-copy"
import {
  selectServiceStateCopy,
  type ServiceStateCopy,
} from "@/components/jnbk/services/service-state-copy"
import { AddOnsStep } from "@/components/jnbk/services/steps/add-ons-step"
import { DescriptionStep } from "@/components/jnbk/services/steps/description-step"
import { OverviewStep } from "@/components/jnbk/services/steps/overview-step"
import { ReviewStep } from "@/components/jnbk/services/steps/review-step"
import { ScopePricingStep } from "@/components/jnbk/services/steps/scope-pricing-step"
import type { ServiceGigOwnerDraftDto } from "@/components/jnbk/services/services-api-client"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"
import { getDictionary } from "@/lib/i18n/get-dictionary"
import type {
  ServiceAuthoringCategoryOption,
  ServiceAuthoringCategorySpec,
} from "@/lib/services/gigs/authoring-catalog-types"

let copy: ServiceEditorCopy
let arabicCopy: ServiceEditorCopy
let stateCopy: ServiceStateCopy

beforeAll(async () => {
  copy = selectServiceEditorCopy(await getDictionary("en"))
  arabicCopy = selectServiceEditorCopy(await getDictionary("ar"))
  stateCopy = selectServiceStateCopy(await getDictionary("en"))
})

/**
 * The editor swaps representations by device rather than by CSS, so the tests
 * drive the same `matchMedia` breakpoint the components read.
 */
let viewportWidth = 1024

function installMatchMedia() {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    get: () => viewportWidth,
  })
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("767") ? viewportWidth < 768 : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

beforeEach(() => {
  viewportWidth = 1024
  installMatchMedia()
})

const categories: readonly ServiceAuthoringCategoryOption[] = [
  {
    key: "graphics-design.logo-design",
    label: "Logo Design",
    groupLabel: "Graphics & Design",
  },
  {
    key: "writing-translation.copywriting",
    label: "Copywriting",
    groupLabel: "Writing & Translation",
  },
]

const spec: ServiceAuthoringCategorySpec = {
  categoryKey: "graphics-design.logo-design",
  categoryLabel: "Logo Design",
  groupLabel: "Graphics & Design",
  pricingModeDefault: "packages",
  serviceType: {
    required: true,
    groupKey: "design-scope",
    groupLabel: "Design scope",
    values: [
      { value: "logo", label: "Logo" },
      { value: "brand-kit", label: "Brand kit" },
    ],
  },
  metadata: [
    {
      key: "logo-style",
      label: "Logo style",
      valueKind: "single",
      required: true,
      options: [
        { value: "modern", label: "Modern" },
        { value: "classic", label: "Classic" },
      ],
      constraints: {},
    },
    {
      key: "concepts",
      label: "Concept count",
      valueKind: "integer",
      required: false,
      options: [],
      constraints: { min: 1, max: 10 },
    },
  ],
  featureRows: [
    {
      key: "source-files",
      label: "Source files",
      valueKind: "boolean",
      options: [],
    },
  ],
  extras: [
    { key: "source-files", label: "Source files", isFastDelivery: false },
    {
      key: "extra-fast-delivery",
      label: "Extra fast delivery",
      isFastDelivery: true,
    },
  ],
  skills: [
    { value: "skill.logo-design", label: "Logo design" },
    { value: "skill.branding", label: "Branding" },
  ],
}

function makeContent(
  overrides: Partial<ServiceGigDraftContent> = {}
): ServiceGigDraftContent {
  return {
    contentLocale: "en",
    title: "Logo design service",
    description: "An existing description.",
    categoryKey: spec.categoryKey,
    selectedSkillIds: [],
    serviceType: { groupKey: "design-scope", valueKey: "logo" },
    metadataValues: { "logo-style": { kind: "single", optionKey: "modern" } },
    packageMode: "packages",
    packages: [
      {
        packageId: "11111111-1111-4111-8111-111111111111",
        tierKey: "basic",
        title: "Basic",
        description: "",
        price: { amount: "150", currency: "SAR" },
        deliveryDays: 3,
        revisions: { kind: "count", count: 2 },
        featureValues: {},
      },
    ],
    extras: [],
    buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
    mediaUploadIds: [],
    ...overrides,
  }
}

function makeDraft(
  content: ServiceGigDraftContent = makeContent()
): ServiceGigOwnerDraftDto {
  return {
    serviceId: "22222222-2222-4222-8222-222222222222",
    content,
    releaseRefs: {
      taxonomy: { kind: "service-taxonomy", id: "t", version: "1.0.0" },
      gigSchema: { kind: "service-gig-schema", id: "g", version: "1.0.0" },
      briefSchema: null,
    },
    states: {
      draftState: "DRAFT",
      readinessState: "INCOMPLETE",
      moderationState: "NOT_SUBMITTED",
      visibilityState: "UNPUBLISHED",
      adminSuppressionState: "NONE",
    },
    readiness: null,
    version: 4,
    createdAt: "2026-08-20T10:00:00.000Z",
    updatedAt: "2026-08-21T10:00:00.000Z",
  }
}

/** Renders the Save & continue control every step footer receives. */
function actions(submit: () => void) {
  return (
    <button type="button" onClick={submit}>
      {copy.servicesEditorSaveAndContinue}
    </button>
  )
}

function saveButton() {
  return screen.getByRole("button", {
    name: copy.servicesEditorSaveAndContinue,
  })
}

describe("OverviewStep", () => {
  it("renders the saved title and governed category details", () => {
    render(
      <OverviewStep
        content={makeContent()}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(screen.getByLabelText(copy.servicesEditorTitleLabel)).toHaveValue(
      "Logo design service"
    )
    expect(screen.getByText("Design scope")).toBeInTheDocument()
    expect(screen.getByText("Logo style")).toBeInTheDocument()
    expect(screen.getByText("Concept count")).toBeInTheDocument()
  })

  it("marks required and optional governed fields", () => {
    render(
      <OverviewStep
        content={makeContent()}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(
      screen.getAllByText(copy.servicesEditorRequiredBadge).length
    ).toBeGreaterThan(0)
    expect(
      screen.getAllByText(copy.servicesEditorOptionalBadge).length
    ).toBeGreaterThan(0)
  })

  it("prompts for the category before the details are shown", () => {
    render(
      <OverviewStep
        content={makeContent({ categoryKey: null })}
        categories={categories}
        spec={null}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(
      screen.getByText(copy.servicesEditorSelectCategoryFirst)
    ).toBeInTheDocument()
    expect(screen.queryByText("Logo style")).not.toBeInTheDocument()
  })

  it("reports dirty state when the title changes", () => {
    const onDirtyChange = vi.fn()
    render(
      <OverviewStep
        content={makeContent()}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={onDirtyChange}
        onCategoryPreview={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    onDirtyChange.mockClear()
    fireEvent.change(screen.getByLabelText(copy.servicesEditorTitleLabel), {
      target: { value: "A new title" },
    })
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
  })

  it("blocks saving and shows an error when the title is empty", () => {
    const onSave = vi.fn()
    render(
      <OverviewStep
        content={makeContent({ title: "" })}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.click(saveButton())
    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getByText(copy.servicesEditorTitleRequired)
    ).toBeInTheDocument()
  })

  it("blocks saving when a required governed field is missing", () => {
    const onSave = vi.fn()
    render(
      <OverviewStep
        content={makeContent({ metadataValues: {} })}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.click(saveButton())
    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getAllByText(copy.servicesEditorFieldRequired).length
    ).toBeGreaterThan(0)
  })

  it("saves a trimmed title with the governed selections", () => {
    const onSave = vi.fn()
    render(
      <OverviewStep
        content={makeContent()}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(screen.getByLabelText(copy.servicesEditorTitleLabel), {
      target: { value: "  Trimmed title  " },
    })
    fireEvent.click(saveButton())

    expect(onSave).toHaveBeenCalledTimes(1)
    const patch = onSave.mock.calls[0][0]
    expect(patch.title).toBe("Trimmed title")
    expect(patch.categoryKey).toBe("graphics-design.logo-design")
    expect(patch.serviceType).toEqual({
      groupKey: "design-scope",
      valueKey: "logo",
    })
    expect(patch.metadataValues).toEqual({
      "logo-style": { kind: "single", optionKey: "modern" },
    })
  })

  it("never sends governed media ids in an overview patch", () => {
    const onSave = vi.fn()
    render(
      <OverviewStep
        content={makeContent()}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={copy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0]).not.toHaveProperty("mediaUploadIds")
  })

  it("renders Arabic copy without leaking dictionary keys", () => {
    render(
      <OverviewStep
        content={makeContent()}
        categories={categories}
        spec={spec}
        isSaving={false}
        isLoadingSpec={false}
        copy={arabicCopy}
        onDirtyChange={vi.fn()}
        onCategoryPreview={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(
      screen.getByText(arabicCopy.servicesEditorOverviewTitle)
    ).toBeInTheDocument()
    expect(screen.queryByText(/servicesEditor/u)).not.toBeInTheDocument()
  })
})

describe("ScopePricingStep", () => {
  it("offers the authorable pricing modes and flags the recommended one", () => {
    render(
      <ScopePricingStep
        content={makeContent()}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    const modes = screen.getByRole("tablist", {
      name: copy.servicesEditorPricingModeLabel,
    })
    expect(
      within(modes).getByRole("tab", {
        name: copy.servicesEditorPackageModeFixed,
      })
    ).toBeInTheDocument()
    expect(
      within(modes).getByRole("tab", {
        name: copy.servicesEditorPackageModePackages,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByText(copy.servicesEditorPricingModeRecommended, {
        exact: false,
      })
    ).toBeInTheDocument()
  })

  it("does not offer a pricing mode the server cannot accept", () => {
    render(
      <ScopePricingStep
        content={makeContent()}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    // `fixed-unit` requires a governed unit key that no release publishes, so
    // the mode is withheld rather than offered as a control that always fails.
    expect(
      screen.queryByRole("tab", {
        name: copy.servicesEditorPackageModeFixedUnit,
      })
    ).not.toBeInTheDocument()
  })

  it("asks for a category before pricing can be set", () => {
    render(
      <ScopePricingStep
        content={makeContent({ categoryKey: null })}
        spec={null}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(
      screen.getByText(copy.servicesEditorScopeSelectCategory)
    ).toBeInTheDocument()
  })

  it("shows the allowed price range from the pricing policy", () => {
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed" })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(screen.getByText(/SAR 10\.00 – SAR 25,000\.00/u)).toBeInTheDocument()
  })

  it("blocks saving a price below the policy minimum", () => {
    const onSave = vi.fn()
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed" })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(screen.getByLabelText(copy.servicesEditorPriceLabel), {
      target: { value: "3.00" },
    })
    fireEvent.click(saveButton())

    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getByText(copy.servicesEditorPriceOutOfRange)
    ).toBeInTheDocument()
  })

  it("saves a valid single price with its delivery time", () => {
    const onSave = vi.fn()
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed", packages: [] })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(
      screen.getByLabelText(copy.servicesEditorPackageTitleLabel),
      { target: { value: "Standard delivery" } }
    )
    fireEvent.change(screen.getByLabelText(copy.servicesEditorPriceLabel), {
      target: { value: "450.00" },
    })
    fireEvent.change(screen.getByLabelText(copy.servicesEditorDeliveryLabel), {
      target: { value: "5" },
    })
    fireEvent.change(
      screen.getByLabelText(copy.servicesEditorPackageDescriptionLabel),
      { target: { value: "One complete brand mark." } }
    )
    fireEvent.click(saveButton())

    expect(onSave).toHaveBeenCalledTimes(1)
    const patch = onSave.mock.calls[0][0]
    expect(patch.packageMode).toBe("fixed")
    expect(patch.packages).toHaveLength(1)
    expect(patch.packages[0].price).toEqual({ amount: "450", currency: "SAR" })
    expect(patch.packages[0].deliveryDays).toBe(5)
    expect(patch.packages[0].tierKey).toBe("fixed")
  })

  it("rejects a delivery time outside the schema bound", () => {
    const onSave = vi.fn()
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed" })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(screen.getByLabelText(copy.servicesEditorDeliveryLabel), {
      target: { value: "400" },
    })
    fireEvent.click(saveButton())

    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getByText(copy.servicesEditorDeliveryInvalid)
    ).toBeInTheDocument()
  })

  it("requires a package description the domain will accept", () => {
    const onSave = vi.fn()
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed", packages: [] })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(
      screen.getByLabelText(copy.servicesEditorPackageTitleLabel),
      { target: { value: "Standard delivery" } }
    )
    fireEvent.change(screen.getByLabelText(copy.servicesEditorPriceLabel), {
      target: { value: "450.00" },
    })
    fireEvent.change(screen.getByLabelText(copy.servicesEditorDeliveryLabel), {
      target: { value: "5" },
    })
    fireEvent.click(saveButton())

    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getAllByText(copy.servicesEditorFieldRequired).length
    ).toBeGreaterThan(0)
  })

  it("rejects a zero-day delivery time the domain forbids", () => {
    const onSave = vi.fn()
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed" })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(screen.getByLabelText(copy.servicesEditorDeliveryLabel), {
      target: { value: "0" },
    })
    fireEvent.click(saveButton())

    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getByText(copy.servicesEditorDeliveryInvalid)
    ).toBeInTheDocument()
  })

  it("opens a stored non-authorable mode on the recommended mode instead", () => {
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed-unit", packages: [] })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    // The category recommends packages, so the tab strip never renders with
    // nothing selected just because the stored mode cannot be authored.
    expect(
      screen.getByRole("tab", {
        name: copy.servicesEditorPackageModePackages,
        selected: true,
      })
    ).toBeInTheDocument()
  })

  it("labels the revisions selection instead of showing the stored enum", () => {
    render(
      <ScopePricingStep
        content={makeContent({
          packageMode: "fixed",
          packages: [
            {
              packageId: "11111111-1111-4111-8111-111111111111",
              tierKey: "fixed",
              title: "Fixed",
              description: "A package.",
              price: { amount: "150", currency: "SAR" },
              deliveryDays: 3,
              revisions: { kind: "not_included" },
              featureValues: {},
            },
          ],
        })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    // The stored value is `not_included`; the trigger must show the label.
    const trigger = screen.getByLabelText(copy.servicesEditorRevisionsLabel)
    expect(trigger).toHaveTextContent(copy.servicesEditorRevisionsNotIncluded)
    expect(trigger).not.toHaveTextContent("not_included")
  })

  it("gives step actions a comfortable touch target on a phone", () => {
    viewportWidth = 390
    installMatchMedia()
    const { container } = render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed" })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    // 24px controls are not reliably tappable; the footer raises them on
    // phones and keeps desktop density from `sm:` up.
    const footer = container.querySelector("[data-slot='step-actions']")
    expect(footer).not.toBeNull()
    expect(footer?.className).toContain("[&_button]:min-h-11")
    expect(footer?.className).toContain("sm:[&_button]:min-h-0")
  })

  it("renders the governed feature rows for the category", () => {
    render(
      <ScopePricingStep
        content={makeContent({ packageMode: "fixed" })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(screen.getByText("Source files")).toBeInTheDocument()
  })
})

describe("package presentation is responsive", () => {
  function renderPackages() {
    render(
      <ScopePricingStep
        content={makeContent()}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )
  }

  it("compares tiers in a table on desktop", () => {
    viewportWidth = 1440
    installMatchMedia()
    renderPackages()

    const matrix = document.querySelector('[data-slot="package-matrix"]')
    expect(matrix?.tagName.toLowerCase()).toBe("table")
    expect(
      screen.getByText(copy.servicesEditorPackagesCaption)
    ).toBeInTheDocument()
  })

  it("switches to one tab per tier on a phone viewport", () => {
    viewportWidth = 390
    installMatchMedia()
    renderPackages()

    const matrix = document.querySelector('[data-slot="package-matrix"]')
    expect(matrix?.tagName.toLowerCase()).not.toBe("table")
    expect(screen.getByRole("tab", { name: "Basic" })).toBeInTheDocument()
  })

  it("opens the package editor in a dialog surface from the matrix", () => {
    viewportWidth = 1440
    installMatchMedia()
    renderPackages()

    fireEvent.click(
      screen.getByRole("button", {
        name: `${copy.servicesEditorPackageEdit}: Basic`,
      })
    )
    expect(
      screen.getByRole("dialog", { name: copy.servicesEditorPackageEdit })
    ).toBeInTheDocument()
  })

  it("asks before removing a package instead of removing it outright", () => {
    viewportWidth = 1440
    installMatchMedia()
    renderPackages()

    fireEvent.click(
      screen.getByRole("button", {
        name: `${copy.servicesEditorPackageRemove}: Basic`,
      })
    )
    expect(
      screen.getByText(copy.servicesEditorPackageRemoveTitle)
    ).toBeInTheDocument()
  })
})

describe("AddOnsStep", () => {
  it("shows a truthful empty state that does not block publishing", () => {
    render(
      <AddOnsStep
        content={makeContent()}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(screen.getByText(copy.servicesEditorAddOnsEmpty)).toBeInTheDocument()
    expect(
      screen.getByText(copy.servicesEditorAddOnsEmptyDescription)
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: copy.servicesEditorAddOnAdd })
    ).toBeEnabled()
  })

  it("lists a saved add-on with its price and fast-delivery marker", () => {
    render(
      <AddOnsStep
        content={makeContent({
          extras: [
            {
              extraKey: "extra-fast-delivery",
              priceEffect: { amount: "75", currency: "SAR" },
              additionalDeliveryDays: 0,
              displayOrder: 0,
            },
          ],
        })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(screen.getByText("Extra fast delivery")).toBeInTheDocument()
    expect(screen.getByText(/SAR 75\.00/u)).toBeInTheDocument()
    expect(
      screen.getByText(copy.servicesEditorAddOnFastDelivery)
    ).toBeInTheDocument()
  })

  it("states plainly when a category publishes no add-ons", () => {
    render(
      <AddOnsStep
        content={makeContent()}
        spec={{ ...spec, extras: [] }}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(screen.getByText(copy.servicesEditorAddOnsNone)).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: copy.servicesEditorAddOnAdd })
    ).not.toBeInTheDocument()
  })

  it("saves the add-on list with a normalized display order", () => {
    const onSave = vi.fn()
    render(
      <AddOnsStep
        content={makeContent({
          extras: [
            {
              extraKey: "source-files",
              priceEffect: { amount: "30", currency: "SAR" },
              additionalDeliveryDays: 1,
              displayOrder: 9,
            },
          ],
        })}
        spec={spec}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledWith({
      extras: [
        {
          extraKey: "source-files",
          priceEffect: { amount: "30", currency: "SAR" },
          additionalDeliveryDays: 1,
          displayOrder: 0,
        },
      ],
    })
  })
})

describe("DescriptionStep", () => {
  it("renders the saved description and a remaining-character count", () => {
    render(
      <DescriptionStep
        content={makeContent()}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={vi.fn()}
        actions={actions}
      />
    )

    expect(
      screen.getByLabelText(copy.servicesEditorDescriptionLabel)
    ).toHaveValue("An existing description.")
    expect(
      screen.getByText(new RegExp(copy.servicesEditorDescriptionRemaining, "u"))
    ).toBeInTheDocument()
  })

  it("requires a description before saving", () => {
    const onSave = vi.fn()
    render(
      <DescriptionStep
        content={makeContent({ description: "" })}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.click(saveButton())
    expect(onSave).not.toHaveBeenCalled()
    expect(
      screen.getByText(copy.servicesEditorDescriptionRequired)
    ).toBeInTheDocument()
  })

  it("saves a trimmed description", () => {
    const onSave = vi.fn()
    render(
      <DescriptionStep
        content={makeContent({ description: "" })}
        isSaving={false}
        locale="en"
        copy={copy}
        onDirtyChange={vi.fn()}
        onSave={onSave}
        actions={actions}
      />
    )

    fireEvent.change(
      screen.getByLabelText(copy.servicesEditorDescriptionLabel),
      { target: { value: "  A real description.  " } }
    )
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledWith({
      description: "A real description.",
    })
  })
})

describe("ReviewStep", () => {
  it("summarises saved server truth and localizes the lifecycle state", () => {
    render(
      <ReviewStep
        draft={makeDraft()}
        spec={spec}
        locale="en"
        copy={copy}
        stateCopy={stateCopy}
        onEditStep={vi.fn()}
        actions={null}
      />
    )

    expect(screen.getByText("Logo design service")).toBeInTheDocument()
    expect(screen.getByText("Logo Design")).toBeInTheDocument()
    expect(screen.getByText(/SAR 150\.00/u)).toBeInTheDocument()
    expect(screen.getByText(stateCopy.servicesStateDraft)).toBeInTheDocument()
    expect(
      screen.getByText(stateCopy.servicesStateIncomplete)
    ).toBeInTheDocument()
    expect(screen.queryByText("DRAFT")).not.toBeInTheDocument()
    expect(screen.queryByText("INCOMPLETE")).not.toBeInTheDocument()
  })

  it("names the authoring capabilities that are not included", () => {
    render(
      <ReviewStep
        draft={makeDraft()}
        spec={spec}
        locale="en"
        copy={copy}
        stateCopy={stateCopy}
        onEditStep={vi.fn()}
        actions={null}
      />
    )

    expect(
      screen.getByText(copy.servicesEditorReviewBlockersTitle)
    ).toBeInTheDocument()
    expect(
      screen.getByText(copy.servicesEditorReviewBlockerGallery)
    ).toBeInTheDocument()
    expect(
      screen.getByText(copy.servicesEditorReviewBlockerRequirements)
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/publishing is not open/iu)
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/coming soon/iu)).not.toBeInTheDocument()
  })

  it("routes each summary row back to the step that owns it", () => {
    const onEditStep = vi.fn()
    render(
      <ReviewStep
        draft={makeDraft()}
        spec={spec}
        locale="en"
        copy={copy}
        stateCopy={stateCopy}
        onEditStep={onEditStep}
        actions={null}
      />
    )

    const editButtons = screen.getAllByRole("button", {
      name: copy.servicesEditorReviewEdit,
    })
    fireEvent.click(editButtons[0])
    expect(onEditStep).toHaveBeenCalledWith("overview")
  })

  it("shows unset fields as not set rather than as fabricated values", () => {
    render(
      <ReviewStep
        draft={makeDraft(makeContent({ packages: [], extras: [] }))}
        spec={spec}
        locale="en"
        copy={copy}
        stateCopy={stateCopy}
        onEditStep={vi.fn()}
        actions={null}
      />
    )

    expect(
      screen.getAllByText(copy.servicesEditorNotSet).length
    ).toBeGreaterThan(0)
  })
})
