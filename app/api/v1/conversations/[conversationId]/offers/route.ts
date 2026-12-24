import "server-only"
import {
  handleManagedOfferRead,
  handleManagedOfferMutation,
} from "@/lib/api/v1/managed-offer-route"
type Context = Readonly<{
  params: Promise<Readonly<{ conversationId: string }>>
}>
export async function GET(request: Request, context: Context) {
  return handleManagedOfferRead(
    request,
    "list",
    (await context.params).conversationId
  )
}
export async function POST(request: Request, context: Context) {
  return handleManagedOfferMutation(request, {
    kind: "create",
    id: (await context.params).conversationId,
  })
}
