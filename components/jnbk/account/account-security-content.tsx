import Link from "next/link"
import { CircleMinus, KeyRound, ShieldCheck } from "lucide-react"

import { AccountPhoneVerificationSection } from "@/components/jnbk/account/account-phone-verification-section"
import { selectPhoneVerificationCopy } from "@/components/jnbk/account/phone-verification-copy"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { JNBKFormSection } from "@/components/jnbk/jnbk-form-section"
import { buttonVariants } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import type { CredentialMethodSummaryV1 } from "@/lib/account/credential-method"
import { buildAuth0PasswordChangeUrl } from "@/lib/auth/password-change-url"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import type { Dictionary } from "@/lib/i18n/dictionary"
import type { Locale } from "@/lib/i18n/locales"
import { cn } from "@/lib/utils"

function credentialMethodLabel(
  dictionary: Dictionary,
  method: CredentialMethodSummaryV1["credentialMethod"]
): string {
  const labels: Record<CredentialMethodSummaryV1["credentialMethod"], string> =
    {
      password: dictionary.credentialMethodPassword,
      google: dictionary.credentialMethodGoogle,
      apple: dictionary.credentialMethodApple,
      microsoft: dictionary.credentialMethodMicrosoft,
      passkey: dictionary.credentialMethodPasskey,
      federated: dictionary.credentialMethodFederated,
      unknown: dictionary.credentialMethodUnknown,
    }
  return labels[method]
}

export function AccountSecurityContent({
  locale,
  dictionary,
  credentialMethod,
  auth0Config,
}: {
  locale: Locale
  dictionary: Dictionary
  credentialMethod: CredentialMethodSummaryV1
  auth0Config: EnabledAuth0Config | null
}) {
  const passwordChangeUrl =
    auth0Config && credentialMethod.canUsePasswordLogin
      ? buildAuth0PasswordChangeUrl(auth0Config)
      : null

  return (
    <WorkspaceCard>
      <CardContent className="grid gap-0">
        <div className="flex gap-3 border-b border-[var(--marketplace-border)] py-4 first:pt-0">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <JNBKFormSection title={dictionary.accountSecurityCredentialMethod}>
            <p className="text-sm">
              {credentialMethodLabel(
                dictionary,
                credentialMethod.credentialMethod
              )}
            </p>
          </JNBKFormSection>
        </div>
        <div className="flex gap-3 border-b border-[var(--marketplace-border)] py-4">
          <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <JNBKFormSection
            title={dictionary.accountSecurityPasswordLogin}
            description={
              passwordChangeUrl
                ? dictionary.accountSecurityChangePasswordDescription
                : dictionary.accountSecurityPasswordUnavailable
            }
          >
            {passwordChangeUrl ? (
              <Link
                href={passwordChangeUrl}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "min-h-11 no-underline"
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                {dictionary.accountSecurityChangePassword}
              </Link>
            ) : null}
          </JNBKFormSection>
        </div>
        <AccountPhoneVerificationSection
          locale={locale}
          copy={selectPhoneVerificationCopy(dictionary)}
        />
        <div className="flex gap-3 border-b border-[var(--marketplace-border)] py-4">
          <CircleMinus
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          />
          <JNBKFormSection
            title={dictionary.accountSecurityPasskeys}
            description={dictionary.accountSecurityFeatureUnavailable}
          >
            {null}
          </JNBKFormSection>
        </div>
        <div className="flex gap-3 pt-4">
          <CircleMinus
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          />
          <JNBKFormSection
            title={dictionary.accountSecurityMfa}
            description={dictionary.accountSecurityFeatureUnavailable}
          >
            {null}
          </JNBKFormSection>
        </div>
      </CardContent>
    </WorkspaceCard>
  )
}
