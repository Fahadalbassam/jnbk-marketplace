import { createHash } from "node:crypto"

import {
  SERVICE_MEDIA_MAX_DECODED_PIXELS,
  SERVICE_MEDIA_MAX_EDGE_PX,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
  isServiceMediaAllowedDetectedMime,
} from "@/lib/uploads/policy"

export const SERVICE_MEDIA_BYTE_PARSER_POLICY_ID =
  "service-media-container-v1" as const
export const SERVICE_MEDIA_BYTE_PARSER_POLICY_VERSION = "v1" as const
export const SERVICE_MEDIA_MAX_READ_BYTES = SERVICE_MEDIA_MAX_SOURCE_BYTES + 1
export const SERVICE_MEDIA_MAX_METADATA_BYTES = 1_048_576
export const SERVICE_MEDIA_MAX_DERIVATIVE_BYTES = 16_777_216

export const IMAGE_CONTAINER_FAILURE_CODES = Object.freeze([
  "UNSUPPORTED_MEDIA_TYPE",
  "SOURCE_TOO_LARGE",
  "IMAGE_DIMENSION_LIMIT",
  "IMAGE_PIXEL_LIMIT",
  "ANIMATED_IMAGE_REJECTED",
  "MALFORMED_IMAGE",
] as const)

export type ImageContainerFailureCode =
  (typeof IMAGE_CONTAINER_FAILURE_CODES)[number]

export type ServiceMediaDetectedMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"

export type ImageContainerSuccess = Readonly<{
  ok: true
  detectedMimeType: ServiceMediaDetectedMime
  width: number
  height: number
  pixelCount: number
  hasAlpha: boolean
  sizeBytes: number
  sha256: string
}>

export type ImageContainerFailure = Readonly<{
  ok: false
  code: ImageContainerFailureCode
}>

export type ImageContainerResult = ImageContainerSuccess | ImageContainerFailure

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let crc = index
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
    }
    table[index] = crc >>> 0
  }
  return table
})()

