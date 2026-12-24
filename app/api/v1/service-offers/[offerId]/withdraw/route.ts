import "server-only"
import { handleManagedOfferMutation } from "@/lib/api/v1/managed-offer-route"
type Context = Readonly<{ params: Promise<Readonly<{ offerId: string }>> }>
export async function POST(request: Request, context: Context) {
  return handleManagedOfferMutation(request, {
    kind: "withdraw",
    id: (await context.params).offerId,
  })
}
