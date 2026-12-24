import { describe, expect, it } from "vitest"

import { validatePrivateInquiryMessageBody } from "@/lib/domain/conversations/private-inquiry-contact-policy"

describe("B1 private inquiry contact policy", () => {
  it("allows deliberate private contact for scoping", () => {
    const allowed = [
      "You can reach me at ahmed@example.com for project scoping.",
      "My phone is +966 50 123 4567 if you need clarification.",
      "You can reach me on WhatsApp for project scoping.",
      "Here is the Teams workspace link: https://teams.microsoft.com/l/meet/example",
      "My budget is 500 SAR for this phase.",
      "Can you integrate PayPal into my checkout flow?",
      "I need a bank transfer integration on the website.",
      "Please add IBAN validation to the checkout form.",
      "The app should show the customer's USDT balance.",
      "ميزانيتي ٥٠٠ ريال لهذه المرحلة.",
      "أحتاج تكامل التحويل البنكي في الموقع.",
      "هل يمكنك إضافة تكامل باي بال؟",
      "يمكنك التواصل معي على واتساب لنطاق المشروع.",
      "هذا رابط مساحة العمل على Teams: https://teams.microsoft.com/l/meet/example",
    ]
    for (const body of allowed) {
      expect(validatePrivateInquiryMessageBody(body, "test")).toEqual([])
    }
  })

  it("blocks off-platform payment diversion in English and Arabic", () => {
    const blocked = [
      "Please pay me through PayPal directly.",
      "Send the money to my bank account outside JNBK.",
      "Transfer to this IBAN SA0380000000608010167519",
      "Pay outside JNBK and we can start faster.",
      "Send USDT to my wallet address.",
      "Here is my payment link: https://pay.example/hidden",
      "ادفع لي عبر باي بال مباشرة",
      "حوالة بنكية إلى هذا الآيبان",
      "الدفع خارج JNBK",
      "أرسل المال إلى حسابي البنكي",
      "حوّل إلى هذا الآيبان SA0380000000608010167519",
      "أرسل USDT إلى محفظتي",
      "إليك رابط الدفع https://pay.example/hidden",
      "p.a.y me through P.a.y.P.a.l",
      "s e n d the m0ney to my bank account",
      "send U.S.D.T to my wallet address",
    ]
    for (const body of blocked) {
      const issues = validatePrivateInquiryMessageBody(body, "test")
      expect(issues.length).toBeGreaterThan(0)
      expect(
        issues.some((issue) => issue.code === "CONTACT_PAYMENT_REDIRECT")
      ).toBe(true)
      expect(JSON.stringify(issues)).not.toContain(body)
    }
  })
})