function crc32(buffer: Buffer, start: number, end: number): number {
  let crc = 0xffffffff
  for (let index = start; index < end; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function readUint32Be(buffer: Buffer, offset: number): number | null {
  if (offset + 4 > buffer.length) return null
  const value = buffer.readUInt32BE(offset)
  return Number.isSafeInteger(value) ? value : null
}

function readUint32Le(buffer: Buffer, offset: number): number | null {
  if (offset + 4 > buffer.length) return null
  const value = buffer.readUInt32LE(offset)
  return Number.isSafeInteger(value) ? value : null
}

function readUint16Be(buffer: Buffer, offset: number): number | null {
  if (offset + 2 > buffer.length) return null
  const value = buffer.readUInt16BE(offset)
  return Number.isSafeInteger(value) ? value : null
}

function safeMultiply(left: number, right: number): number | null {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) return null
  if (left === 0 || right === 0) return 0
  const product = left * right
  return Number.isSafeInteger(product) && product / left === right
    ? product
    : null
}

function validateTiffHeader(
  buffer: Buffer,
  offset: number,
  length: number
): boolean {
  if (length < 8 || offset < 0 || offset + length > buffer.length) return false
  const littleEndian = buffer[offset] === 0x49 && buffer[offset + 1] === 0x49
  const bigEndian = buffer[offset] === 0x4d && buffer[offset + 1] === 0x4d
  if (!littleEndian && !bigEndian) return false
  const magic = littleEndian
    ? buffer.readUInt16LE(offset + 2)
    : buffer.readUInt16BE(offset + 2)
  const ifdOffset = littleEndian
    ? buffer.readUInt32LE(offset + 4)
    : buffer.readUInt32BE(offset + 4)
  return magic === 42 && ifdOffset >= 8 && ifdOffset <= length - 2
}

function validatePngIccPayload(
  buffer: Buffer,
  offset: number,
  length: number
): boolean {
  if (length < 5) return false
  const end = offset + length
  let separator = offset
  while (separator < end && buffer[separator] !== 0) separator += 1
  const nameLength = separator - offset
  if (nameLength < 1 || nameLength > 79 || separator + 3 > end) return false
  if (buffer[separator + 1] !== 0) return false
  const cmf = buffer[separator + 2]!
  const flg = buffer[separator + 3]!
  return (
    (cmf & 0x0f) === 8 &&
    (cmf >> 4) <= 7 &&
    ((cmf << 8) | flg) % 31 === 0 &&
    (flg & 0x20) === 0
  )
}

function validateIccProfileHeader(
  buffer: Buffer,
  offset: number,
  length: number
): boolean {
  if (length < 128 || offset < 0 || offset + length > buffer.length) {
    return false
  }
  return (
    buffer.readUInt32BE(offset) === length &&
    buffer.subarray(offset + 36, offset + 40).toString("ascii") === "acsp"
  )
}

export function checkedServiceMediaPixelCount(
  width: number,
  height: number
): number | null {
  const product = safeMultiply(width, height)
  return product !== null && product > 0 ? product : null
}

function fail(code: ImageContainerFailureCode): ImageContainerFailure {
  return Object.freeze({ ok: false, code })
}

function success(input: Readonly<{
  detectedMimeType: ServiceMediaDetectedMime
  width: number
  height: number
  hasAlpha: boolean
  sizeBytes: number
  sha256: string
}>): ImageContainerResult {
  const pixelCount = checkedServiceMediaPixelCount(input.width, input.height)
  if (
    pixelCount === null ||
    pixelCount < 1 ||
    pixelCount > SERVICE_MEDIA_MAX_DECODED_PIXELS
  ) {
    return fail("IMAGE_PIXEL_LIMIT")
  }
  if (
    input.width > SERVICE_MEDIA_MAX_EDGE_PX ||
    input.height > SERVICE_MEDIA_MAX_EDGE_PX
  ) {
    return fail("IMAGE_DIMENSION_LIMIT")
  }
  return Object.freeze({
    ok: true,
    detectedMimeType: input.detectedMimeType,
    width: input.width,
    height: input.height,
    pixelCount,
    hasAlpha: input.hasAlpha,
    sizeBytes: input.sizeBytes,
    sha256: input.sha256,
  })
}

function validateDimensions(width: number, height: number): boolean {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width > 0 &&
    height > 0
  )
}

