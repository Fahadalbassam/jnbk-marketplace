import { handlePublicServiceDetail } from "@/lib/api/v1/public-service-detail"

export async function GET(
  request: Request,
  context: Readonly<{ params: Promise<{ serviceId: string }> }>
): Promise<Response> {
  const { serviceId } = await context.params
  return handlePublicServiceDetail(request, serviceId)
}
