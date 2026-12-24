#!/usr/bin/env node
import { createHash } from "node:crypto"
import { once } from "node:events"

import sharp from "sharp"

const FRAME_MAGIC = Buffer.from("JNIM", "ascii")
const FRAME_HEADER_BYTES = 10
const LIMITS = Object.freeze({
  COMMAND_JSON_BYTES: 4_096,
  SOURCE_BYTES: 15_728_640,
  STDIN_TOTAL_BYTES: 15_732_756,
  WEBP_FRAME_BYTES: 16_777_216,
  OBSERVED_RSS_BYTES: 268_435_456,
})
const FRAME_TYPES = Object.freeze({
  COMMAND: 0x01,
  SOURCE: 0x02,
  WEBP_OUT: 0x03,
  FACTS: 0x04,
  RESULT: 0x05,
})
const SHARP_INPUT_OPTIONS = Object.freeze({
  failOn: "warning",
  limitInputPixels: 20_000_000,
  limitInputChannels: 4,
  unlimited: false,
  autoOrient: false,
  sequentialRead: true,
  ignoreIcc: false,
  pages: 1,
  page: 0,
  animated: false,
})
const WEBP_OPTIONS = Object.freeze({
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
const TARGETS = Object.freeze([480, 960, 1600])
const ALLOWED_FAILURE_CODES = Object.freeze([
  "UNSUPPORTED_MEDIA_TYPE",
  "SOURCE_TOO_LARGE",
  "IMAGE_DIMENSION_LIMIT",
  "IMAGE_PIXEL_LIMIT",
  "ANIMATED_IMAGE_REJECTED",
  "MALFORMED_IMAGE",
  "IMAGE_DECODE_FAILED",
  "IMAGE_RESOURCE_LIMIT",
  "DERIVATIVE_GENERATION_FAILED",
  "DERIVATIVE_INTEGRITY_FAILED",
  "IMAGE_ENGINE_PROCESS_FAILED",
  "IMAGE_ENGINE_TIMEOUT",
])
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true })
const SOURCE_DECODER_ERROR_PREFIXES = Object.freeze({
  "image/jpeg": Object.freeze(["VipsJpeg:", "jpegload_buffer:"]),
  "image/png": Object.freeze(["VipsPng:", "pngload_buffer:"]),
  "image/webp": Object.freeze(["VipsWebp:", "webpload_buffer:"]),
})
const SOURCE_DECODER_INFRASTRUCTURE_PATTERN =
  /(?:timeout|out of memory|unable to allocate|allocation failed|not enough memory)/iu

sharp.cache(false)
sharp.concurrency(1)
sharp.simd(false)
sharp.block({ operation: ["VipsForeignLoad"] })
sharp.unblock({
  operation: [
    "VipsForeignLoadJpegBuffer",
    "VipsForeignLoadPngBuffer",
    "VipsForeignLoadWebpBuffer",
  ],
})

function isPlainRecord(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  )
}

function hasExactKeys(value, keys) {
  const actual = Object.keys(value).sort()
  const expected = [...keys].sort()
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  )
}

function rethrowSharpSourceFailure(error, detectedFormat) {
  const message = error instanceof Error ? error.message : ""
  const prefixes = SOURCE_DECODER_ERROR_PREFIXES[detectedFormat] ?? []
  const isDecoderFailure =
    !SOURCE_DECODER_INFRASTRUCTURE_PATTERN.test(message) &&
    (message === "Input buffer has corrupt header" ||
      message === "Input buffer contains unsupported image format" ||
      message
        .split(/\r?\n/u)
        .some((line) => prefixes.some((prefix) => line.startsWith(prefix))))
  if (isDecoderFailure) throw new Error("IMAGE_DECODE_FAILED")
  throw error
}

function encodeFrame(type, slot, payload) {
  if (!Buffer.isBuffer(payload) || payload.length < 1) {
    throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
  }
  const header = Buffer.alloc(FRAME_HEADER_BYTES)
  FRAME_MAGIC.copy(header, 0)
  header[4] = type
  header[5] = slot
  header.writeUInt32BE(payload.length, 6)
  return Buffer.concat([header, payload])
}

