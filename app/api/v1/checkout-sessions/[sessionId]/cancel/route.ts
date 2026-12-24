import "server-only"
import { handleCheckoutMutation } from "@/lib/api/v1/managed-checkout-route"
type Context = Readonly<{ params: Promise<Readonly<{ sessionId: string }>> }>
export async function POST(request: Request, context: Context) {
  return handleCheckoutMutation(request, (await context.params).sessionId)
}
