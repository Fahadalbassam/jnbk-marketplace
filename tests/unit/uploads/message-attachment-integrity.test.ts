import sharp from "sharp"
import { describe, expect, it } from "vitest"

import { inspectMessageAttachmentBytes } from "@/lib/uploads/message-attachment-integrity"
import { MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES } from "@/lib/uploads/message-attachment-policy"

function pdfBytes(catalogEntries = ""): Buffer {
  const objects = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R ${catalogEntries} >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\n`,
  ]
  let document = "%PDF-1.4\n"
  const offsets: number[] = []
  for (const object of objects) {
    offsets.push(Buffer.byteLength(document, "latin1"))
    document += object
  }
  const xrefOffset = Buffer.byteLength(document, "latin1")
  document += "xref\n0 4\n0000000000 65535 f \n"
  document += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("")
  document += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(document, "latin1")
}

describe("message attachment local integrity inspection", () => {
  it.each([
    ["jpeg", "image/jpeg"],
    ["png", "image/png"],
    ["webp", "image/webp"],
  ] as const)(
    "accepts a structurally valid %s raster",
    async (format, mime) => {
      const bytes = await sharp({
        create: {
          width: 2,
          height: 2,
          channels: 3,
          background: "#123456",
        },
      })
        .toFormat(format)
        .toBuffer()

      await expect(inspectMessageAttachmentBytes(bytes, mime)).resolves.toEqual(
        {
          ok: true,
          detectedMimeType: mime,
          sizeBytes: bytes.length,
        }
      )
    }
  )

  it("accepts a bounded passive PDF and rejects active or mismatched content", async () => {
    await expect(
      inspectMessageAttachmentBytes(pdfBytes(), "application/pdf")
    ).resolves.toMatchObject({ ok: true, detectedMimeType: "application/pdf" })
    await expect(
      inspectMessageAttachmentBytes(
        pdfBytes("/OpenAction 2 0 R"),
        "application/pdf"
      )
    ).resolves.toEqual({ ok: false })
    await expect(
      inspectMessageAttachmentBytes(pdfBytes(), "image/png")
    ).resolves.toEqual({ ok: false })
  })

  it("rejects bytes above the locked 25 MiB limit", async () => {
    await expect(
      inspectMessageAttachmentBytes(
        Buffer.alloc(MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES + 1),
        "application/pdf"
      )
    ).resolves.toEqual({ ok: false })
  })
})
