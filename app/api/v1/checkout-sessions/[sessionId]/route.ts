import "server-only"
import { handleCheckoutRead } from "@/lib/api/v1/managed-checkout-route"
type Context = Readonly<{ params: Promise<Readonly<{ sessionId: string }>> }>
export async function GET(request: Request, context: Context) {
  return handleCheckoutRead(
    request,
    "checkout",
    (await context.params).sessionId
  )
}
