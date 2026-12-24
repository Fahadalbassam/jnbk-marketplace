import { handleCheckoutMutation } from "@/lib/api/v1/managed-checkout-route"
export const runtime = "nodejs"
export async function POST(request: Request) {
  return handleCheckoutMutation(request)
}
