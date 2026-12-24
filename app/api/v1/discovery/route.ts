import { handlePublicDiscovery } from "@/lib/api/v1/public-discovery"

export async function GET(request: Request): Promise<Response> {
  return handlePublicDiscovery(request)
}
