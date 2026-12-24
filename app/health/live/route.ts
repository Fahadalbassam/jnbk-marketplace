export const dynamic = "force-dynamic"

import {
  HEALTH_CACHE_CONTROL,
  projectHealthLiveBody,
} from "@/lib/server/health-contract"

export async function GET(): Promise<Response> {
  return Response.json(projectHealthLiveBody(), {
    status: 200,
    headers: {
      "cache-control": HEALTH_CACHE_CONTROL,
    },
  })
}
