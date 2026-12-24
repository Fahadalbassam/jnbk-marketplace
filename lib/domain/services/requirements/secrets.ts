/** Bounded high-confidence rejection. Never return a candidate, match or rule. */
function normalized(value: string): string {
  return value
    .slice(0, 20000)
    .normalize("NFKC")
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/gu, (c) =>
      String(c.charCodeAt(0) - (c.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660))
    )
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, "")
    .replace(/[\p{Z}\t]+/gu, " ")
}
const credential =
  "(?:passwords?|passcodes?|one[- ]time (?:codes?|passwords?)|otps?|mfa codes?|recovery codes?|api (?:keys?|secrets?|tokens?)|access tokens?|refresh tokens?|session (?:cookies?|tokens?)|oauth client secrets?|private (?:keys?|signing keys?)|seed phrases?|cvvs?|cvcs?|card (?:pins?|numbers?|details)|bank (?:logins?|passwords?)|merchant secrets?|database passwords?|cloud credentials?|(?:aws|cloud) access keys?|env files?)"
const requestPattern = new RegExp(
  `\\b(?:send|share|provide|enter|paste|upload|give|supply|submit|disclose|tell|type|write|list)\\b[^!?\\n]{0,80}\\b(?:your |the |a )?${credential}\\b`,
  "iu"
)
const questionPattern = new RegExp(
  `\\bwhat(?: (?:is|are)|['’]s) (?:your|the) ${credential}(?:[?.!]|$|\\s+(?:for|to)\\b)`,
  "iu"
)
const arabicRequest =
  /(?:أرسل|ارسل|شارك|زو[ّ]?د|قدم|قدّم|أدخل|ادخل|الصق|أعطني|اعطني|اكتب|أكتب|اذكر|أذكر|أدرج|ادرج|ما هي|ما هو)[^.!?\n]{0,80}(?:(?:كلم[ةه]|كلمات) (?:المرور|السر)|(?:رمز|رموز) (?:التحقق|الدخول|الاسترداد|المصادقة)|مفتاح (?:خاص|سري)|مفاتيح (?:خاصة|سرية|التوقيع)|بيانات الدخول|(?:عبارة|عبارات) الاسترداد|الرقم السري|(?:الأرقام|الارقام) السرية|(?:مفتاح|مفاتيح) (?:API|الواجهة|الوصول)|بيانات (?:البطاقة|البطاقات)|رقم البطاقة|(?:أرقام|ارقام) البطاقات)/iu
export function requestsProhibitedCredential(text: string): boolean {
  const value = normalized(text)
  return (
    requestPattern.test(value) ||
    questionPattern.test(value) ||
    arabicRequest.test(value)
  )
}
const assignment =
  /\b(?:[a-z0-9_]*(?:password|passwd|secret|api[_ -]?(?:key|token)|(?:secret[_ -]?)?access[_ -]?key(?:[_ -]?id)?|access[_ -]?token|refresh[_ -]?token|session[_ -]?(?:cookie|token)|private[_ -]?key)|otp|mfa[_ -]?code|recovery[_ -]?code|seed[_ -]?phrase|cvv|cvc|card[_ -]?pin|bank[_ -]?(?:login|password))\s*(?:=|:|\bis\b)\s*["']?[^\s"']{3,}/iu
export function containsRecognizableSecret(text: string): boolean {
  const value = normalized(text)
  if (
    assignment.test(value) ||
    /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/u.test(value)
  )
    return true
  if (
    /\b(?:Bearer\s+[a-z0-9._~+\/-]{16,}|eyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}|AKIA[A-Z0-9]{16}|gh[pousr]_[a-z0-9]{24,}|sk_(?:live|test)_[a-z0-9]{16,})\b/iu.test(
      value
    )
  )
    return true
  if (
    /(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql):\/\/[^\s/@:]+:[^\s/@]{3,}@/iu.test(
      value
    )
  )
    return true
  if (
    /\b(?:password|passcode|otp|mfa code|recovery code|cvv|cvc|card pin)\s+(?:is\s+)?[0-9]{3,10}\b/iu.test(
      value
    )
  )
    return true
  if (
    /(?:كلم[ةه] المرور|رمز التحقق|الرقم السري|المفتاح السري)\s*(?:[:=]|هو|هي)\s*\S{3,}/u.test(
      value
    )
  )
    return true
  // Luhn-valid full card numbers only; ordinary dates/version numbers remain text.
  const candidates = value.match(/\b(?:[0-9][ -]?){12,18}[0-9]\b/gu) ?? []
  return candidates.slice(0, 100).some((candidate) => {
    const digits = candidate.replace(/\D/gu, "")
    if (
      digits.length < 13 ||
      digits.length > 19 ||
      /^([0-9])\1+$/u.test(digits)
    )
      return false
    let sum = 0
    for (let i = digits.length - 1, j = 0; i >= 0; i--, j++) {
      let n = Number(digits[i])
      if (j % 2) {
        n *= 2
        if (n > 9) n -= 9
      }
      sum += n
    }
    return sum % 10 === 0
  })
}
