"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CircleAlert } from "lucide-react"

import {
  acceptProviderAgreement,
  fetchProviderAgreement,
  hasCompleteAgreementLocales,
  refreshAgreementAcceptanceAuthority,
  type ProviderAgreementGetDto,
} from "@/components/jnbk/providers/onboarding/provider-agreement-client"
import { ProviderOnboardingActionRow, ProviderOnboardingBackButton } from "@/components/jnbk/providers/onboarding/provider-onboarding-shared"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldContent, FieldGroup, FieldLabel } from "@/components/ui/field"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { ProviderOnboardingCopy } from "@/lib/providers/onboarding/presentation"
import type { ProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"
import type { Locale } from "@/lib/i18n/locales"

type AgreementViewLocale = "en" | "ar"

function formatAgreementDate(value: string, locale: Locale): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-SA" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}

function AgreementContentText({
  content,
  viewLocale,
}: Readonly<{
  content: string
  viewLocale: AgreementViewLocale
}>) {
  return (
    <div
      className="whitespace-pre-wrap text-sm leading-7 text-foreground"
      dir={viewLocale === "ar" ? "rtl" : "ltr"}
      data-provider-agreement-content=""
    >
      {content}
    </div>
  )
}

function AgreementScrollPanel({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <ScrollArea
      className="h-[min(24rem,50vh)] overflow-hidden rounded-lg border"
      data-provider-agreement-scroll=""
    >
      <div className="p-4 pe-5">{children}</div>
    </ScrollArea>
  )
}

function AgreementMetadata({
  dictionary,
  locale,
  agreement,
}: Readonly<{
  dictionary: ProviderOnboardingCopy
  locale: Locale
  agreement: ProviderAgreementGetDto
}>) {
  if (!agreement.current) return null
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      <div className="space-y-1">
        <dt className="text-muted-foreground">
          {dictionary.providerOnboardingAgreementVersionLabel}
        </dt>
        <dd>{agreement.current.version}</dd>
      </div>
      <div className="space-y-1">
        <dt className="text-muted-foreground">
          {dictionary.providerOnboardingAgreementEffectiveDateLabel}
        </dt>
        <dd>{formatAgreementDate(agreement.current.effectiveAt, locale)}</dd>
      </div>
    </dl>
  )
}