function parseJpegContainer(
  buffer: Buffer,
  metadataBytes: { value: number }
): ImageContainerResult | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null
  }
  let offset = 2
  let width = 0
  let height = 0
  let hasAlpha = false
  let sawStartOfScan = false
  let sawEndOfImage = false
  let sawStartOfFrame = false
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return fail("MALFORMED_IMAGE")
    while (buffer[offset] === 0xff) offset += 1
    if (offset >= buffer.length) return fail("MALFORMED_IMAGE")
    const marker = buffer[offset]!
    offset += 1
    if (marker === 0xd9) {
      if (!sawStartOfScan) return fail("MALFORMED_IMAGE")
      sawEndOfImage = true
      if (offset !== buffer.length) return fail("MALFORMED_IMAGE")
      break
    }
    if (
      marker === 0x00 ||
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      return fail("MALFORMED_IMAGE")
    }
    if (offset + 2 > buffer.length) return fail("MALFORMED_IMAGE")
    const segmentLength = readUint16Be(buffer, offset)
    if (
      segmentLength === null ||
      segmentLength < 2 ||
      offset + segmentLength > buffer.length
    ) {
      return fail("MALFORMED_IMAGE")
    }
    const segmentStart = offset + 2
    const segmentEnd = offset + segmentLength
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      metadataBytes.value += segmentLength
      if (metadataBytes.value > SERVICE_MEDIA_MAX_METADATA_BYTES) {
        return fail("MALFORMED_IMAGE")
      }
      if (
        marker >= 0xe0 &&
        marker <= 0xef &&
        segmentEnd - segmentStart >= 6 &&
        buffer
          .subarray(segmentStart, segmentStart + 6)
          .toString("ascii")
          .startsWith("Exif\0\0")
      ) {
        if (
          !validateTiffHeader(
            buffer,
            segmentStart + 6,
            segmentEnd - segmentStart - 6
          )
        ) {
          return fail("MALFORMED_IMAGE")
        }
      }
      if (
        marker >= 0xe0 &&
        marker <= 0xef &&
        segmentEnd - segmentStart >= 4 &&
        buffer.subarray(segmentStart, segmentStart + 4).toString("ascii") ===
          "MPF\0"
      ) {
        return fail("MALFORMED_IMAGE")
      }
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (sawStartOfFrame) return fail("MALFORMED_IMAGE")
      if (segmentLength < 7) return fail("MALFORMED_IMAGE")
      const frameHeight = readUint16Be(buffer, segmentStart + 1)
      const frameWidth = readUint16Be(buffer, segmentStart + 3)
      if (
        frameHeight === null ||
        frameWidth === null ||
        !validateDimensions(frameWidth, frameHeight)
      ) {
        return fail("MALFORMED_IMAGE")
      }
      height = frameHeight
      width = frameWidth
      const components = buffer[segmentStart + 5]
      if (!Number.isSafeInteger(components) || components! < 1 || components! > 4) {
        return fail("MALFORMED_IMAGE")
      }
      hasAlpha = false
      sawStartOfFrame = true
    }
    if (marker === 0xda) {
      if (!sawStartOfFrame) return fail("MALFORMED_IMAGE")
      sawStartOfScan = true
      let scanOffset = segmentEnd
      while (scanOffset < buffer.length - 1) {
        if (buffer[scanOffset] !== 0xff) {
          scanOffset += 1
          continue
        }
        const markerStart = scanOffset
        while (scanOffset < buffer.length && buffer[scanOffset] === 0xff) {
          scanOffset += 1
        }
        if (scanOffset >= buffer.length) return fail("MALFORMED_IMAGE")
        const scanMarker = buffer[scanOffset]!
        if (scanMarker === 0x00 || (scanMarker >= 0xd0 && scanMarker <= 0xd7)) {
          scanOffset += 1
          continue
        }
        offset = markerStart
        if (scanMarker === 0xd9) {
          offset = scanOffset + 1
          sawEndOfImage = true
          if (offset !== buffer.length) {
            return fail("MALFORMED_IMAGE")
          }
        }
        break
      }
      if (sawEndOfImage) break
      if (offset === segmentEnd) return fail("MALFORMED_IMAGE")
      continue
    }
    offset = segmentEnd
  }
  if (
    !sawStartOfFrame ||
    !sawStartOfScan ||
    !sawEndOfImage ||
    !validateDimensions(width, height)
  ) {
    return fail("MALFORMED_IMAGE")
  }
  return success({
    detectedMimeType: "image/jpeg",
    width,
    height,
    hasAlpha,
    sizeBytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  })
}

