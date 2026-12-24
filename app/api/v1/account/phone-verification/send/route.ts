import "server-only"

import { createAccountPhoneVerificationSendHandler } from "@/lib/api/v1/account-phone-verification-route-handlers"

export const POST = createAccountPhoneVerificationSendHandler()
