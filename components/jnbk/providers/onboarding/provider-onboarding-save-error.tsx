"use client"

import { CircleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import type { ProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"

export function ProviderOnboardingSaveErrorAlert({
  dictionary,
}: Readonly<{
  dictionary: ProviderOnboardingCopy
}>) {
  return (
    <Alert variant="destructive" className="mb-6" role="alert">
      <CircleAlert aria-hidden="true" />
      <AlertTitle>{dictionary.providerOnboardingErrorTitle}</AlertTitle>
      <AlertDescription>{dictionary.providerOnboardingSaveError}</AlertDescription>
    </Alert>
  )
}
