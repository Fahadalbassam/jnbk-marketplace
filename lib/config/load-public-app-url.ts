import "server-only"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"
import { publicAppUrlSchema } from "@/lib/config/schema"

export function loadPublicAppUrl(
  source: Readonly<Record<string, string | undefined>> = process.env
): URL {
  const parsed = publicAppUrlSchema.safeParse(source.NEXT_PUBLIC_APP_URL)
  if (!parsed.success) {
    throw new ConfigValidationError(
      formatValidationError(["NEXT_PUBLIC_APP_URL"])
    )
  }

  return new URL(parsed.data)
}
