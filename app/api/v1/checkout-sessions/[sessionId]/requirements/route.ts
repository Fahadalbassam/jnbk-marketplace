import { handleRequirementsRead } from "@/lib/api/v1/requirements-route"
export const dynamic = "force-dynamic"
export async function GET(
  request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await context.params
  return handleRequirementsRead(request, "checkout", sessionId)
}
