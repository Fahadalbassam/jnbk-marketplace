import "server-only"

import type { Filter } from "mongodb"

import type { ListingDocument } from "@/lib/db/repositories/listing-document"
import { LISTING_DOCUMENT_SCHEMA_VERSION } from "@/lib/domain/shop/listing"
import type { ServiceGigHeadDocument } from "@/lib/db/repositories/service-gig-document"

/** Matches public marketplace listing eligibility (see public-listing.repository). */
export const WALLBOARD_PUBLISHED_LISTING_FILTER: Filter<ListingDocument> =
  Object.freeze({
    schemaVersion: LISTING_DOCUMENT_SCHEMA_VERSION,
    lifecycleState: "PUBLISHED",
    moderationState: "APPROVED",
    deletionState: "active",
    deletedAt: null,
    publishedAt: { $type: "date" },
    "taxonomyRelease.status": "published",
  })

/** Matches public service gig head eligibility (see service-gig.repository). */
export const WALLBOARD_PUBLISHED_SERVICE_FILTER: Filter<ServiceGigHeadDocument> =
  Object.freeze({
    visibilityState: "ACTIVE",
    adminSuppressionState: "NONE",
    activePublicationId: { $type: "string" },
    deletionState: "active",
    deletedAt: null,
  })

export const WALLBOARD_ACTIVE_USER_FILTER = Object.freeze({
  deletedAt: { $exists: false },
})
