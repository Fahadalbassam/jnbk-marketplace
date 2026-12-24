import { handlePublicServiceMediaDelivery } from "@/lib/api/v1/public-service-media-delivery-route"

export async function GET(
  request: Request,
  context: Readonly<{ params: Promise<{ serviceId: string; mediaRef: string }> }>
): Promise<Response> {
  const { serviceId, mediaRef } = await context.params
  return handlePublicServiceMediaDelivery(request, serviceId, mediaRef)
}
