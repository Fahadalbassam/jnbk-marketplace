import "server-only"

import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import sharp from "sharp"

import { detectServiceMediaMimeFromBytes } from "@/lib/uploads/image-container"
import {
  isMessageAttachmentAllowedDeclaredMime,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
} from "@/lib/uploads/message-attachment-policy"

const PDF_HEADER = /^%PDF-1\.[0-7](?:\r?\n|\r)/u
const PDF_EOF = /%%EOF[\t\r\n ]*$/u
const PDF_ACTIVE_CONTENT =
  /\/(?:AA|AcroForm|EmbeddedFile|Encrypt|GoToR|ImportData|JavaScript|JS|Launch|ObjStm|OpenAction|RichMedia|SubmitForm|URI|XFA)\b/u
const PDF_NAME_ESCAPE = /#([0-9a-f]{2})/giu
const TEMP_PREFIX = "jnbk-p5c1a2-pdf-integrity-"

export type MessageAttachmentIntegrityResult =
  | Readonly<{
      ok: true
      detectedMimeType:
        "image/jpeg" | "image/png" | "image/webp" | "application/pdf"
      sizeBytes: number
    }>
  | Readonly<{ ok: false }>

function detectMime(
  bytes: Buffer
): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (PDF_HEADER.test(bytes.subarray(0, 16).toString("latin1"))) {
    return "application/pdf"
  }
  return detectServiceMediaMimeFromBytes(bytes)
}

async function localPdfParserAccepts(bytes: Buffer): Promise<boolean> {
  if (process.env.NODE_ENV === "production" || process.env.APP_ENV !== "test") {
    return false
  }
  const root = mkdtempSync(path.join(tmpdir(), TEMP_PREFIX))
  const inputPath = path.join(root, `${randomUUID()}.pdf`)
  try {
    writeFileSync(inputPath, bytes, { flag: "wx" })
    const child = spawn("pdfinfo", [inputPath], {
      windowsHide: true,
      stdio: "ignore",
    })
    const timeout = setTimeout(() => child.kill("SIGKILL"), 30_000)
    try {
      const [exitCode] = (await Promise.race([
        once(child, "exit"),
        once(child, "error").then(([error]) => Promise.reject(error)),
      ])) as [number | null]
      return exitCode === 0
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
    }
  } finally {
    const resolvedRoot = path.resolve(root)
    const resolvedTemp = path.resolve(tmpdir())
    if (resolvedRoot.startsWith(`${resolvedTemp}${path.sep}${TEMP_PREFIX}`)) {
      rmSync(resolvedRoot, { recursive: true, force: true })
    }
  }
}

/**
 * Local structural/type validation used only by the disposable proof
 * pipeline. It does not claim semantic moderation or production malware
 * authority.
 */
export async function inspectMessageAttachmentBytes(
  bytes: Buffer,
  declaredMimeType: string
): Promise<MessageAttachmentIntegrityResult> {
  if (
    bytes.length < 1 ||
    bytes.length > MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES ||
    !isMessageAttachmentAllowedDeclaredMime(declaredMimeType)
  ) {
    return Object.freeze({ ok: false })
  }
  const detectedMimeType = detectMime(bytes)
  if (!detectedMimeType || detectedMimeType !== declaredMimeType) {
    return Object.freeze({ ok: false })
  }
  if (detectedMimeType === "application/pdf") {
    const text = bytes.toString("latin1")
    const decodedNames = text.replace(PDF_NAME_ESCAPE, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    if (
      !PDF_HEADER.test(text) ||
      !PDF_EOF.test(text) ||
      PDF_ACTIVE_CONTENT.test(decodedNames) ||
      !(await localPdfParserAccepts(bytes))
    ) {
      return Object.freeze({ ok: false })
    }
  } else {
    try {
      const metadata = await sharp(bytes, {
        failOn: "error",
        limitInputPixels: 20_000_000,
      }).metadata()
      const expectedFormat =
        detectedMimeType === "image/jpeg"
          ? "jpeg"
          : detectedMimeType === "image/png"
            ? "png"
            : "webp"
      if (
        metadata.format !== expectedFormat ||
        !metadata.width ||
        !metadata.height ||
        (metadata.pages ?? 1) !== 1
      ) {
        return Object.freeze({ ok: false })
      }
    } catch {
      return Object.freeze({ ok: false })
    }
  }
  return Object.freeze({ ok: true, detectedMimeType, sizeBytes: bytes.length })
}