async function writeFrame(type, slot, payload) {
  if (!process.stdout.write(encodeFrame(type, slot, payload))) {
    await once(process.stdout, "drain")
  }
}

async function writeError(code) {
  const safeCode = ALLOWED_FAILURE_CODES.includes(code)
    ? code
    : "IMAGE_ENGINE_PROCESS_FAILED"
  await writeFrame(
    FRAME_TYPES.RESULT,
    0xff,
    Buffer.from(
      JSON.stringify({
        protocolVersion: 2,
        status: "error",
        failureCode: safeCode,
      }),
      "utf8"
    )
  )
}

function readUint32Be(buffer, offset) {
  if (offset < 0 || offset + 4 > buffer.length) return null
  return buffer.readUInt32BE(offset)
}

function readUint32Le(buffer, offset) {
  if (offset < 0 || offset + 4 > buffer.length) return null
  return buffer.readUInt32LE(offset)
}

function assertObservedRssWithinCandidateBound() {
  if (process.memoryUsage.rss() > LIMITS.OBSERVED_RSS_BYTES) {
    throw new Error("IMAGE_RESOURCE_LIMIT")
  }
}

function parseStrictCommand(payload) {
  const command = JSON.parse(UTF8_DECODER.decode(payload))
  if (
    !isPlainRecord(command) ||
    command.protocolVersion !== 2 ||
    !["INSPECTION_ONLY", "DERIVATIVES_ONLY"].includes(command.jobKind) ||
    !["image/jpeg", "image/png", "image/webp"].includes(
      command.detectedFormat
    ) ||
    typeof command.sourceSha256 !== "string" ||
    !/^[0-9a-f]{64}$/u.test(command.sourceSha256)
  ) {
    throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
  }
  if (command.jobKind === "INSPECTION_ONLY") {
    if (
      !hasExactKeys(command, [
        "protocolVersion",
        "jobKind",
        "detectedFormat",
        "sourceSha256",
      ])
    ) {
      throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
    }
    return Object.freeze({ ...command })
  }
  if (
    !hasExactKeys(command, [
      "protocolVersion",
      "jobKind",
      "detectedFormat",
      "sourceSha256",
      "targets",
    ]) ||
    !Array.isArray(command.targets) ||
    command.targets.length !== 3 ||
    !TARGETS.every((value, index) => command.targets[index] === value)
  ) {
    throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
  }
  return Object.freeze({
    ...command,
    targets: Object.freeze([...command.targets]),
  })
}

