import { handlePublicListingDetail } from "@/lib/api/v1/public-listing-detail"

type ListingDetailRouteContext = Readonly<{
  params: Promise<{ id: string }>
}>

export async function GET(
  request: Request,
  context: ListingDetailRouteContext
): Promise<Response> {
  const { id } = await context.params
  return handlePublicListingDetail(request, id)
}
