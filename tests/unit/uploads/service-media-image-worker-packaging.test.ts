import { readFileSync } from "node:fs"

import sharp from "sharp"
import { describe, expect, it } from "vitest"

import {
  encodeImageWorkerFrame,
  IMAGE_WORKER_FRAME_MAGIC,
  IMAGE_WORKER_FRAME_TYPES,
  IMAGE_WORKER_LIMITS,
  ImageWorkerFrameParser,
  parseImageWorkerCommand,
  parseImageWorkerFacts,
  parseImageWorkerOutputFrames,
  parseImageWorkerResult,
} from "@/lib/uploads/image-worker-protocol"
import {
  getImageWorkerEntrySha256,
  IMAGE_WORKER_ENTRY_PATH,
  runImageDerivativeWorkerJob,
  runImageInspectionWorkerJob,
} from "@/lib/uploads/image-inspection"
import {
  getServiceMediaImageFixtures,
  sha256,
} from "@/tests/unit/uploads/service-media-image-fixtures"

function frame(
  type: (typeof IMAGE_WORKER_FRAME_TYPES)[keyof typeof IMAGE_WORKER_FRAME_TYPES],
  slot: number,
  payload = Buffer.from("{}", "utf8")
): Buffer {
  return encodeImageWorkerFrame({ type, slot, payload })
}

function parsedFrames(...encoded: Buffer[]) {
  const parser = new ImageWorkerFrameParser({ isStdout: true })
  const frames = parser.push(Buffer.concat(encoded))
  parser.rejectTrailingBytes()
  return frames
}

