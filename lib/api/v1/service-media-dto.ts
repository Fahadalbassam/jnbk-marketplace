import type { ServiceMediaPrePublicationReadiness } from "@/lib/uploads/service-media-governance-evidence"

export type ServiceMediaOwnerDto = Readonly<{
  mediaId: string
  position: number
  altText?: string
  state: "READY" | "PROCESSING" | "UNAVAILABLE"
  width: number | null
  height: number | null
  aspectRatio: string | null
  displayReference: null
}>

export type ServiceMediaListResponseDto = Readonly<{
  serviceId: string
  serviceVersion: number
  items: readonly ServiceMediaOwnerDto[]
  mediaReadiness:
    | Readonly<{ state: "PRE_PUBLICATION_MEDIA_READY"; mediaCount: number }>
    | Readonly<{ state: "NOT_READY"; mediaCount: number }>
}>

export function mapServiceMediaListResponse(
  input: Readonly<{
    serviceId: string
    serviceVersion: number
    items: readonly ServiceMediaOwnerDto[]
    readiness: ServiceMediaPrePublicationReadiness
  }>
): ServiceMediaListResponseDto {
  return Object.freeze({
    serviceId: input.serviceId,
    serviceVersion: input.serviceVersion,
    items: input.items,
    mediaReadiness:
      input.readiness.state === "PRE_PUBLICATION_MEDIA_READY"
        ? Object.freeze({
            state: "PRE_PUBLICATION_MEDIA_READY" as const,
            mediaCount: input.readiness.mediaCount,
          })
        : Object.freeze({
            state: "NOT_READY" as const,
            mediaCount: input.readiness.mediaCount,
          }),
  })
}