export function ProviderOnboardingAgreementSection({
  locale,
  dictionary,
  projection,
  onProjectionChange,
  onBack,
}: Readonly<{
  locale: Locale
  dictionary: ProviderOnboardingCopy
  projection: ProviderOnboardingV1
  onProjectionChange: (projection: ProviderOnboardingV1) => void
  onBack: () => void
}>) {
  const idempotencyKeyRef = React.useRef<string | null>(null)
  const router = useRouter()
  const [agreement, setAgreement] = React.useState<ProviderAgreementGetDto | null>(
    null
  )
  const [loading, setLoading] = React.useState(true)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [viewLocale, setViewLocale] = React.useState<AgreementViewLocale>(
    locale === "ar" ? "ar" : "en"
  )
  const [checked, setChecked] = React.useState(false)
  const [accepting, setAccepting] = React.useState(false)
  const [staleMessage, setStaleMessage] = React.useState(false)
  const [uncertainMessage, setUncertainMessage] = React.useState(false)
  const [genericError, setGenericError] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false

    void fetchProviderAgreement().then((result) => {
      if (cancelled) return
      setLoading(false)
      if (!result.ok) {
        setAgreement(null)
        setLoadFailed(true)
        return
      }
      setAgreement(result.agreement)
    })

    return () => {
      cancelled = true
    }
  }, [])

  const reloadAgreement = React.useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    const result = await fetchProviderAgreement()
    setLoading(false)
    if (!result.ok) {
      setAgreement(null)
      setLoadFailed(true)
      return
    }
    setAgreement(result.agreement)
  }, [])

  const current = agreement?.current ?? null
  const completeLocales = hasCompleteAgreementLocales(current)
  const unavailable =
    loadFailed ||
    agreement?.readiness === "NO_CURRENT_AGREEMENT" ||
    agreement?.current === null
  const accepted = agreement?.acceptedCurrent === true
  const contentIncomplete = Boolean(current) && !completeLocales
  const acceptEnabled = completeLocales && checked && !accepting

  async function handleAccept() {
    if (!completeLocales || !checked || accepting) return
    if (idempotencyKeyRef.current === null) {
      idempotencyKeyRef.current = crypto.randomUUID()
    }
    setAccepting(true)
    setStaleMessage(false)
    setUncertainMessage(false)
    setGenericError(false)

    const acceptResult = await acceptProviderAgreement({
      version: current.version,
      contentHash: current.contentHash,
      idempotencyKey: idempotencyKeyRef.current,
    })

    if (!acceptResult.ok) {
      setAccepting(false)
      if (acceptResult.code === "PROVIDER_AGREEMENT_VERSION_STALE") {
        idempotencyKeyRef.current = null
        setChecked(false)
        setStaleMessage(true)
        await reloadAgreement()
        return
      }
      if (acceptResult.code === "PROVIDER_AGREEMENT_NOT_AVAILABLE") {
        idempotencyKeyRef.current = null
        setChecked(false)
        await reloadAgreement()
        return
      }
      if (acceptResult.retrySameKey) {
        setUncertainMessage(true)
        return
      }
      setGenericError(true)
      return
    }

    const refresh = await refreshAgreementAcceptanceAuthority({
      version: current.version,
      contentHash: current.contentHash,
    })
    setAccepting(false)

    if (!refresh.ok) {
      setUncertainMessage(true)
      return
    }

    idempotencyKeyRef.current = null
    setChecked(false)
    setAgreement(refresh.agreement)
    onProjectionChange(refresh.projection)
    if (refresh.projection.status === "COMPLETED") {
      router.replace(`/${locale}/dashboard/services`)
    }
  }

  if (loading) {
    return (
      <div
        className="space-y-6"
        data-provider-onboarding-agreement=""
        aria-busy="true"
      >
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-32 w-full" />
        <span className="sr-only">{dictionary.providerOnboardingAgreementLoading}</span>
      </div>
    )
  }

  if (unavailable) {
    return (
      <div className="space-y-8" data-provider-onboarding-agreement="">
        <Alert>
          <CircleAlert aria-hidden="true" />
          <AlertTitle>
            {dictionary.providerOnboardingAgreementUnavailableTitle}
          </AlertTitle>
          <AlertDescription>
            {dictionary.providerOnboardingAgreementUnavailableDescription}
          </AlertDescription>
        </Alert>
        <ProviderOnboardingBackButton
          locale={locale}
          dictionary={dictionary}
          onBack={onBack}
        />
      </div>
    )
  }

  if (!agreement) {
    return null
  }

  return (
    <div className="space-y-8" data-provider-onboarding-agreement="">
      <AgreementMetadata
        dictionary={dictionary}
        locale={locale}
        agreement={agreement}
      />

      {accepted ? (
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="secondary" className="font-normal">
            {dictionary.providerOnboardingAgreementAcceptedLabel}
          </Badge>
          {agreement.acceptedAt ? (
            <p className="text-sm text-muted-foreground">
              {dictionary.providerOnboardingAgreementAcceptedOn.replace(
                "{date}",
                formatAgreementDate(agreement.acceptedAt, locale)
              )}
            </p>
          ) : null}
        </div>
      ) : null}

      {contentIncomplete ? (
        <>
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{dictionary.providerOnboardingErrorTitle}</AlertTitle>
            <AlertDescription>
              {dictionary.providerOnboardingAgreementContentUnavailable}
            </AlertDescription>
          </Alert>
          <ProviderOnboardingBackButton
            locale={locale}
            dictionary={dictionary}
            onBack={onBack}
          />
        </>
      ) : null}

      {completeLocales && current ? (
        <>
          <Tabs
            value={viewLocale}
            onValueChange={(value) => {
              if (value === "en" || value === "ar") {
                setViewLocale(value)
              }
            }}
          >
            <TabsList className="h-11 w-full gap-0 overflow-hidden rounded-lg p-0 sm:w-auto">
              <TabsTrigger
                value="en"
                className="h-11 min-h-11 flex-1 rounded-none border-transparent px-4 text-sm first:rounded-s-lg last:rounded-e-lg data-active:shadow-none"
              >
                {dictionary.providerOnboardingAgreementLanguageEnglish}
              </TabsTrigger>
              <TabsTrigger
                value="ar"
                className="h-11 min-h-11 flex-1 rounded-none border-transparent px-4 text-sm first:rounded-s-lg last:rounded-e-lg data-active:shadow-none"
              >
                {dictionary.providerOnboardingAgreementLanguageArabic}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="en" className="mt-4 text-sm">
              <AgreementScrollPanel>
                <AgreementContentText
                  content={current.contentByLocale.en}
                  viewLocale="en"
                />
              </AgreementScrollPanel>
            </TabsContent>
            <TabsContent value="ar" className="mt-4 text-sm">
              <AgreementScrollPanel>
                <AgreementContentText
                  content={current.contentByLocale.ar}
                  viewLocale="ar"
                />
              </AgreementScrollPanel>
            </TabsContent>
          </Tabs>

          {!accepted ? (
            <>
              {staleMessage ? (
                <Alert>
                  <CircleAlert aria-hidden="true" />
                  <AlertDescription>
                    {dictionary.providerOnboardingAgreementStaleMessage}
                  </AlertDescription>
                </Alert>
              ) : null}
              {uncertainMessage ? (
                <Alert>
                  <CircleAlert aria-hidden="true" />
                  <AlertDescription>
                    {dictionary.providerOnboardingAgreementUncertainMessage}
                  </AlertDescription>
                </Alert>
              ) : null}
              {genericError ? (
                <Alert variant="destructive">
                  <CircleAlert aria-hidden="true" />
                  <AlertTitle>{dictionary.providerOnboardingErrorTitle}</AlertTitle>
                  <AlertDescription>
                    {dictionary.providerOnboardingSaveError}
                  </AlertDescription>
                </Alert>
              ) : null}

              <FieldGroup className="mt-2">
                <Field orientation="horizontal">
                  <Checkbox
                    id="provider-agreement-accept"
                    checked={checked}
                    onCheckedChange={(value) => setChecked(value === true)}
                    disabled={accepting}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor="provider-agreement-accept">
                      {dictionary.providerOnboardingAgreementAcceptCheckbox}
                    </FieldLabel>
                  </FieldContent>
                </Field>
              </FieldGroup>

              <ProviderOnboardingActionRow
                locale={locale}
                dictionary={dictionary}
                showBack
                onBack={onBack}
                primaryLabel={
                  uncertainMessage
                    ? dictionary.retry
                    : dictionary.providerOnboardingAgreementAcceptAndContinue
                }
                onPrimary={() => {
                  void handleAccept()
                }}
                primaryDisabled={!acceptEnabled}
                backDisabled={accepting}
              />
            </>
          ) : null}
        </>
      ) : null}

      {accepted ? (
        <ProviderOnboardingBackButton
          locale={locale}
          dictionary={dictionary}
          onBack={onBack}
        />
      ) : null}

      <p className="sr-only" aria-live="polite">
        {projection.nextAction}
      </p>
    </div>
  )
}
