import type { Locale } from "@/lib/i18n/locales"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import {
  shopCatalogData,
  shopTaxonomyData,
  shopWizardData,
} from "@/lib/taxonomy/data/shop-data"
import { buildBreadcrumb, categoryIndex, categoryToDisplay, localizeText } from "@/lib/taxonomy/tree"
import type {
  ResolvedShopField,
  ShopAttributeBinding,
  ShopFormField,
  ShopListingWizardDefinition,
  TaxonomyAccessMode,
} from "@/lib/taxonomy/types"

function fieldOverride(
  categoryKey: string,
  profileKey: string,
  fieldKey: string
): Readonly<Record<string, unknown>> | undefined {
  return shopCatalogData.categoryOverrides.find(
    (item) =>
      item.categoryKey === categoryKey && item.profileKey === profileKey
  )?.fieldOverrides?.[fieldKey]
}

function applyFieldOverride(
  binding: ShopAttributeBinding,
  override: Readonly<Record<string, unknown>> | undefined
): ShopAttributeBinding {
  if (!override) {
    return binding
  }
  const rawOptions = override.enum
  const options = Array.isArray(rawOptions)
    ? rawOptions.map((value) => ({
        value: value as string | number,
        labels: { en: String(value), ar: String(value) },
      }))
    : binding.options
  return {
    ...binding,
    options,
    constraints: { ...binding.constraints, ...override },
  }
}

function resolveField(
  binding: ShopAttributeBinding,
  form: ShopFormField | undefined,
  categoryKey: string,
  profileKey: string,
  locale: Locale
): ResolvedShopField {
  const resolved = applyFieldOverride(
    binding,
    fieldOverride(categoryKey, profileKey, binding.key)
  )
  return {
    ...resolved,
    label: localizeText(resolved.labels, locale).value,
    descriptionText: resolved.description
      ? localizeText(resolved.description, locale).value
      : undefined,
    optionsLocalized: resolved.options.map((option) => ({
      value: option.value,
      label: localizeText(option.labels, locale).value,
    })),
    form,
  }
}

function catalogIdsForCategory(categoryKey: string): {
  brandIds: readonly string[]
  modelIds: readonly string[]
} {
  const explicit = shopCatalogData.allowedByCategoryKey.find(
    (item) => item.categoryKey === categoryKey
  )
  if (explicit) {
    return {
      brandIds: explicit.brandIds ?? [],
      modelIds: explicit.modelIds ?? [],
    }
  }

  const category = shopTaxonomyData.categories.find(
    (item) => item.key === categoryKey
  )
  const domain = category?.brandDomainKey
    ? shopCatalogData.brandDomains.find(
        (item) => item.key === category.brandDomainKey
      )
    : undefined

  return {
    brandIds: domain?.brandIds ?? [],
    modelIds: domain?.modelIds ?? [],
  }
}

export function resolveShopListingWizard(
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode = "published-only"
): ShopListingWizardDefinition {
  assertReleaseAvailable(shopTaxonomyData.release, accessMode)
  assertReleaseAvailable(shopWizardData.release, accessMode)
  assertReleaseAvailable(shopCatalogData.release, accessMode)

  const categories = categoryIndex(shopTaxonomyData.categories)
  const category = categories.get(categoryKey)
  if (!category || !category.isLeaf || !category.selectable) {
    throw new Error(`Shop category is not selectable: ${categoryKey}`)
  }
  if (!category.aspectProfileKey) {
    throw new Error(`Shop category has no aspect profile: ${categoryKey}`)
  }

  const profile = shopWizardData.profiles.find(
    (item) => item.key === category.aspectProfileKey
  )
  if (!profile) {
    throw new Error(
      `Missing shop aspect profile ${category.aspectProfileKey} for ${categoryKey}`
    )
  }

  const bindingByKey = new Map(
    [...profile.bindings, ...(profile.formOnlyFields ?? [])].map((binding) => [
      binding.key,
      binding,
    ])
  )
  const referenced = new Set<string>()
  const sections = (profile.form?.sections ?? []).map((section) => ({
    key: section.key,
    label: localizeText(section.title, locale).value,
    layout: section.layout,
    fields: section.fields.map((formField) => {
      const binding = bindingByKey.get(formField.key)
      if (!binding) {
        throw new Error(
          `Form field ${formField.key} is missing from profile ${profile.key}`
        )
      }
      referenced.add(formField.key)
      return resolveField(
        binding,
        formField,
        categoryKey,
        profile.key,
        locale
      )
    }),
  }))

  const unsectionedFields = profile.bindings
    .filter((binding) => !referenced.has(binding.key))
    .map((binding) =>
      resolveField(binding, undefined, categoryKey, profile.key, locale)
    )

  const { brandIds, modelIds } = catalogIdsForCategory(categoryKey)
  const brands = shopCatalogData.brands
    .filter((brand) => brandIds.includes(brand.id))
    .map((brand) => ({
      id: brand.id,
      label: localizeText(brand.labels, locale).value,
    }))
  const models = shopCatalogData.models
    .filter((model) => modelIds.includes(model.id))
    .map((model) => ({
      id: model.id,
      brandId: model.brandId,
      label: localizeText(model.labels, locale).value,
    }))

  const reviewWarnings: string[] = []
  if (models.length === 0 && profile.bindings.some((item) => item.key === "model")) {
    reviewWarnings.push("No reviewed model options exist; UI must allow a governed provisional model proposal.")
  }
  if (unsectionedFields.length > 0) {
    reviewWarnings.push("Some profile bindings are not placed in a form section and require UI review.")
  }
  if ((profile.formOnlyFields ?? []).length > 0) {
    reviewWarnings.push(
      "The legacy form schema contains synthesized form-only fields that require contract review."
    )
  }

  return {
    releaseId: shopTaxonomyData.release.id,
    releaseStatus: shopTaxonomyData.release.status,
    category: categoryToDisplay(category, locale),
    breadcrumb: buildBreadcrumb(shopTaxonomyData.categories, categoryKey, locale),
    profileKey: profile.key,
    profileLabel: localizeText(profile.labels, locale).value,
    sections,
    unsectionedFields,
    brands,
    models,
    extras: profile.form?.extras ?? {},
    reviewWarnings,
  }
}