function parsePngContainer(
  buffer: Buffer,
  metadataBytes: { value: number }
): ImageContainerResult | null {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null
  }
  let offset = 8
  let width = 0
  let height = 0
  let hasAlpha = false
  let sawIhdr = false
  let sawIdat = false
  let sawIend = false
  let sawPlte = false
  let sawTrns = false
  let idatSequenceEnded = false
  let colorType = -1
  let chunkIndex = 0
  while (offset < buffer.length) {
    const chunkLength = readUint32Be(buffer, offset)
    if (chunkLength === null) return fail("MALFORMED_IMAGE")
    const chunkTypeOffset = offset + 4
    if (chunkTypeOffset + 4 > buffer.length) return fail("MALFORMED_IMAGE")
    const chunkType = buffer.subarray(chunkTypeOffset, chunkTypeOffset + 4).toString("ascii")
    if (!/^[A-Za-z]{4}$/u.test(chunkType) || /[a-z]/u.test(chunkType[2]!)) {
      return fail("MALFORMED_IMAGE")
    }
    const dataOffset = chunkTypeOffset + 4
    const crcOffset = dataOffset + chunkLength
    const nextOffset = crcOffset + 4
    if (
      chunkLength < 0 ||
      !Number.isSafeInteger(chunkLength) ||
      nextOffset > buffer.length
    ) {
      return fail("MALFORMED_IMAGE")
    }
    const expectedCrc = readUint32Be(buffer, crcOffset)
    if (expectedCrc === null) return fail("MALFORMED_IMAGE")
    const actualCrc = crc32(
      buffer,
      chunkTypeOffset,
      chunkTypeOffset + 4 + chunkLength
    )
    if (actualCrc !== expectedCrc) return fail("MALFORMED_IMAGE")
    if (chunkIndex === 0 && chunkType !== "IHDR") {
      return fail("MALFORMED_IMAGE")
    }
    if (!sawIhdr && chunkType !== "IHDR") return fail("MALFORMED_IMAGE")
    if (chunkType === "acTL" || chunkType === "fcTL" || chunkType === "fdAT") {
      return fail("ANIMATED_IMAGE_REJECTED")
    }
    if (chunkType === "IHDR") {
      if (sawIhdr || chunkLength !== 13) return fail("MALFORMED_IMAGE")
      const parsedWidth = readUint32Be(buffer, dataOffset)
      const parsedHeight = readUint32Be(buffer, dataOffset + 4)
      const bitDepth = buffer[dataOffset + 8]
      const parsedColorType = buffer[dataOffset + 9]
      const compression = buffer[dataOffset + 10]
      const filter = buffer[dataOffset + 11]
      const interlace = buffer[dataOffset + 12]
      if (
        parsedWidth === null ||
        parsedHeight === null ||
        !validateDimensions(parsedWidth, parsedHeight) ||
        bitDepth === undefined ||
        parsedColorType === undefined ||
        compression !== 0 ||
        filter !== 0 ||
        (interlace !== 0 && interlace !== 1) ||
        !validPngBitDepth(parsedColorType, bitDepth)
      ) {
        return fail("MALFORMED_IMAGE")
      }
      width = parsedWidth
      height = parsedHeight
      colorType = parsedColorType
      hasAlpha = colorType === 4 || colorType === 6
      sawIhdr = true
    } else if (chunkType === "PLTE") {
      if (
        sawPlte ||
        sawIdat ||
        chunkLength < 3 ||
        chunkLength > 768 ||
        chunkLength % 3 !== 0 ||
        colorType === 0 ||
        colorType === 4
      ) {
        return fail("MALFORMED_IMAGE")
      }
      sawPlte = true
    } else if (chunkType === "tRNS") {
      if (
        sawTrns ||
        sawIdat ||
        colorType === 4 ||
        colorType === 6 ||
        (colorType === 0 && chunkLength !== 2) ||
        (colorType === 2 && chunkLength !== 6) ||
        (colorType === 3 && (!sawPlte || chunkLength < 1 || chunkLength > 256))
      ) {
        return fail("MALFORMED_IMAGE")
      }
      sawTrns = true
      hasAlpha = true
    } else if (chunkType === "IDAT") {
      if (idatSequenceEnded || (colorType === 3 && !sawPlte)) {
        return fail("MALFORMED_IMAGE")
      }
      sawIdat = true
    } else if (chunkType === "IEND") {
      if (chunkLength !== 0 || !sawIdat) return fail("MALFORMED_IMAGE")
      sawIend = true
      if (nextOffset !== buffer.length) return fail("MALFORMED_IMAGE")
      break
    } else if (
      chunkType === "iCCP" ||
      chunkType === "tEXt" ||
      chunkType === "zTXt" ||
      chunkType === "iTXt" ||
      chunkType === "eXIf"
    ) {
      if (
        (chunkType === "iCCP" &&
          !validatePngIccPayload(buffer, dataOffset, chunkLength)) ||
        (chunkType === "eXIf" &&
          !validateTiffHeader(buffer, dataOffset, chunkLength))
      ) {
        return fail("MALFORMED_IMAGE")
      }
      metadataBytes.value += chunkLength
      if (metadataBytes.value > SERVICE_MEDIA_MAX_METADATA_BYTES) {
        return fail("MALFORMED_IMAGE")
      }
    } else if (sawIdat) {
      idatSequenceEnded = true
    }
    if (chunkType !== "IDAT" && sawIdat && chunkType !== "IEND") {
      idatSequenceEnded = true
    }
    if (chunkType[0] === chunkType[0]!.toUpperCase() &&
        !["IHDR", "PLTE", "IDAT", "IEND"].includes(chunkType)) {
      return fail("MALFORMED_IMAGE")
    }
    offset = nextOffset
    chunkIndex += 1
  }
  if (!sawIhdr || !sawIdat || !sawIend || !validateDimensions(width, height)) {
    return fail("MALFORMED_IMAGE")
  }
  return success({
    detectedMimeType: "image/png",
    width,
    height,
    hasAlpha,
    sizeBytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  })
}

