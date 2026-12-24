"use client"
import * as React from "react"
import Link from "next/link"
import { LockKeyholeIcon, FileTextIcon } from "lucide-react"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card"
import {
  Field,
  FieldSet,
  FieldLegend,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import {
  REQUIREMENTS_UI_COPY,
  REQUIREMENTS_LEGAL_COPY,
  requirementsErrorCopy,
} from "@/lib/i18n/requirements"
import type { Locale } from "@/lib/i18n/locales"
import type {
  RequirementsClientDto,
  RequirementsAnswer,
  RequirementsOperation,
} from "@/lib/contracts/services/managed-requirements-v2"
import {
  invalidRequirementsFields,
  readRequirementsCheckout,
  newRequirementsCommand,
  executeRequirements,
  restoreRequirementsCommand,
  type PendingRequirementsCommand,
} from "@/features/checkout/requirements/requirements-api-client"

type Definition = RequirementsClientDto["definitions"][number]
function answered(answer: RequirementsAnswer | undefined) {
  if (!answer) return false
  const v = answer.value
  return v.kind === "text" || v.kind === "integer"
    ? Boolean(v.value.trim())
    : v.kind === "multi"
      ? v.optionKeys.length > 0
      : v.kind === "upload_ids"
        ? v.uploadIds.length > 0
        : true
}
function RequirementControl({
  field,
  answer,
  locale,
  disabled,
  readOnly = false,
  error,
  onChange,
}: {
  field: Definition
  answer: RequirementsAnswer | undefined
  locale: Locale
  disabled: boolean
  readOnly?: boolean
  error: boolean
  onChange: (value: RequirementsAnswer["value"] | null) => void
}) {
  const c = REQUIREMENTS_UI_COPY[locale],
    id = `requirement-${field.displayOrder}`,
    descriptionId = `${id}-description`,
    errorId = `${id}-error`,
    v = answer?.value
  const description = [
    field.help?.[locale],
    field.constraints.minLength
      ? `${c.minimum}: ${field.constraints.minLength}`
      : null,
    field.constraints.maxLength !== null
      ? `${c.length}: ${field.constraints.maxLength}`
      : null,
    field.constraints.maxItems !== null
      ? `${c.items}: ${field.constraints.maxItems}`
      : null,
    field.inputType === "integer"
      ? `${c.range}: ${field.constraints.minimumInteger} – ${field.constraints.maximumInteger}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ")
  const common = {
    id,
    disabled,
    "aria-invalid": error,
    "aria-describedby": `${descriptionId}${error ? ` ${errorId}` : ""}`,
    "aria-required": field.required,
  }
  const label = field.labels?.[locale] ?? field.prompt
  if (field.inputType === "upload_ids")
    return (
      <Field>
        <FieldLabel>
          {label} · {field.required ? c.required : c.optional}
        </FieldLabel>
        <Alert>
          <FileTextIcon aria-hidden="true" />
          <AlertTitle>{c.fileUnavailable}</AlertTitle>
          <AlertDescription>
            {field.required ? c.fileRequired : c.fileOptional}
          </AlertDescription>
        </Alert>
      </Field>
    )
  const group =
    field.inputType === "boolean" ||
    field.inputType === "single" ||
    field.inputType === "multi"
  const control =
    field.inputType === "text" ? (
      <Textarea
        {...common}
        disabled={disabled && !readOnly}
        readOnly={readOnly}
        dir="auto"
        autoComplete="off"
        value={v?.kind === "text" ? v.value : ""}
        maxLength={field.constraints.maxLength ?? 20000}
        onChange={(e) =>
          onChange(
            e.target.value ? { kind: "text", value: e.target.value } : null
          )
        }
      />
    ) : field.inputType === "integer" ? (
      <Input
        {...common}
        disabled={disabled && !readOnly}
        readOnly={readOnly}
        dir="ltr"
        pattern="-?(0|[1-9][0-9]*)"
        maxLength={20}
        inputMode="numeric"
        autoComplete="off"
        value={v?.kind === "integer" ? v.value : ""}
        onChange={(e) =>
          onChange(
            e.target.value ? { kind: "integer", value: e.target.value } : null
          )
        }
      />
    ) : field.inputType === "multi" ? (
      <FieldGroup>
        {field.options.map((o, i) => (
          <Field key={o.key} orientation="horizontal">
            <Checkbox
              id={`${id}-${i}`}
              disabled={disabled}
              checked={v?.kind === "multi" && v.optionKeys.includes(o.key)}
              onCheckedChange={(checked) => {
                const keys = v?.kind === "multi" ? v.optionKeys : []
                onChange({
                  kind: "multi",
                  optionKeys: checked
                    ? [...keys, o.key]
                    : keys.filter((k) => k !== o.key),
                })
              }}
            />
            <FieldLabel htmlFor={`${id}-${i}`}>{o.labels[locale]}</FieldLabel>
          </Field>
        ))}
      </FieldGroup>
    ) : (
      <RadioGroup
        {...common}
        value={
          v?.kind === "boolean"
            ? String(v.value)
            : v?.kind === "single"
              ? v.optionKey
              : null
        }
        onValueChange={(value) => {
          if (typeof value === "string")
            onChange(
              field.inputType === "boolean"
                ? { kind: "boolean", value: value === "true" }
                : { kind: "single", optionKey: value }
            )
        }}
      >
        {(field.inputType === "boolean"
          ? [
              {
                key: "true",
                labels: {
                  en: REQUIREMENTS_UI_COPY.en.yes,
                  ar: REQUIREMENTS_UI_COPY.ar.yes,
                },
              },
              {
                key: "false",
                labels: {
                  en: REQUIREMENTS_UI_COPY.en.no,
                  ar: REQUIREMENTS_UI_COPY.ar.no,
                },
              },
            ]
          : field.options
        ).map((o, i) => (
          <Field key={o.key} orientation="horizontal">
            <RadioGroupItem value={o.key} id={`${id}-${i}`} />
            <FieldLabel htmlFor={`${id}-${i}`}>{o.labels[locale]}</FieldLabel>
          </Field>
        ))}
      </RadioGroup>
    )
  const footer = (
    <>
      <FieldDescription id={descriptionId}>{description}</FieldDescription>
      {error && (
        <FieldError id={errorId}>
          {answer ? c.fieldInvalid : c.requiredError}
        </FieldError>
      )}
      {!field.required && group && (
        <Button
          variant="ghost"
          type="button"
          disabled={disabled || !answer}
          onClick={() => onChange(null)}
        >
          {c.clear}
        </Button>
      )}
    </>
  )
  return group ? (
    <FieldSet
      disabled={disabled}
      aria-describedby={descriptionId}
      data-invalid={error}
    >
      <FieldLegend>
        {label} · {field.required ? c.required : c.optional}
      </FieldLegend>
      {control}
      {footer}
    </FieldSet>
  ) : (
    <Field data-invalid={error} data-disabled={disabled && !readOnly}>
      <FieldLabel htmlFor={id}>
        <span dir="auto">{label}</span>
        <span>{field.required ? c.required : c.optional}</span>
      </FieldLabel>
      {control}
      {footer}
    </Field>
  )
}
export function RequirementsWorkspace({
  sessionId,
  locale,
}: {
  sessionId: string
  locale: Locale
}) {
  const c = REQUIREMENTS_UI_COPY[locale],
    legal = REQUIREMENTS_LEGAL_COPY[locale],
    storageKey = `jnbk.requirements.command.v2.${sessionId}`
  const [data, setData] = React.useState<RequirementsClientDto | null>(null),
    [answers, setAnswers] = React.useState<RequirementsAnswer[]>([]),
    [loading, setLoading] = React.useState(true),
    [error, setError] = React.useState<string | null>(null),
    [busy, setBusy] = React.useState(false),
    [pending, setPending] = React.useState<PendingRequirementsCommand | null>(
      null
    ),
    [invalidPending, setInvalidPending] = React.useState(false),
    [confirm, setConfirm] = React.useState(false),
    [showMissing, setShowMissing] = React.useState(false),
    [saved, setSaved] = React.useState(false),
    [epoch, refresh] = React.useReducer((n) => n + 1, 0)
  const busyRef = React.useRef(false)
  React.useEffect(() => {
    const controller = new AbortController()
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return
      try {
        const raw = sessionStorage.getItem(storageKey),
          command = restoreRequirementsCommand(raw, sessionId)
        setPending(command)
        setInvalidPending(Boolean(raw && !command))
        if (raw && !command) setError(c.invalidPending)
        else if (command) setError(c.uncertain)
      } catch {
        setError(c.storage)
      }
    })
    void readRequirementsCheckout(sessionId, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        setLoading(false)
        if (result.ok) {
          setData(result.value)
          setAnswers(result.value.answers)
        } else {
          setData(null)
          setError(requirementsErrorCopy(result.code, locale))
        }
      }
    )
    return () => controller.abort()
  }, [
    sessionId,
    storageKey,
    epoch,
    locale,
    c.storage,
    c.uncertain,
    c.invalidPending,
  ])
  const invalidFields = data
    ? invalidRequirementsFields(data.definitions, answers)
    : []
  const recoveryBlocked = Boolean(pending) || invalidPending
  const dirty = data
    ? JSON.stringify(answers) !== JSON.stringify(data.answers)
    : false
  async function send(command: PendingRequirementsCommand) {
    if (busyRef.current) return
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(command))
    } catch {
      setError(c.storage)
      return
    }
    busyRef.current = true
    setBusy(true)
    setPending(command)
    setError(null)
    const result = await executeRequirements(command)
    busyRef.current = false
    setBusy(false)
    if (result.ok) {
      try {
        sessionStorage.removeItem(storageKey)
      } catch {
        setError(c.storage)
        return
      }
      setPending(null)
      setConfirm(false)
      setSaved(command.operation === "save")
      setShowMissing(false)
      setLoading(true)
      refresh()
    } else {
      setError(
        result.uncertain
          ? c.uncertain
          : requirementsErrorCopy(result.code, locale)
      )
      if (!result.uncertain) {
        try {
          sessionStorage.removeItem(storageKey)
          setPending(null)
        } catch {
          setError(c.storage)
        }
      }
    }
  }
  function command(operation: RequirementsOperation) {
    if (!data || recoveryBlocked || busyRef.current) return
    if (
      (operation === "save" || operation === "submit") &&
      invalidFields.length
    ) {
      setShowMissing(true)
      setError(c.fieldInvalid)
      return
    }
    if (operation === "submit") {
      setShowMissing(true)
      if (
        data.definitions.some(
          (d) =>
            d.required &&
            !answered(answers.find((a) => a.definitionKey === d.definitionKey))
        )
      ) {
        setError(c.incomplete)
        return
      }
      if (dirty) {
        setError(c.unsaved)
        return
      }
    }
    const body =
      operation === "start"
        ? { expectedCheckoutVersion: data.checkoutVersion }
        : operation === "save"
          ? { expectedVersion: data.version, answers }
          : operation === "submit"
            ? {
                expectedVersion: data.version,
                expectedNoticeVersion: data.copy.collectionNoticeVersion,
                expectedDeclarationVersion:
                  data.copy.submissionDeclarationVersion,
              }
            : { expectedVersion: data.version }
    try {
      void send(
        newRequirementsCommand(
          operation,
          operation === "start" ? sessionId : data.briefId!,
          sessionId,
          body
        )
      )
    } catch (error) {
      setError(
        error instanceof Error && error.message === "PROHIBITED_CONTENT"
          ? c.secret
          : c.error
      )
    }
  }
  const disabled = busy || recoveryBlocked || !data?.canSave
  const state =
    data?.state === "WITHDRAWN"
      ? c.withdrawn
      : data?.state === "SUBMITTED"
        ? c.ready
        : data?.state === "DRAFT"
          ? data.latestSubmission
            ? c.amendment
            : c.draft
          : data?.readiness === "NOT_REQUIRED"
            ? c.notRequired
            : c.notStarted
  const unavailable =
    data &&
    [
      "POLICY_UNAVAILABLE",
      "CHECKOUT_UNAVAILABLE",
      "PROHIBITED_REQUIREMENT",
      "PAYMENT_STATE_LOCKED",
    ].includes(data.readiness)
      ? requirementsErrorCopy(data.readiness, locale)
      : null
  return (
    <div
      className="mx-auto w-full max-w-5xl space-y-5"
      dir={locale === "ar" ? "rtl" : "ltr"}
      data-requirements-workspace
      data-requirements-state={data?.readiness ?? "loading"}
    >
      <Button
        nativeButton={false}
        variant="outline"
        render={
          <Link href={`/${locale}/dashboard/services/checkout/${sessionId}`} />
        }
      >
        {c.back}
      </Button>
      {loading ? (
        <Card aria-busy="true" aria-label={c.loading}>
          <CardHeader>
            <Skeleton className="h-5 w-48 motion-reduce:animate-none" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-24 motion-reduce:animate-none" />
            <Skeleton className="h-24 motion-reduce:animate-none" />
          </CardContent>
        </Card>
      ) : (
        <>
          {error && (
            <Alert variant="destructive">
              <AlertTitle>{error}</AlertTitle>
              <AlertDescription>
                {invalidPending ? (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      try {
                        sessionStorage.removeItem(storageKey)
                        setInvalidPending(false)
                        setError(null)
                        setLoading(true)
                        refresh()
                      } catch {
                        setError(c.storage)
                      }
                    }}
                  >
                    {c.discardPending}
                  </Button>
                ) : pending ? (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void send(pending)}
                  >
                    {c.retry}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setError(null)
                      setLoading(true)
                      refresh()
                    }}
                  >
                    {c.refresh}
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
          {data && (
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <Card>
                <CardHeader>
                  <CardTitle>{c.fields}</CardTitle>
                  <CardDescription>{state}</CardDescription>
                  <Badge variant="secondary">
                    <LockKeyholeIcon aria-hidden="true" />
                    {c.private}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-6">
                  {unavailable && (
                    <Alert>
                      <AlertDescription>{unavailable}</AlertDescription>
                    </Alert>
                  )}
                  {data.readiness === "NOT_REQUIRED" && (
                    <Alert>
                      <AlertTitle>{c.notRequired}</AlertTitle>
                      <AlertDescription>{c.notRequiredHelp}</AlertDescription>
                    </Alert>
                  )}
                  {data.latestSubmission && (
                    <Alert>
                      <AlertTitle>
                        {c.revision} {data.latestSubmission.revision}
                      </AlertTitle>
                      <AlertDescription>{c.readyHelp}</AlertDescription>
                    </Alert>
                  )}
                  {data.briefId ? (
                    <form
                      id="requirements-form"
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault()
                        command("save")
                      }}
                    >
                      <FieldGroup>
                        {data.definitions.map((field) => (
                          <RequirementControl
                            key={field.definitionKey}
                            field={field}
                            answer={answers.find(
                              (a) => a.definitionKey === field.definitionKey
                            )}
                            locale={locale}
                            disabled={disabled}
                            readOnly={
                              data.state === "SUBMITTED" ||
                              data.state === "WITHDRAWN"
                            }
                            error={
                              showMissing &&
                              (invalidFields.includes(field.definitionKey) ||
                                (field.required &&
                                  !answered(
                                    answers.find(
                                      (a) =>
                                        a.definitionKey === field.definitionKey
                                    )
                                  )))
                            }
                            onChange={(value) => {
                              setSaved(false)
                              setAnswers((previous) =>
                                data.definitions.flatMap((d) => {
                                  if (d.definitionKey === field.definitionKey)
                                    return value
                                      ? [
                                          {
                                            definitionKey: d.definitionKey,
                                            value,
                                          },
                                        ]
                                      : []
                                  const existing = previous.find(
                                    (a) => a.definitionKey === d.definitionKey
                                  )
                                  return existing ? [existing] : []
                                })
                              )
                            }}
                          />
                        ))}
                      </FieldGroup>
                    </form>
                  ) : data.definitions.length > 0 ? (
                    <FieldGroup>
                      {data.definitions.map((d) => (
                        <Field key={d.definitionKey}>
                          <FieldLabel>
                            <span dir="auto">
                              {d.labels?.[locale] ?? d.prompt}
                            </span>
                            <Badge variant="outline">
                              {d.required ? c.required : c.optional}
                            </Badge>
                          </FieldLabel>
                          {d.inputType === "upload_ids" && (
                            <FieldDescription>
                              {c.fileUnavailable}{" "}
                              {d.required ? c.fileRequired : c.fileOptional}
                            </FieldDescription>
                          )}
                        </Field>
                      ))}
                    </FieldGroup>
                  ) : null}
                  {data.state === "DRAFT" && (
                    <div className="space-y-3 text-sm">
                      <p>{legal.declaration}</p>
                      <p className="text-muted-foreground">{legal.effect}</p>
                    </div>
                  )}
                  <p role="status" className="text-sm text-muted-foreground">
                    {busy ? (
                      <>
                        <Spinner
                          aria-label={c.saving}
                          className="inline motion-reduce:animate-none"
                        />{" "}
                        {c.saving}
                      </>
                    ) : saved ? (
                      c.saved
                    ) : dirty ? (
                      c.unsaved
                    ) : null}
                  </p>
                </CardContent>
                <CardFooter className="flex-wrap gap-2">
                  {data.canStart && (
                    <Button
                      disabled={busy || recoveryBlocked}
                      onClick={() => command("start")}
                    >
                      {c.start}
                    </Button>
                  )}
                  {data.canSave && (
                    <>
                      <Button
                        variant="outline"
                        type="submit"
                        form="requirements-form"
                        disabled={busy || recoveryBlocked}
                      >
                        {c.save}
                      </Button>
                      <Button
                        disabled={
                          busy ||
                          recoveryBlocked ||
                          dirty ||
                          data.readiness === "ATTACHMENT_PURPOSE_UNAVAILABLE"
                        }
                        onClick={() => command("submit")}
                      >
                        {c.submit}
                      </Button>
                    </>
                  )}
                  {data.canAmend && (
                    <Button
                      disabled={busy || recoveryBlocked}
                      onClick={() => command("amend")}
                    >
                      {c.amend}
                    </Button>
                  )}
                  {data.canWithdraw && (
                    <AlertDialog
                      open={confirm}
                      onOpenChange={(open) => {
                        if (!recoveryBlocked) setConfirm(open)
                      }}
                    >
                      <AlertDialogTrigger
                        render={
                          <Button
                            variant="outline"
                            disabled={busy || recoveryBlocked}
                          />
                        }
                      >
                        {c.withdraw}
                      </AlertDialogTrigger>
                      <AlertDialogContent dir={locale === "ar" ? "rtl" : "ltr"}>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{c.withdrawTitle}</AlertDialogTitle>
                          <AlertDialogDescription>
                            {c.withdrawDescription}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        {error && (
                          <Alert variant="destructive">
                            <AlertTitle>{error}</AlertTitle>
                            {pending && (
                              <AlertDescription>
                                <Button
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() => void send(pending)}
                                >
                                  {c.retry}
                                </Button>
                              </AlertDescription>
                            )}
                          </Alert>
                        )}
                        <AlertDialogFooter>
                          <AlertDialogCancel disabled={busy || recoveryBlocked}>
                            {c.cancel}
                          </AlertDialogCancel>
                          <AlertDialogAction
                            disabled={busy || recoveryBlocked}
                            onClick={() => command("withdraw")}
                          >
                            {c.withdraw}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </CardFooter>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>{c.private}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm leading-relaxed">
                  <p>{legal.notice}</p>
                  <p>{c.sharing}</p>
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function CheckoutRequirementsStatus({
  sessionId,
  locale,
}: {
  sessionId: string
  locale: Locale
}) {
  const c = REQUIREMENTS_UI_COPY[locale],
    [data, setData] = React.useState<RequirementsClientDto | null>(null)
  React.useEffect(() => {
    const controller = new AbortController()
    void readRequirementsCheckout(sessionId, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted && result.ok) setData(result.value)
      }
    )
    return () => controller.abort()
  }, [sessionId])
  const label =
    data?.readiness === "SUBMITTED_READY"
      ? c.ready
      : data?.readiness === "NOT_REQUIRED"
        ? c.notRequired
        : c.title
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      {data?.readiness === "SUBMITTED_READY" && (
        <FieldDescription>{c.readyHelp}</FieldDescription>
      )}
      <Button
        nativeButton={false}
        variant="outline"
        render={
          <Link
            href={`/${locale}/dashboard/services/checkout/${sessionId}/requirements`}
          />
        }
      >
        {c.title}
      </Button>
    </Field>
  )
}