describe("service media image worker packaging", () => {
  it("resolves a fixed ordinary worker entry and frozen policy assets", () => {
    const source = readFileSync(IMAGE_WORKER_ENTRY_PATH, "utf8")
    const parentSource = readFileSync(
      IMAGE_WORKER_ENTRY_PATH.replace("image-worker-entry.mjs", "image-inspection.ts"),
      "utf8"
    )
    expect(source).toContain("INSPECTION_ONLY")
    expect(source).toContain("DERIVATIVES_ONLY")
    expect(source).not.toMatch(/inspect-and-derivatives/u)
    expect(source).toContain("VipsForeignLoadJpegBuffer")
    expect(source).toContain("VipsForeignLoadPngBuffer")
    expect(source).toContain("VipsForeignLoadWebpBuffer")
    expect(source).toContain("STDIN_TOTAL_BYTES")
    expect(source).toContain("OBSERVED_RSS_BYTES")
    expect(source).not.toMatch(/https?:\/\//u)
    expect(parentSource).toContain("STDERR_BYTES")
    expect(parentSource).toContain('windowsHide: true')
    expect(parentSource).not.toMatch(/shell:\s*true/u)
    expect(getImageWorkerEntrySha256()).toMatch(/^[0-9a-f]{64}$/u)
  })

  it("rejects duplicate, fourth, post-result, and control/binary confusion", () => {
    const duplicate = new ImageWorkerFrameParser({ isStdout: true })
    duplicate.push(frame(IMAGE_WORKER_FRAME_TYPES.FACTS, 0xff))
    expect(() =>
      duplicate.push(frame(IMAGE_WORKER_FRAME_TYPES.FACTS, 0xff))
    ).toThrow(/duplicate/iu)

    const postResult = new ImageWorkerFrameParser({ isStdout: true })
    postResult.push(frame(IMAGE_WORKER_FRAME_TYPES.RESULT, 0xff))
    expect(() =>
      postResult.push(frame(IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, 0, Buffer.from([1])))
    ).toThrow(/post-result/u)

    const direction = new ImageWorkerFrameParser({ isStdout: true })
    expect(() =>
      direction.push(frame(IMAGE_WORKER_FRAME_TYPES.SOURCE, 0xff, Buffer.from([1])))
    ).toThrow()

    const input = new ImageWorkerFrameParser()
    expect(() =>
      input.push(frame(IMAGE_WORKER_FRAME_TYPES.SOURCE, 0xff, Buffer.from([1])))
    ).toThrow(/order/u)
  })

  it("rejects declared over-limit lengths before waiting for payload", () => {
    const header = Buffer.alloc(10)
    IMAGE_WORKER_FRAME_MAGIC.copy(header, 0)
    header[4] = IMAGE_WORKER_FRAME_TYPES.FACTS
    header[5] = 0xff
    header.writeUInt32BE(IMAGE_WORKER_LIMITS.RESULT_JSON_BYTES + 1, 6)
    const parser = new ImageWorkerFrameParser({ isStdout: true })
    expect(() => parser.push(header)).toThrow(/length/u)
  })

  it("rejects truncated and trailing frames", () => {
    const encoded = frame(
      IMAGE_WORKER_FRAME_TYPES.WEBP_OUT,
      0,
      Buffer.from([1, 2, 3])
    )
    const truncated = new ImageWorkerFrameParser({ isStdout: true })
    truncated.push(encoded.subarray(0, encoded.length - 1))
    expect(() => truncated.rejectTrailingBytes()).toThrow(/trailing/u)

    const trailing = new ImageWorkerFrameParser({ isStdout: true })
    trailing.push(encoded)
    trailing.push(Buffer.from([0]))
    expect(() => trailing.rejectTrailingBytes()).toThrow(/trailing/u)
  })

  it("strictly validates command, facts, and result JSON", () => {
    const inspectionCommand = {
      protocolVersion: 2,
      jobKind: "INSPECTION_ONLY",
      detectedFormat: "image/png",
      sourceSha256: "a".repeat(64),
    }
    const derivativeCommand = {
      ...inspectionCommand,
      jobKind: "DERIVATIVES_ONLY",
      targets: [480, 960, 1600],
    }
    expect(
      parseImageWorkerCommand(
        Buffer.from(JSON.stringify(inspectionCommand), "utf8")
      )
    ).toMatchObject(inspectionCommand)
    expect(
      parseImageWorkerCommand(
        Buffer.from(JSON.stringify(derivativeCommand), "utf8")
      )
    ).toMatchObject(derivativeCommand)
    expect(() =>
      parseImageWorkerCommand(
        Buffer.from(
          JSON.stringify({ ...inspectionCommand, targets: [480, 960, 1600] }),
          "utf8"
        )
      )
    ).toThrow()
    expect(() =>
      parseImageWorkerCommand(
        Buffer.from(
          JSON.stringify({ ...derivativeCommand, protocolVersion: 1 }),
          "utf8"
        )
      )
    ).toThrow()
    expect(() =>
      parseImageWorkerFacts(
        Buffer.from(
          JSON.stringify({
            protocolVersion: 2,
            detectedMimeType: "image/png",
            orientedWidth: 4_096,
            orientedHeight: 4_096,
            decodedPixels: 1,
            frameCount: 1,
            hasAlpha: false,
            decoderVersions: { sharp: "0.35.4", vips: "8.18.6", webp: "1.6.0" },
          }),
          "utf8"
        )
      )
    ).toThrow()
    expect(() =>
      parseImageWorkerResult(
        Buffer.from(
          JSON.stringify({
            protocolVersion: 2,
            status: "error",
            failureCode: "UNBOUNDED_NATIVE_ERROR",
          }),
          "utf8"
        )
      )
    ).toThrow()
  })

  it("enforces exact mode-aware output grammar", () => {
    const facts = Buffer.from(
      JSON.stringify({
        protocolVersion: 2,
        detectedMimeType: "image/png",
        orientedWidth: 1,
        orientedHeight: 1,
        decodedPixels: 1,
        frameCount: 1,
        hasAlpha: true,
        decoderVersions: { sharp: "0.35.4", vips: "8.18.6", webp: "1.6.0" },
      }),
      "utf8"
    )
    const ok = Buffer.from(
      JSON.stringify({ protocolVersion: 2, status: "ok" }),
      "utf8"
    )
    const inspection = parsedFrames(
      frame(IMAGE_WORKER_FRAME_TYPES.FACTS, 0xff, facts),
      frame(IMAGE_WORKER_FRAME_TYPES.RESULT, 0xff, ok)
    )
    expect(parseImageWorkerOutputFrames("INSPECTION_ONLY", inspection, 0)).toMatchObject({
      ok: true,
      jobKind: "INSPECTION_ONLY",
    })

    const derivatives = parsedFrames(
      frame(IMAGE_WORKER_FRAME_TYPES.FACTS, 0xff, facts),
      frame(IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, 0, Buffer.from([1])),
      frame(IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, 1, Buffer.from([2])),
      frame(IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, 2, Buffer.from([3])),
      frame(IMAGE_WORKER_FRAME_TYPES.RESULT, 0xff, ok)
    )
    expect(
      parseImageWorkerOutputFrames("DERIVATIVES_ONLY", derivatives, 0)
    ).toMatchObject({ ok: true, jobKind: "DERIVATIVES_ONLY" })
    expect(() =>
      parseImageWorkerOutputFrames("INSPECTION_ONLY", derivatives, 0)
    ).toThrow(/grammar/u)
    expect(() =>
      parseImageWorkerOutputFrames(
        "DERIVATIVES_ONLY",
        [derivatives[0]!, derivatives[2]!, derivatives[1]!, derivatives[3]!, derivatives[4]!],
        0
      )
    ).toThrow(/grammar/u)
  })

  it("returns the exact child failure while discarding all partial frames", async () => {
    const fixtures = await getServiceMediaImageFixtures()
    const result = await runImageDerivativeWorkerJob({
      sourceBytes: fixtures.png,
      detectedFormat: "image/png",
      sourceSha256: "f".repeat(64),
    })
    expect(result).toEqual({
      ok: false,
      failureCode: "DERIVATIVE_INTEGRITY_FAILED",
    })
  })

  it("does not spawn work for an already-cancelled caller", async () => {
    const fixtures = await getServiceMediaImageFixtures()
    const controller = new AbortController()
    controller.abort()
    const input = {
      sourceBytes: fixtures.png,
      detectedFormat: "image/png" as const,
      sourceSha256: sha256(fixtures.png),
      signal: controller.signal,
    }
    await expect(runImageInspectionWorkerJob(input)).resolves.toEqual({
      ok: false,
      failureCode: "CALLER_CANCELLED",
    })
    await expect(runImageDerivativeWorkerJob(input)).resolves.toEqual({
      ok: false,
      failureCode: "CALLER_CANCELLED",
    })
  })

  it("runs inspection without WebP and derivatives with exactly three outputs", async () => {
    const fixtures = await getServiceMediaImageFixtures()
    const inspected = await runImageInspectionWorkerJob({
      sourceBytes: fixtures.png,
      detectedFormat: "image/png",
      sourceSha256: sha256(fixtures.png),
    })
    expect(inspected.ok).toBe(true)
    if (inspected.ok) {
      expect(inspected.jobKind).toBe("INSPECTION_ONLY")
      expect(Object.keys(inspected)).not.toContain("webpOutputs")
    }
    const derived = await runImageDerivativeWorkerJob({
      sourceBytes: fixtures.png,
      detectedFormat: "image/png",
      sourceSha256: sha256(fixtures.png),
    })
    expect(derived.ok).toBe(true)
    if (derived.ok) {
      expect(derived.jobKind).toBe("DERIVATIVES_ONLY")
      expect(derived.webpOutputs).toHaveLength(3)
    }
  })

  it("proves the exact current-host Sharp native tuple with SIMD disabled", async () => {
    sharp.cache(false)
    sharp.concurrency(1)
    sharp.simd(false)
    expect(sharp.versions).toMatchObject({
      sharp: "0.35.4",
      vips: "8.18.6",
      webp: "1.6.0",
    })
    const output = await sharp({
      create: {
        width: 2,
        height: 2,
        channels: 4,
        background: { r: 1, g: 2, b: 3, alpha: 0.5 },
      },
    })
      .webp({
        quality: 82,
        alphaQuality: 100,
        lossless: false,
        nearLossless: false,
        smartSubsample: true,
        smartDeblock: false,
        effort: 4,
        preset: "default",
        exact: false,
        force: true,
      })
      .toBuffer({ resolveWithObject: true })
    expect(output.info.format).toBe("webp")
    expect(output.data.length).toBeGreaterThan(0)
  })
})
