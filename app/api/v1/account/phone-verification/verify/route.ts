import "server-only"

import { createAccountPhoneVerificationVerifyHandler } from "@/lib/api/v1/account-phone-verification-route-handlers"

export const POST = createAccountPhoneVerificationVerifyHandler()
