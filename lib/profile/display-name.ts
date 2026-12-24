export const PROFILE_COMPATIBILITY_DISPLAY_NAME_SENTINEL = "Member" as const

const PROFILE_DISPLAY_NAME_MAX_CODE_POINTS = 80
const FORBIDDEN_DISPLAY_NAME_CHARACTER =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u
const EMAIL_SHAPED_DISPLAY_NAME = /\S+@\S+/u

export function isCompatibilityProfileDisplayName(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.trim() === PROFILE_COMPATIBILITY_DISPLAY_NAME_SENTINEL
  )
}

export function toSafeProfileDisplayName(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    FORBIDDEN_DISPLAY_NAME_CHARACTER.test(value)
  ) {
    return null
  }

  const displayName = value.normalize("NFKC").trim().replace(/\s+/gu, " ")

  if (
    !displayName ||
    Array.from(displayName).length > PROFILE_DISPLAY_NAME_MAX_CODE_POINTS ||
    displayName.toLocaleLowerCase("en-US") ===
      PROFILE_COMPATIBILITY_DISPLAY_NAME_SENTINEL.toLocaleLowerCase("en-US") ||
    EMAIL_SHAPED_DISPLAY_NAME.test(displayName)
  ) {
    return null
  }

  return displayName
}

export function toProfileDisplayNameInputValue(value: unknown): string {
  return toSafeProfileDisplayName(value) ?? ""
}
