import { handleRequirementsMutation } from "@/lib/api/v1/requirements-route"
export const dynamic = "force-dynamic"
export async function POST(
  request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await context.params
  return handleRequirementsMutation(request, "start", sessionId)
}
