export const dynamic = "force-dynamic"

import "server-only"

import {
  HEALTH_CACHE_CONTROL,
  projectHealthReadyBody,
} from "@/lib/server/health-contract"
import { evaluateReadiness } from "@/lib/server/readiness"

export async function GET(): Promise<Response> {
  const evaluation = await evaluateReadiness()
  const ready = evaluation.ready

  return Response.json(projectHealthReadyBody(ready), {
    status: ready ? 200 : 503,
    headers: {
      "cache-control": HEALTH_CACHE_CONTROL,
    },
  })
}