async function readStdinFrames() {
  let totalBytes = 0
  let frameIndex = 0
  let command = null
  let source = null
  let header = Buffer.alloc(FRAME_HEADER_BYTES)
  let headerBytes = 0
  let payload = null
  let payloadBytes = 0

  const finishFrame = () => {
    if (!payload || payloadBytes !== payload.length) {
      throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
    }
    if (frameIndex === 0) command = parseStrictCommand(payload)
    else source = payload
    frameIndex += 1
    header = Buffer.alloc(FRAME_HEADER_BYTES)
    headerBytes = 0
    payload = null
    payloadBytes = 0
  }

  for await (const chunk of process.stdin) {
    if (
      !Buffer.isBuffer(chunk) ||
      chunk.length > LIMITS.STDIN_TOTAL_BYTES - totalBytes
    ) {
      throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
    }
    totalBytes += chunk.length
    let chunkOffset = 0
    while (chunkOffset < chunk.length) {
      if (payload === null) {
        const headerRemaining = FRAME_HEADER_BYTES - headerBytes
        const headerCopyBytes = Math.min(
          headerRemaining,
          chunk.length - chunkOffset
        )
        chunk.copy(
          header,
          headerBytes,
          chunkOffset,
          chunkOffset + headerCopyBytes
        )
        headerBytes += headerCopyBytes
        chunkOffset += headerCopyBytes
        if (headerBytes < FRAME_HEADER_BYTES) continue
        if (!header.subarray(0, 4).equals(FRAME_MAGIC)) {
          throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
        }
        const type = header[4]
        const slot = header[5]
        const length = header.readUInt32BE(6)
        const expectedType =
          frameIndex === 0 ? FRAME_TYPES.COMMAND : FRAME_TYPES.SOURCE
        const limit =
          expectedType === FRAME_TYPES.COMMAND
            ? LIMITS.COMMAND_JSON_BYTES
            : LIMITS.SOURCE_BYTES
        if (
          frameIndex > 1 ||
          type !== expectedType ||
          slot !== 0xff ||
          length < 1 ||
          length > limit
        ) {
          throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
        }
        payload = Buffer.alloc(length)
      }
      const payloadRemaining = payload.length - payloadBytes
      const payloadCopyBytes = Math.min(
        payloadRemaining,
        chunk.length - chunkOffset
      )
      chunk.copy(
        payload,
        payloadBytes,
        chunkOffset,
        chunkOffset + payloadCopyBytes
      )
      payloadBytes += payloadCopyBytes
      chunkOffset += payloadCopyBytes
      if (payloadBytes === payload.length) finishFrame()
    }
  }

  if (
    headerBytes !== 0 ||
    payload !== null ||
    frameIndex !== 2 ||
    !command ||
    !source
  ) {
    throw new Error("IMAGE_ENGINE_PROCESS_FAILED")
  }
  return { command, source }
}

function fenceJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("MALFORMED_IMAGE")
  }
  let offset = 2
  let sawScan = false
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) throw new Error("MALFORMED_IMAGE")
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1
    if (offset >= bytes.length) throw new Error("MALFORMED_IMAGE")
    const marker = bytes[offset]
    offset += 1
    if (marker === 0xd9) {
      if (!sawScan || offset !== bytes.length) {
        throw new Error("MALFORMED_IMAGE")
      }
      return
    }
    if (
      marker === 0x00 ||
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      offset + 2 > bytes.length
    ) {
      throw new Error("MALFORMED_IMAGE")
    }
    const segmentLength = bytes.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > bytes.length) {
      throw new Error("MALFORMED_IMAGE")
    }
    const segmentEnd = offset + segmentLength
    if (marker >= 0xe0 && marker <= 0xef) {
      const payloadStart = offset + 2
      if (
        segmentEnd - payloadStart >= 4 &&
        bytes.subarray(payloadStart, payloadStart + 4).toString("ascii") ===
          "MPF\0"
      ) {
        throw new Error("MALFORMED_IMAGE")
      }
    }
    if (marker !== 0xda) {
      offset = segmentEnd
      continue
    }
    sawScan = true
    let scanOffset = segmentEnd
    while (scanOffset < bytes.length - 1) {
      if (bytes[scanOffset] !== 0xff) {
        scanOffset += 1
        continue
      }
      const markerStart = scanOffset
      while (scanOffset < bytes.length && bytes[scanOffset] === 0xff) {
        scanOffset += 1
      }
      if (scanOffset >= bytes.length) throw new Error("MALFORMED_IMAGE")
      const scanMarker = bytes[scanOffset]
      if (scanMarker === 0x00 || (scanMarker >= 0xd0 && scanMarker <= 0xd7)) {
        scanOffset += 1
        continue
      }
      offset = markerStart
      break
    }
    if (offset === segmentEnd) throw new Error("MALFORMED_IMAGE")
  }
  throw new Error("MALFORMED_IMAGE")
}