function validPngBitDepth(colorType: number, bitDepth: number): boolean {
  const allowed: Readonly<Record<number, readonly number[]>> = Object.freeze({
    0: Object.freeze([1, 2, 4, 8, 16]),
    2: Object.freeze([8, 16]),
    3: Object.freeze([1, 2, 4, 8]),
    4: Object.freeze([8, 16]),
    6: Object.freeze([8, 16]),
  })
  return allowed[colorType]?.includes(bitDepth) ?? false
}

function parseWebpContainer(
  buffer: Buffer,
  metadataBytes: { value: number }
): ImageContainerResult | null {
  if (buffer.length < 12) return null
  if (buffer.subarray(0, 4).toString("ascii") !== "RIFF") return null
  if (buffer.subarray(8, 12).toString("ascii") !== "WEBP") return null
  const riffSize = readUint32Le(buffer, 4)
  if (
    riffSize === null ||
    riffSize + 8 !== buffer.length ||
    riffSize < 4
  ) {
    return fail("MALFORMED_IMAGE")
  }
  let offset = 12
  let width = 0
  let height = 0
  let hasAlpha = false
  let imageChunkCount = 0
  let sawVp8x = false
  let sawAlphaChunk = false
  let vp8xFlags = 0
  let canvasWidth = 0
  let canvasHeight = 0
  const metadataChunks = new Set<string>()
  while (offset + 8 <= buffer.length) {
    const chunkType = buffer.subarray(offset, offset + 4).toString("ascii")
    const chunkSize = readUint32Le(buffer, offset + 4)
    if (chunkSize === null || !Number.isSafeInteger(chunkSize)) {
      return fail("MALFORMED_IMAGE")
    }
    const paddedSize = chunkSize + (chunkSize % 2)
    const dataOffset = offset + 8
    const nextOffset = dataOffset + paddedSize
    if (nextOffset > buffer.length) return fail("MALFORMED_IMAGE")
    if (chunkSize % 2 === 1 && buffer[nextOffset - 1] !== 0) {
      return fail("MALFORMED_IMAGE")
    }
    if (chunkType === "ANIM" || chunkType === "ANMF") {
      return fail("ANIMATED_IMAGE_REJECTED")
    }
    if (chunkType === "VP8X") {
      if (sawVp8x || offset !== 12 || chunkSize !== 10) {
        return fail("MALFORMED_IMAGE")
      }
      const flags = buffer[dataOffset]
      if (flags === undefined || (flags & 0xc1) !== 0) {
        return fail("MALFORMED_IMAGE")
      }
      if ((flags & 0x02) !== 0) {
        return fail("ANIMATED_IMAGE_REJECTED")
      }
      const canvasWidthRaw = readUint24Le(buffer, dataOffset + 4)
      const canvasHeightRaw = readUint24Le(buffer, dataOffset + 7)
      if (canvasWidthRaw === null || canvasHeightRaw === null) {
        return fail("MALFORMED_IMAGE")
      }
      canvasWidth = 1 + canvasWidthRaw
      canvasHeight = 1 + canvasHeightRaw
      if (!validateDimensions(canvasWidth, canvasHeight)) {
        return fail("MALFORMED_IMAGE")
      }
      vp8xFlags = flags
      sawVp8x = true
    }
    if (chunkType === "ICCP" || chunkType === "EXIF" || chunkType === "XMP ") {
      if (metadataChunks.has(chunkType)) return fail("MALFORMED_IMAGE")
      metadataChunks.add(chunkType)
      metadataBytes.value += chunkSize
      if (metadataBytes.value > SERVICE_MEDIA_MAX_METADATA_BYTES) {
        return fail("MALFORMED_IMAGE")
      }
      if (
        (chunkType === "ICCP" &&
          !validateIccProfileHeader(buffer, dataOffset, chunkSize)) ||
        (chunkType === "EXIF" &&
          !(
            validateTiffHeader(buffer, dataOffset, chunkSize) ||
            (chunkSize > 6 &&
              buffer
                .subarray(dataOffset, dataOffset + 6)
                .toString("ascii") === "Exif\0\0" &&
              validateTiffHeader(
                buffer,
                dataOffset + 6,
                chunkSize - 6
              ))
          ))
      ) {
        return fail("MALFORMED_IMAGE")
      }
    }
    if (chunkType === "ALPH") {
      if (sawAlphaChunk || imageChunkCount > 0 || !sawVp8x) {
        return fail("MALFORMED_IMAGE")
      }
      sawAlphaChunk = true
      hasAlpha = true
    }
    if (chunkType === "VP8 ") {
      if (
        imageChunkCount !== 0 ||
        chunkSize < 10 ||
        (buffer[dataOffset]! & 0x01) !== 0 ||
        buffer[dataOffset + 3] !== 0x9d ||
        buffer[dataOffset + 4] !== 0x01 ||
        buffer[dataOffset + 5] !== 0x2a
      ) {
        return fail("MALFORMED_IMAGE")
      }
      const parsedWidth =
        ((buffer[dataOffset + 7]! << 8) | buffer[dataOffset + 6]!) & 0x3fff
      const parsedHeight =
        ((buffer[dataOffset + 9]! << 8) | buffer[dataOffset + 8]!) & 0x3fff
      if (!validateDimensions(parsedWidth, parsedHeight)) {
        return fail("MALFORMED_IMAGE")
      }
      width = parsedWidth
      height = parsedHeight
      imageChunkCount += 1
    }
    if (chunkType === "VP8L") {
      if (imageChunkCount !== 0 || chunkSize < 5) return fail("MALFORMED_IMAGE")
      const signature = buffer[dataOffset]
      if (signature !== 0x2f) return fail("MALFORMED_IMAGE")
      const bits =
        buffer[dataOffset + 1]! |
        (buffer[dataOffset + 2]! << 8) |
        (buffer[dataOffset + 3]! << 16) |
        (buffer[dataOffset + 4]! << 24)
      const parsedWidth = (bits & 0x3fff) + 1
      const parsedHeight = ((bits >> 14) & 0x3fff) + 1
      if (!validateDimensions(parsedWidth, parsedHeight) || (bits >>> 29) !== 0) {
        return fail("MALFORMED_IMAGE")
      }
      width = parsedWidth
      height = parsedHeight
      hasAlpha = ((bits >> 28) & 1) === 1
      imageChunkCount += 1
    }
    offset = nextOffset
  }
  if (
    offset !== buffer.length ||
    imageChunkCount !== 1 ||
    !validateDimensions(width, height) ||
    (sawVp8x && (canvasWidth !== width || canvasHeight !== height)) ||
    (sawVp8x && ((vp8xFlags & 0x10) !== 0) !== hasAlpha) ||
    (sawVp8x && ((vp8xFlags & 0x20) !== 0) !== metadataChunks.has("ICCP")) ||
    (sawVp8x && ((vp8xFlags & 0x08) !== 0) !== metadataChunks.has("EXIF")) ||
    (sawVp8x && ((vp8xFlags & 0x04) !== 0) !== metadataChunks.has("XMP ")) ||
    (!sawVp8x && (sawAlphaChunk || metadataChunks.size > 0))
  ) {
    return fail("MALFORMED_IMAGE")
  }
  return success({
    detectedMimeType: "image/webp",
    width,
    height,
    hasAlpha,
    sizeBytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  })
}

