import { handleCheckoutRead } from "@/lib/api/v1/managed-checkout-route"
export const runtime = "nodejs"
export async function GET(
  request: Request,
  context: { params: Promise<{ serviceId: string }> }
) {
  return handleCheckoutRead(
    request,
    "selection",
    (await context.params).serviceId
  )
}