function fencePng(bytes) {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ])
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(signature)) {
    throw new Error("MALFORMED_IMAGE")
  }
  let offset = 8
  let chunkIndex = 0
  let sawIdat = false
  while (offset + 12 <= bytes.length) {
    const chunkLength = readUint32Be(bytes, offset)
    if (chunkLength === null) throw new Error("MALFORMED_IMAGE")
    const chunkType = bytes.subarray(offset + 4, offset + 8).toString("ascii")
    const next = offset + 12 + chunkLength
    if (next > bytes.length || (chunkIndex === 0 && chunkType !== "IHDR")) {
      throw new Error("MALFORMED_IMAGE")
    }
    if (["acTL", "fcTL", "fdAT"].includes(chunkType)) {
      throw new Error("ANIMATED_IMAGE_REJECTED")
    }
    if (chunkType === "IDAT") sawIdat = true
    if (chunkType === "IEND") {
      if (chunkLength !== 0 || !sawIdat || next !== bytes.length) {
        throw new Error("MALFORMED_IMAGE")
      }
      return
    }
    offset = next
    chunkIndex += 1
  }
  throw new Error("MALFORMED_IMAGE")
}

function fenceWebp(bytes, outputOnly = false) {
  if (
    bytes.length < 12 ||
    bytes.subarray(0, 4).toString("ascii") !== "RIFF" ||
    bytes.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    throw new Error("MALFORMED_IMAGE")
  }
  const riffSize = readUint32Le(bytes, 4)
  if (riffSize === null || riffSize < 4 || riffSize + 8 !== bytes.length) {
    throw new Error("MALFORMED_IMAGE")
  }
  let offset = 12
  let imageChunks = 0
  let sawVp8x = false
  let canvasWidth = 0
  let canvasHeight = 0
  let width = 0
  let height = 0
  const outputAllowlist = new Set(["VP8X", "ALPH", "VP8 ", "VP8L"])
  while (offset + 8 <= bytes.length) {
    const chunkType = bytes.subarray(offset, offset + 4).toString("ascii")
    const chunkSize = readUint32Le(bytes, offset + 4)
    if (chunkSize === null) throw new Error("MALFORMED_IMAGE")
    const padded = chunkSize + (chunkSize % 2)
    const dataOffset = offset + 8
    const next = dataOffset + padded
    if (
      next > bytes.length ||
      (chunkSize % 2 === 1 && bytes[next - 1] !== 0) ||
      (outputOnly && !outputAllowlist.has(chunkType))
    ) {
      throw new Error("MALFORMED_IMAGE")
    }
    if (["ANIM", "ANMF"].includes(chunkType)) {
      throw new Error("ANIMATED_IMAGE_REJECTED")
    }
    if (chunkType === "VP8X") {
      if (sawVp8x || offset !== 12 || chunkSize !== 10) {
        throw new Error("MALFORMED_IMAGE")
      }
      const flags = bytes[dataOffset]
      if ((flags & 0xc1) !== 0) throw new Error("MALFORMED_IMAGE")
      if ((flags & 0x02) !== 0) throw new Error("ANIMATED_IMAGE_REJECTED")
      if (outputOnly && (flags & 0x2c) !== 0) {
        throw new Error("DERIVATIVE_INTEGRITY_FAILED")
      }
      canvasWidth =
        1 +
        (bytes[dataOffset + 4] |
          (bytes[dataOffset + 5] << 8) |
          (bytes[dataOffset + 6] << 16))
      canvasHeight =
        1 +
        (bytes[dataOffset + 7] |
          (bytes[dataOffset + 8] << 8) |
          (bytes[dataOffset + 9] << 16))
      sawVp8x = true
    }
    if (chunkType === "VP8 ") {
      if (
        imageChunks !== 0 ||
        chunkSize < 10 ||
        (bytes[dataOffset] & 1) !== 0 ||
        bytes[dataOffset + 3] !== 0x9d ||
        bytes[dataOffset + 4] !== 0x01 ||
        bytes[dataOffset + 5] !== 0x2a
      ) {
        throw new Error("MALFORMED_IMAGE")
      }
      width = ((bytes[dataOffset + 7] << 8) | bytes[dataOffset + 6]) & 0x3fff
      height = ((bytes[dataOffset + 9] << 8) | bytes[dataOffset + 8]) & 0x3fff
      imageChunks += 1
    }
    if (chunkType === "VP8L") {
      if (imageChunks !== 0 || chunkSize < 5 || bytes[dataOffset] !== 0x2f) {
        throw new Error("MALFORMED_IMAGE")
      }
      const bits =
        bytes[dataOffset + 1] |
        (bytes[dataOffset + 2] << 8) |
        (bytes[dataOffset + 3] << 16) |
        (bytes[dataOffset + 4] << 24)
      if ((bits >>> 29) !== 0) throw new Error("MALFORMED_IMAGE")
      width = (bits & 0x3fff) + 1
      height = ((bits >> 14) & 0x3fff) + 1
      imageChunks += 1
    }
    offset = next
  }
  if (
    offset !== bytes.length ||
    imageChunks !== 1 ||
    width < 1 ||
    height < 1 ||
    (sawVp8x && (canvasWidth !== width || canvasHeight !== height))
  ) {
    throw new Error("MALFORMED_IMAGE")
  }
  return { width, height }
}