function readUint24Le(buffer: Buffer, offset: number): number | null {
  if (offset + 3 > buffer.length) return null
  const value =
    buffer[offset]! | (buffer[offset + 1]! << 8) | (buffer[offset + 2]! << 16)
  return Number.isSafeInteger(value) ? value : null
}

/** Bounded source reader: rejects before buffering more than 15 MiB + 1 byte. */
export function readBoundedSourceBytes(
  chunks: readonly Buffer[]
): Readonly<{ ok: true; bytes: Buffer } | { ok: false; code: ImageContainerFailureCode }> {
  let total = 0
  const parts: Buffer[] = []
  for (const chunk of chunks) {
    if (!Buffer.isBuffer(chunk)) {
      return Object.freeze({ ok: false, code: "MALFORMED_IMAGE" })
    }
    if (chunk.length > SERVICE_MEDIA_MAX_READ_BYTES - total) {
      return Object.freeze({ ok: false, code: "SOURCE_TOO_LARGE" })
    }
    total += chunk.length
    parts.push(chunk)
  }
  if (total < 1) {
    return Object.freeze({ ok: false, code: "MALFORMED_IMAGE" })
  }
  if (total > SERVICE_MEDIA_MAX_SOURCE_BYTES) {
    return Object.freeze({ ok: false, code: "SOURCE_TOO_LARGE" })
  }
  return Object.freeze({ ok: true, bytes: Buffer.concat(parts, total) })
}

