import "server-only"

import { connectMongo } from "@/lib/db/client"
import { loadConfig } from "@/lib/config"
import type { InternalUserId } from "@/lib/db/object-id"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"

export type ServiceInquiryContactAccess =
  "anonymous" | "owner" | "eligible" | "unavailable"

export async function resolveServiceInquiryContactAccess(
  serviceId: string,
  viewerUserId: InternalUserId | null
): Promise<ServiceInquiryContactAccess> {
  if (!viewerUserId) {
    return "anonymous"
  }
  try {
    const config = loadConfig()
    const client = await connectMongo()
    const service = await new ServiceGigRepository({
      db: client.db(config.mongodb.dbName),
    }).findPublicHeadCandidateByServiceId(
      {
        requestId: crypto.randomUUID(),
        correlationId: crypto.randomUUID(),
        actorUserId: viewerUserId,
        securityVersion: 1,
      },
      serviceId
    )
    if (!service.ok || !service.value) return "unavailable"
    return service.value.ownerUserId === viewerUserId ? "owner" : "eligible"
  } catch {
    return "unavailable"
  }
}
