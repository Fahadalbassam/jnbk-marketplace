"use client"

import { useEffect, useState } from "react"

import { JNBKField } from "@/components/jnbk/jnbk-field"
import { WorkspaceCard } from "@/components/jnbk/dashboard/workspace-surface"
import { StepActions, StepSection } from "@/components/jnbk/services/editor/step-shell"
import type { ServiceEditorCopy } from "@/components/jnbk/services/service-editor-copy"
import { Textarea } from "@/components/ui/textarea"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"

/** Matches the draft content schema's code-point bound for `description`. */
const DESCRIPTION_MAX_CODE_POINTS = 5000

export function DescriptionStep({
  content,
  isSaving,
  locale,
  copy,
  onDirtyChange,
  onSave,
  actions,
}: {
  content: ServiceGigDraftContent
  isSaving: boolean
  locale: string
  copy: ServiceEditorCopy
  onDirtyChange: (dirty: boolean) => void
  onSave: (patch: Partial<ServiceGigDraftContent>) => void
  actions: (submit: () => void) => React.ReactNode
}) {
  const [description, setDescription] = useState(content.description)
  const [initial] = useState(content.description)
  const [submitted, setSubmitted] = useState(false)

  useEffect(() => {
    onDirtyChange(description !== initial)
  }, [description, initial, onDirtyChange])

  const length = [...description].length
  const remaining = DESCRIPTION_MAX_CODE_POINTS - length

  const issue = (() => {
    if (!submitted) return undefined
    if (description.trim() === "") {
      return copy.servicesEditorDescriptionRequired
    }
    if (remaining < 0) return copy.servicesEditorDescriptionTooLong
    return undefined
  })()

  function handleSubmit() {
    setSubmitted(true)
    if (description.trim() === "" || remaining < 0) return
    onSave({ description: description.trim() })
  }

  return (
    <WorkspaceCard className="overflow-hidden" data-slot="description-step">
      <StepSection
        title={copy.servicesEditorDescriptionTitle}
        description={copy.servicesEditorDescriptionDescription}
      >
        <JNBKField
          id="service-description"
          label={copy.servicesEditorDescriptionLabel}
          description={`${new Intl.NumberFormat(locale).format(
            Math.max(remaining, 0)
          )} ${copy.servicesEditorDescriptionRemaining}`}
          error={issue}
        >
          <Textarea
            id="service-description"
            dir="auto"
            rows={12}
            value={description}
            disabled={isSaving}
            placeholder={copy.servicesEditorDescriptionPlaceholder}
            aria-invalid={issue ? true : undefined}
            onChange={(event) => setDescription(event.target.value)}
          />
        </JNBKField>
      </StepSection>

      <StepActions>{actions(handleSubmit)}</StepActions>
    </WorkspaceCard>
  )
}
