import { handleSocketTicket } from "@/lib/api/v1/socket-ticket-route"

export const runtime = "nodejs"
export async function POST(request: Request): Promise<Response> {
  return handleSocketTicket(request)
}
