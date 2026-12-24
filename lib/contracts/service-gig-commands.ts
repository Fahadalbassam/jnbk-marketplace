/** Strict, transport-facing Service Gig command payloads. No route is implied. */
export {
  archiveServiceGigInputSchema,
  createServiceGigDraftInputSchema,
  migrateServiceGigReleaseInputSchema,
  pauseServiceGigInputSchema,
  resumeServiceGigInputSchema,
  startServiceGigReplacementInputSchema,
  submitServiceGigInputSchema,
  updateServiceGigDraftPatchSchema,
  validateServiceGigReadinessInputSchema,
  withdrawServiceGigSubmissionInputSchema,
} from "@/lib/domain/services/gigs/command-schemas"

export type {
  ArchiveServiceGigInput,
  CreateServiceGigDraftInput,
  MigrateServiceGigReleaseInput,
  PauseServiceGigInput,
  ResumeServiceGigInput,
  StartServiceGigReplacementInput,
  SubmitServiceGigInput,
  UpdateServiceGigDraftPatch,
  ValidateServiceGigReadinessInput,
  WithdrawServiceGigSubmissionInput,
} from "@/lib/domain/services/gigs/command-schemas"
