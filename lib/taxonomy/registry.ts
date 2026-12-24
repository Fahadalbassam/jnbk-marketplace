import type { Locale } from "@/lib/i18n/locales"
import { TaxonomyReleaseUnavailableError, assertReleaseAvailable } from "@/lib/taxonomy/access"
import { shopTaxonomyData } from "@/lib/taxonomy/data/shop-taxonomy-data"
import { resolveServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-resolver"
import { resolveTrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import { buildBreadcrumb, listChildren, listRoots } from "@/lib/taxonomy/tree"
import type {
  CategoryDisplayNode,
  TaxonomyAccessMode,
  TaxonomyDomain,
} from "@/lib/taxonomy/types"

function serviceTaxonomyFor(accessMode: TaxonomyAccessMode) {
  return resolveServiceReleaseSet(accessMode).taxonomy
}

export function listTaxonomyRoots(
  domain: TaxonomyDomain,
  locale: Locale,
  accessMode: TaxonomyAccessMode = "published-only"
): readonly CategoryDisplayNode[] {
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  if (domain === "shop") {
    assertReleaseAvailable(shopTaxonomyData.release, accessMode, runtimeEnvironment)
    return listRoots(shopTaxonomyData.categories, locale)
  }
  const data = serviceTaxonomyFor(accessMode)
  assertReleaseAvailable(data.release, accessMode, runtimeEnvironment)
  return listRoots(data.categories, locale)
}

export function listTaxonomyChildren(
  domain: TaxonomyDomain,
  parentKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode = "published-only"
): readonly CategoryDisplayNode[] {
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  if (domain === "shop") {
    assertReleaseAvailable(shopTaxonomyData.release, accessMode, runtimeEnvironment)
    return listChildren(shopTaxonomyData.categories, parentKey, locale)
  }
  const data = serviceTaxonomyFor(accessMode)
  assertReleaseAvailable(data.release, accessMode, runtimeEnvironment)
  return listChildren(data.categories, parentKey, locale)
}

export function getTaxonomyBreadcrumb(
  domain: TaxonomyDomain,
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode = "published-only"
): readonly CategoryDisplayNode[] {
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  if (domain === "shop") {
    assertReleaseAvailable(shopTaxonomyData.release, accessMode, runtimeEnvironment)
    return buildBreadcrumb(shopTaxonomyData.categories, categoryKey, locale)
  }
  const data = serviceTaxonomyFor(accessMode)
  assertReleaseAvailable(data.release, accessMode, runtimeEnvironment)
  return buildBreadcrumb(data.categories, categoryKey, locale)
}

export function assertServicesTaxonomyAccess(
  accessMode: TaxonomyAccessMode
): void {
  try {
    const data = serviceTaxonomyFor(accessMode)
    assertReleaseAvailable(
      data.release,
      accessMode,
      resolveTrustedRuntimeEnvironment()
    )
  } catch (error) {
    if (error instanceof TaxonomyReleaseUnavailableError) {
      throw error
    }
    throw error
  }
}
