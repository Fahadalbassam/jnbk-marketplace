import "server-only"

import {
  handleSettlementBeneficiaryGet,
  handleSettlementBeneficiaryPost,
} from "@/lib/api/v1/account-settlement-beneficiary-route"

export const GET = handleSettlementBeneficiaryGet
export const POST = handleSettlementBeneficiaryPost