function fenceStaticImage(bytes, detectedFormat) {
  if (detectedFormat === "image/jpeg") return fenceJpeg(bytes)
  if (detectedFormat === "image/png") return fencePng(bytes)
  if (detectedFormat === "image/webp") return fenceWebp(bytes)
  throw new Error("UNSUPPORTED_MEDIA_TYPE")
}

async function inspectEncodedWebp(bytes, expected) {
  assertObservedRssWithinCandidateBound()
  const structural = fenceWebp(bytes, true)
  if (
    structural.width !== expected.width ||
    structural.height !== expected.height
  ) {
    throw new Error("DERIVATIVE_INTEGRITY_FAILED")
  }
  const metadata = await sharp(bytes, SHARP_INPUT_OPTIONS)
    .timeout({ seconds: 15 })
    .metadata()
  if (
    metadata.format !== "webp" ||
    (metadata.pages ?? 1) !== 1 ||
    metadata.width !== expected.width ||
    metadata.height !== expected.height ||
    Boolean(metadata.hasAlpha) !== expected.hasAlpha ||
    metadata.space !== "srgb"
  ) {
    throw new Error("DERIVATIVE_INTEGRITY_FAILED")
  }
  const decoded = await sharp(bytes, SHARP_INPUT_OPTIONS)
    .timeout({ seconds: 15 })
    .raw()
    .toBuffer({ resolveWithObject: true })
  assertObservedRssWithinCandidateBound()
  if (
    decoded.info.width !== expected.width ||
    decoded.info.height !== expected.height ||
    decoded.data.length !==
      expected.width * expected.height * decoded.info.channels
  ) {
    throw new Error("DERIVATIVE_INTEGRITY_FAILED")
  }
}

