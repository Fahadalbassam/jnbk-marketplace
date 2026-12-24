import "server-only"

import type { ListingTaxonomyRelease } from "@/lib/domain/shop/listing"
import { resolveShopListingWizard } from "@/lib/taxonomy/shop"
import { shopTaxonomyData } from "@/lib/taxonomy/data/shop-data"

/**
 * Proves that a stored listing points at the currently available published
 * Shop taxonomy and at a selectable leaf. Candidate-review data is never used.
 */
export function isPublishedShopListingCategory(
  categoryKey: string,
  release: ListingTaxonomyRelease
): boolean {
  if (
    release.status !== "published" ||
    release.id !== shopTaxonomyData.release.id ||
    release.version !== shopTaxonomyData.release.version
  ) {
    return false
  }

  const wizard = resolveShopListingWizard(categoryKey, "en", "published-only")
  return (
    wizard.releaseStatus === "published" &&
    wizard.releaseId === release.id &&
    wizard.category.key === categoryKey &&
    wizard.category.isLeaf &&
    wizard.category.selectable
  )
}
