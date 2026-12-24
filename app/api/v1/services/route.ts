import { handlePublicServicesList } from "@/lib/api/v1/public-services"

export async function GET(request: Request): Promise<Response> {
  return handlePublicServicesList(request)
}