/** Authoritative actual-byte container classification for admitted source classes. */
export function classifyServiceMediaImageContainer(
  bytes: Buffer
): ImageContainerResult {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1) {
    return fail("MALFORMED_IMAGE")
  }
  if (bytes.length > SERVICE_MEDIA_MAX_SOURCE_BYTES) {
    return fail("SOURCE_TOO_LARGE")
  }
  const metadataBytes = { value: 0 }
  const parsers = [parseJpegContainer, parsePngContainer, parseWebpContainer]
  let unsupported = true
  for (const parser of parsers) {
    const result = parser(bytes, metadataBytes)
    if (result === null) continue
    unsupported = false
    if (!result.ok) return result
    if (!isServiceMediaAllowedDetectedMime(result.detectedMimeType)) {
      return fail("UNSUPPORTED_MEDIA_TYPE")
    }
    return result
  }
  return fail(unsupported ? "UNSUPPORTED_MEDIA_TYPE" : "MALFORMED_IMAGE")
}

export function classifyServiceMediaWebpDerivativeContainer(
  bytes: Buffer
): ImageContainerResult {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1) {
    return fail("MALFORMED_IMAGE")
  }
  if (bytes.length > SERVICE_MEDIA_MAX_DERIVATIVE_BYTES) {
    return fail("SOURCE_TOO_LARGE")
  }
  const result = parseWebpContainer(bytes, { value: 0 })
  if (result === null || !result.ok || result.detectedMimeType !== "image/webp") {
    return result ?? fail("UNSUPPORTED_MEDIA_TYPE")
  }
  return result
}

export function detectServiceMediaMimeFromBytes(
  bytes: Buffer
): ServiceMediaDetectedMime | null {
  const result = classifyServiceMediaImageContainer(bytes)
  return result.ok ? result.detectedMimeType : null
}
