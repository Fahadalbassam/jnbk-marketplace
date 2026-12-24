import { handleRequirementsMutation } from "@/lib/api/v1/requirements-route"
export const dynamic = "force-dynamic"
export async function POST(
  request: Request,
  context: { params: Promise<{ briefId: string }> }
) {
  const { briefId } = await context.params
  return handleRequirementsMutation(request, "withdraw", briefId)
}