async function runJob() {
  const { command, source } = await readStdinFrames()
  assertObservedRssWithinCandidateBound()
  const sourceSha256 = createHash("sha256").update(source).digest("hex")
  if (sourceSha256 !== command.sourceSha256) {
    throw new Error("DERIVATIVE_INTEGRITY_FAILED")
  }
  fenceStaticImage(source, command.detectedFormat)
  let metadata
  try {
    metadata = await sharp(source, SHARP_INPUT_OPTIONS)
      .timeout({ seconds: 15 })
      .metadata()
  } catch (error) {
    rethrowSharpSourceFailure(error, command.detectedFormat)
  }
  assertObservedRssWithinCandidateBound()
  const expectedFormat =
    command.detectedFormat === "image/jpeg"
      ? "jpeg"
      : command.detectedFormat.slice(6)
  if (metadata.format !== expectedFormat) throw new Error("MALFORMED_IMAGE")
  if ((metadata.pages ?? 1) !== 1) throw new Error("ANIMATED_IMAGE_REJECTED")

  const orientedWidth = metadata.autoOrient?.width ?? 0
  const orientedHeight = metadata.autoOrient?.height ?? 0
  if (
    !Number.isSafeInteger(orientedWidth) ||
    !Number.isSafeInteger(orientedHeight) ||
    orientedWidth < 1 ||
    orientedHeight < 1 ||
    orientedWidth > 4_096 ||
    orientedHeight > 4_096
  ) {
    throw new Error("IMAGE_DIMENSION_LIMIT")
  }
  const decodedPixels = orientedWidth * orientedHeight
  if (!Number.isSafeInteger(decodedPixels) || decodedPixels > 20_000_000) {
    throw new Error("IMAGE_PIXEL_LIMIT")
  }
  let decodedSource
  try {
    decodedSource = await sharp(source, SHARP_INPUT_OPTIONS)
      .timeout({ seconds: 15 })
      .autoOrient()
      .raw()
      .toBuffer({ resolveWithObject: true })
  } catch (error) {
    rethrowSharpSourceFailure(error, command.detectedFormat)
  }
  assertObservedRssWithinCandidateBound()
  if (
    decodedSource.info.width !== orientedWidth ||
    decodedSource.info.height !== orientedHeight ||
    decodedSource.data.length !==
      decodedPixels * decodedSource.info.channels
  ) {
    throw new Error("IMAGE_DECODE_FAILED")
  }
  const hasAlpha = Boolean(metadata.hasAlpha)
  await writeFrame(
    FRAME_TYPES.FACTS,
    0xff,
    Buffer.from(
      JSON.stringify({
        protocolVersion: 2,
        detectedMimeType: command.detectedFormat,
        orientedWidth,
        orientedHeight,
        decodedPixels,
        frameCount: 1,
        hasAlpha,
        decoderVersions: sharp.versions,
      }),
      "utf8"
    )
  )

  if (command.jobKind === "INSPECTION_ONLY") {
    await writeFrame(
      FRAME_TYPES.RESULT,
      0xff,
      Buffer.from(
        JSON.stringify({ protocolVersion: 2, status: "ok" }),
        "utf8"
      )
    )
    return
  }

  for (let index = 0; index < TARGETS.length; index += 1) {
    assertObservedRssWithinCandidateBound()
    const actualWidth = Math.min(TARGETS[index], orientedWidth)
    const expectedHeight =
      actualWidth === orientedWidth
        ? orientedHeight
        : Math.max(
            1,
            Math.round((orientedHeight * actualWidth) / orientedWidth)
          )
    const output = await sharp(source, SHARP_INPUT_OPTIONS)
      .timeout({ seconds: 15 })
      .autoOrient()
      .toColourspace("srgb")
      .resize({
        width: actualWidth,
        fit: "inside",
        withoutEnlargement: true,
        kernel: sharp.kernel.lanczos3,
        fastShrinkOnLoad: false,
      })
      .webp(WEBP_OPTIONS)
      .toBuffer({ resolveWithObject: true })
    assertObservedRssWithinCandidateBound()
    if (
      output.info.format !== "webp" ||
      output.data.length < 1 ||
      output.data.length > LIMITS.WEBP_FRAME_BYTES
    ) {
      throw new Error(
        output.data.length > LIMITS.WEBP_FRAME_BYTES
          ? "IMAGE_RESOURCE_LIMIT"
          : "DERIVATIVE_GENERATION_FAILED"
      )
    }
    await inspectEncodedWebp(output.data, {
      width: actualWidth,
      height: expectedHeight,
      hasAlpha,
    })
    await writeFrame(FRAME_TYPES.WEBP_OUT, index, output.data)
  }
  await writeFrame(
    FRAME_TYPES.RESULT,
    0xff,
    Buffer.from(JSON.stringify({ protocolVersion: 2, status: "ok" }), "utf8")
  )
}

async function main() {
  try {
    await runJob()
  } catch (error) {
    const code =
      typeof error?.message === "string" &&
      ALLOWED_FAILURE_CODES.includes(error.message)
        ? error.message
        : "IMAGE_ENGINE_PROCESS_FAILED"
    try {
      await writeError(code)
    } finally {
      process.exitCode = 1
    }
  }
}

await main()
