import {
  getServicesReviewBriefData,
  getServicesReviewGigData,
  getServicesReviewTaxonomyData,
} from "@/lib/taxonomy/data/services-review-data"

export const reviewServiceTaxonomyData = getServicesReviewTaxonomyData()
export const reviewServiceGigData = getServicesReviewGigData()
export const reviewServiceBriefData = getServicesReviewBriefData()
