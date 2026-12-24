import "server-only"

import { otoRuntimeFailure } from "@/lib/shipping/oto/errors"

function contentLength(response: Response): number | null {
  const value = response.headers.get("content-length")
  if (value === null || !/^[0-9]+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

export function assertJsonContentType(response: Response): void {
  const contentType = response.headers.get("content-type")
  if (!contentType || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw otoRuntimeFailure("OTO_CONTRACT_INVALID")
  }
}

export async function readBoundedResponseText(
  response: Response,
  maximumBytes: number
): Promise<string> {
  const declaredLength = contentLength(response)
  if (declaredLength !== null && declaredLength > maximumBytes) {
    throw otoRuntimeFailure("OTO_RESPONSE_TOO_LARGE")
  }
  if (!response.body) return ""

  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let receivedBytes = 0
  let text = ""
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      receivedBytes += value.byteLength
      if (receivedBytes > maximumBytes) {
        await reader.cancel()
        throw otoRuntimeFailure("OTO_RESPONSE_TOO_LARGE")
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    return text
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "OTO_RESPONSE_TOO_LARGE"
    ) {
      throw error
    }
    throw otoRuntimeFailure("OTO_CONTRACT_INVALID")
  } finally {
    reader.releaseLock()
  }
}
