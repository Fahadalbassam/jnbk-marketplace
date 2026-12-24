import "server-only"
import { handleManagedOfferRead } from "@/lib/api/v1/managed-offer-route"
type Context = Readonly<{ params: Promise<Readonly<{ offerId: string }>> }>
export async function GET(request: Request, context: Context) {
  return handleManagedOfferRead(
    request,
    "offer",
    (await context.params).offerId
  )
}
