export const IMAGE_WORKER_PROTOCOL_VERSION = 2 as const
export const IMAGE_WORKER_FRAME_MAGIC = Buffer.from("JNIM", "ascii")

export const IMAGE_WORKER_LIMITS = Object.freeze({
  COMMAND_JSON_BYTES: 4_096,
  SOURCE_BYTES: 15_728_640,
  WEBP_FRAME_BYTES: 16_777_216,
  WEBP_AGGREGATE_BYTES: 50_331_648,
  RESULT_JSON_BYTES: 16_384,
  STDERR_BYTES: 8_192,
  STDOUT_TOTAL_BYTES: 50_352_128,
  JOBS_PER_CHILD: 1,
  PARENT_WALL_TIMEOUT_MS: 20_000,
  SHARP_TIMEOUT_SECONDS: 15,
} as const)

export const IMAGE_WORKER_FRAME_TYPES = Object.freeze({
  COMMAND: 0x01,
  SOURCE: 0x02,
  WEBP_OUT: 0x03,
  FACTS: 0x04,
  RESULT: 0x05,
} as const)

export type ImageWorkerFrameType =
  (typeof IMAGE_WORKER_FRAME_TYPES)[keyof typeof IMAGE_WORKER_FRAME_TYPES]

export const IMAGE_WORKER_JOB_KINDS = Object.freeze([
  "INSPECTION_ONLY",
  "DERIVATIVES_ONLY",
] as const)

export type ImageWorkerJobKind = (typeof IMAGE_WORKER_JOB_KINDS)[number]

type ImageWorkerCommandBaseV2 = Readonly<{
  protocolVersion: typeof IMAGE_WORKER_PROTOCOL_VERSION
  detectedFormat: "image/jpeg" | "image/png" | "image/webp"
  sourceSha256: string
}>

export type ImageWorkerInspectionCommandV2 = ImageWorkerCommandBaseV2 &
  Readonly<{ jobKind: "INSPECTION_ONLY" }>

export type ImageWorkerDerivativesCommandV2 = ImageWorkerCommandBaseV2 &
  Readonly<{
    jobKind: "DERIVATIVES_ONLY"
    targets: readonly [480, 960, 1600]
  }>

export type ImageWorkerCommandV2 =
  | ImageWorkerInspectionCommandV2
  | ImageWorkerDerivativesCommandV2

export type ImageWorkerFactsV2 = Readonly<{
  protocolVersion: typeof IMAGE_WORKER_PROTOCOL_VERSION
  detectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  orientedWidth: number
  orientedHeight: number
  decodedPixels: number
  frameCount: 1
  hasAlpha: boolean
  decoderVersions: Readonly<Record<string, string>>
}>

export type ImageWorkerResultV2 =
  | Readonly<{
      protocolVersion: typeof IMAGE_WORKER_PROTOCOL_VERSION
      status: "ok"
    }>
  | Readonly<{
      protocolVersion: typeof IMAGE_WORKER_PROTOCOL_VERSION
      status: "error"
      failureCode: (typeof IMAGE_WORKER_FAILURE_CODES)[number]
    }>

export type ImageWorkerFrame = Readonly<{
  type: ImageWorkerFrameType
  slot: number
  payload: Buffer
}>

export type ImageWorkerProtocolSuccessV2 =
  | Readonly<{
      ok: true
      jobKind: "INSPECTION_ONLY"
      facts: ImageWorkerFactsV2
    }>
  | Readonly<{
      ok: true
      jobKind: "DERIVATIVES_ONLY"
      facts: ImageWorkerFactsV2
      webpOutputs: readonly [Buffer, Buffer, Buffer]
    }>

export type ImageWorkerProtocolFailureV2 = Readonly<{
  ok: false
  failureCode: (typeof IMAGE_WORKER_FAILURE_CODES)[number]
}>

const FRAME_HEADER_BYTES = 10
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true })

export const IMAGE_WORKER_FAILURE_CODES = Object.freeze([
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
] as const)

function validateSlot(type: ImageWorkerFrameType, slot: number): boolean {
  if (type === IMAGE_WORKER_FRAME_TYPES.WEBP_OUT) {
    return slot >= 0 && slot <= 2
  }
  return slot === 0xff
}

function maxPayloadBytes(type: ImageWorkerFrameType): number {
  switch (type) {
    case IMAGE_WORKER_FRAME_TYPES.COMMAND:
      return IMAGE_WORKER_LIMITS.COMMAND_JSON_BYTES
    case IMAGE_WORKER_FRAME_TYPES.SOURCE:
      return IMAGE_WORKER_LIMITS.SOURCE_BYTES
    case IMAGE_WORKER_FRAME_TYPES.WEBP_OUT:
      return IMAGE_WORKER_LIMITS.WEBP_FRAME_BYTES
    case IMAGE_WORKER_FRAME_TYPES.FACTS:
    case IMAGE_WORKER_FRAME_TYPES.RESULT:
      return IMAGE_WORKER_LIMITS.RESULT_JSON_BYTES
    default:
      return 0
  }
}

function isFrameType(value: number): value is ImageWorkerFrameType {
  return Object.values(IMAGE_WORKER_FRAME_TYPES).includes(
    value as ImageWorkerFrameType
  )
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  )
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort()
  const expected = [...keys].sort()
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  )
}

function parseStrictJson(payload: Buffer): unknown {
  return JSON.parse(UTF8_DECODER.decode(payload)) as unknown
}

export function encodeImageWorkerFrame(frame: ImageWorkerFrame): Buffer {
  if (!validateSlot(frame.type, frame.slot)) {
    throw new TypeError("Invalid image worker frame slot")
  }
  const maxBytes = maxPayloadBytes(frame.type)
  if (
    !Buffer.isBuffer(frame.payload) ||
    frame.payload.length < 1 ||
    frame.payload.length > maxBytes
  ) {
    throw new TypeError("Invalid image worker frame payload")
  }
  const header = Buffer.alloc(FRAME_HEADER_BYTES)
  IMAGE_WORKER_FRAME_MAGIC.copy(header, 0)
  header[4] = frame.type
  header[5] = frame.slot
  header.writeUInt32BE(frame.payload.length, 6)
  return Buffer.concat([header, frame.payload])
}

export class ImageWorkerFrameParser {
  private buffer = Buffer.alloc(0)
  private totalStdoutBytes = 0
  private webpAggregateBytes = 0
  private readonly maxTotalBytes: number
  private readonly isStdout: boolean
  private frameCount = 0
  private readonly seenFrameKeys = new Set<string>()
  private resultSeen = false

  constructor(input: Readonly<{ isStdout?: boolean; maxTotalBytes?: number }> = {}) {
    this.isStdout = input.isStdout ?? false
    this.maxTotalBytes =
      input.maxTotalBytes ??
      (this.isStdout
        ? IMAGE_WORKER_LIMITS.STDOUT_TOTAL_BYTES
        : IMAGE_WORKER_LIMITS.SOURCE_BYTES + IMAGE_WORKER_LIMITS.COMMAND_JSON_BYTES + 64)
  }

  push(chunk: Buffer): ImageWorkerFrame[] {
    if (!Buffer.isBuffer(chunk) || chunk.length === 0) return []
    this.totalStdoutBytes += chunk.length
    if (this.totalStdoutBytes > this.maxTotalBytes) {
      throw new TypeError("Image worker frame stream exceeded bound")
    }
    this.buffer = Buffer.concat([this.buffer, chunk])
    const frames: ImageWorkerFrame[] = []
    while (this.buffer.length >= FRAME_HEADER_BYTES) {
      if (!this.buffer.subarray(0, 4).equals(IMAGE_WORKER_FRAME_MAGIC)) {
        throw new TypeError("Image worker frame magic mismatch")
      }
      const type = this.buffer[4]!
      const slot = this.buffer[5]!
      const length = this.buffer.readUInt32BE(6)
      if (
        !Number.isSafeInteger(length) ||
        length < 1 ||
        !isFrameType(type) ||
        !validateSlot(type, slot) ||
        length > maxPayloadBytes(type) ||
        (this.isStdout &&
          (type === IMAGE_WORKER_FRAME_TYPES.COMMAND ||
            type === IMAGE_WORKER_FRAME_TYPES.SOURCE)) ||
        (!this.isStdout &&
          type !== IMAGE_WORKER_FRAME_TYPES.COMMAND &&
          type !== IMAGE_WORKER_FRAME_TYPES.SOURCE)
      ) {
        throw new TypeError("Image worker frame length invalid")
      }
      const total = FRAME_HEADER_BYTES + length
      if (this.buffer.length < total) break
      const payload = this.buffer.subarray(FRAME_HEADER_BYTES, total)
      this.frameCount += 1
      if (this.frameCount > (this.isStdout ? 5 : 2)) {
        throw new TypeError("Image worker frame count exceeded")
      }
      const frameKey = `${type}:${slot}`
      if (this.seenFrameKeys.has(frameKey) || this.resultSeen) {
        throw new TypeError("Duplicate or post-result image worker frame")
      }
      this.seenFrameKeys.add(frameKey)
      if (this.isStdout && type === IMAGE_WORKER_FRAME_TYPES.RESULT) {
        this.resultSeen = true
      }
      if (!this.isStdout) {
        const expectedType =
          this.frameCount === 1
            ? IMAGE_WORKER_FRAME_TYPES.COMMAND
            : IMAGE_WORKER_FRAME_TYPES.SOURCE
        if (type !== expectedType) {
          throw new TypeError("Image worker input frame order rejected")
        }
      }
      if (type === IMAGE_WORKER_FRAME_TYPES.WEBP_OUT) {
        this.webpAggregateBytes += length
        if (this.webpAggregateBytes > IMAGE_WORKER_LIMITS.WEBP_AGGREGATE_BYTES) {
          throw new TypeError("Image worker webp aggregate bound exceeded")
        }
      }
      frames.push(
        Object.freeze({
          type: type as ImageWorkerFrameType,
          slot,
          payload: Buffer.from(payload),
        })
      )
      this.buffer = this.buffer.subarray(total)
    }
    return frames
  }

  rejectTrailingBytes(): void {
    if (this.buffer.length > 0) {
      throw new TypeError("Image worker trailing frame bytes")
    }
  }
}

export function parseImageWorkerCommand(payload: Buffer): ImageWorkerCommandV2 {
  const parsed = parseStrictJson(payload)
  if (
    !isPlainRecord(parsed) ||
    parsed.protocolVersion !== IMAGE_WORKER_PROTOCOL_VERSION ||
    !IMAGE_WORKER_JOB_KINDS.includes(parsed.jobKind as ImageWorkerJobKind) ||
    typeof parsed.detectedFormat !== "string" ||
    !["image/jpeg", "image/png", "image/webp"].includes(parsed.detectedFormat) ||
    typeof parsed.sourceSha256 !== "string" ||
    !/^[0-9a-f]{64}$/u.test(parsed.sourceSha256)
  ) {
    throw new TypeError("Invalid image worker command")
  }
  if (parsed.jobKind === "INSPECTION_ONLY") {
    if (
      !hasExactKeys(parsed, [
        "protocolVersion",
        "jobKind",
        "detectedFormat",
        "sourceSha256",
      ])
    ) {
      throw new TypeError("Invalid image worker command")
    }
    return Object.freeze({
      protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION,
      jobKind: "INSPECTION_ONLY",
      detectedFormat: parsed.detectedFormat,
      sourceSha256: parsed.sourceSha256,
    }) as ImageWorkerInspectionCommandV2
  }
  if (
    !hasExactKeys(parsed, [
      "protocolVersion",
      "jobKind",
      "detectedFormat",
      "sourceSha256",
      "targets",
    ]) ||
    !Array.isArray(parsed.targets) ||
    parsed.targets.length !== 3 ||
    parsed.targets[0] !== 480 ||
    parsed.targets[1] !== 960 ||
    parsed.targets[2] !== 1600
  ) {
    throw new TypeError("Invalid image worker command")
  }
  return Object.freeze({
    protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION,
    jobKind: "DERIVATIVES_ONLY",
    detectedFormat: parsed.detectedFormat,
    sourceSha256: parsed.sourceSha256,
    targets: Object.freeze([480, 960, 1600]) as readonly [480, 960, 1600],
  }) as ImageWorkerDerivativesCommandV2
}

export function parseImageWorkerFacts(payload: Buffer): ImageWorkerFactsV2 {
  const parsed = parseStrictJson(payload)
  if (
    !isPlainRecord(parsed) ||
    !hasExactKeys(parsed, [
      "protocolVersion",
      "detectedMimeType",
      "orientedWidth",
      "orientedHeight",
      "decodedPixels",
      "frameCount",
      "hasAlpha",
      "decoderVersions",
    ]) ||
    parsed.protocolVersion !== IMAGE_WORKER_PROTOCOL_VERSION ||
    typeof parsed.detectedMimeType !== "string" ||
    !["image/jpeg", "image/png", "image/webp"].includes(parsed.detectedMimeType) ||
    !Number.isSafeInteger(parsed.orientedWidth) ||
    !Number.isSafeInteger(parsed.orientedHeight) ||
    !Number.isSafeInteger(parsed.decodedPixels) ||
    (parsed.orientedWidth as number) < 1 ||
    (parsed.orientedHeight as number) < 1 ||
    (parsed.orientedWidth as number) > 4_096 ||
    (parsed.orientedHeight as number) > 4_096 ||
    (parsed.decodedPixels as number) < 1 ||
    (parsed.decodedPixels as number) > 20_000_000 ||
    parsed.decodedPixels !==
      (parsed.orientedWidth as number) * (parsed.orientedHeight as number) ||
    parsed.frameCount !== 1 ||
    typeof parsed.hasAlpha !== "boolean" ||
    !parsed.decoderVersions ||
    !isPlainRecord(parsed.decoderVersions) ||
    Object.keys(parsed.decoderVersions).length < 3 ||
    Object.keys(parsed.decoderVersions).length > 64 ||
    Object.entries(parsed.decoderVersions).some(
      ([key, value]) =>
        !/^[a-z0-9_-]{1,64}$/u.test(key) ||
        typeof value !== "string" ||
        value.length < 1 ||
        value.length > 64
    )
  ) {
    throw new TypeError("Invalid image worker facts")
  }
  const decoderVersions = Object.freeze(
    Object.fromEntries(Object.entries(parsed.decoderVersions).sort(([a], [b]) => a.localeCompare(b)))
  ) as Readonly<Record<string, string>>
  return Object.freeze({
    protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION,
    detectedMimeType: parsed.detectedMimeType,
    orientedWidth: parsed.orientedWidth,
    orientedHeight: parsed.orientedHeight,
    decodedPixels: parsed.decodedPixels,
    frameCount: 1,
    hasAlpha: parsed.hasAlpha,
    decoderVersions,
  }) as ImageWorkerFactsV2
}

export function parseImageWorkerResult(payload: Buffer): ImageWorkerResultV2 {
  const parsed = parseStrictJson(payload)
  if (
    !isPlainRecord(parsed) ||
    parsed.protocolVersion !== IMAGE_WORKER_PROTOCOL_VERSION ||
    (parsed.status !== "ok" && parsed.status !== "error") ||
    (parsed.status === "ok" &&
      (!hasExactKeys(parsed, ["protocolVersion", "status"]) ||
        parsed.failureCode !== undefined)) ||
    (parsed.status === "error" &&
      (!hasExactKeys(parsed, ["protocolVersion", "status", "failureCode"]) ||
        typeof parsed.failureCode !== "string" ||
        !IMAGE_WORKER_FAILURE_CODES.includes(
          parsed.failureCode as (typeof IMAGE_WORKER_FAILURE_CODES)[number]
        )))
  ) {
    throw new TypeError("Invalid image worker result")
  }
  return Object.freeze(
    parsed.status === "ok"
      ? { protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION, status: "ok" }
      : {
          protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION,
          status: "error",
          failureCode: parsed.failureCode,
        }
  ) as ImageWorkerResultV2
}

function frameSequenceMatches(
  frames: readonly ImageWorkerFrame[],
  expected: readonly Readonly<{ type: ImageWorkerFrameType; slot: number }>[]
): boolean {
  return (
    frames.length === expected.length &&
    frames.every(
      (frame, index) =>
        frame.type === expected[index]?.type && frame.slot === expected[index]?.slot
    )
  )
}

/**
 * Validates the complete child output as one mode-specific protocol message.
 * Error output may be a strict prefix of the success grammar followed by one
 * error result; callers discard every prefix frame and accept no partial work.
 */
export function parseImageWorkerOutputFrames(
  jobKind: ImageWorkerJobKind,
  frames: readonly ImageWorkerFrame[],
  exitCode: number | null
): ImageWorkerProtocolSuccessV2 | ImageWorkerProtocolFailureV2 {
  if (!IMAGE_WORKER_JOB_KINDS.includes(jobKind) || frames.length < 1) {
    throw new TypeError("Invalid image worker output grammar")
  }
  const resultFrames = frames.filter(
    (frame) => frame.type === IMAGE_WORKER_FRAME_TYPES.RESULT
  )
  if (
    resultFrames.length !== 1 ||
    frames.at(-1) !== resultFrames[0] ||
    resultFrames[0]?.slot !== 0xff
  ) {
    throw new TypeError("Invalid image worker output grammar")
  }
  const result = parseImageWorkerResult(resultFrames[0].payload)
  const successPrefix =
    jobKind === "INSPECTION_ONLY"
      ? ([
          { type: IMAGE_WORKER_FRAME_TYPES.FACTS, slot: 0xff },
        ] as const)
      : ([
          { type: IMAGE_WORKER_FRAME_TYPES.FACTS, slot: 0xff },
          { type: IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, slot: 0 },
          { type: IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, slot: 1 },
          { type: IMAGE_WORKER_FRAME_TYPES.WEBP_OUT, slot: 2 },
        ] as const)
  const prefix = frames.slice(0, -1)
  if (result.status === "error") {
    if (
      exitCode === 0 ||
      prefix.length > successPrefix.length ||
      !prefix.every(
        (frame, index) =>
          frame.type === successPrefix[index]?.type &&
          frame.slot === successPrefix[index]?.slot
      )
    ) {
      throw new TypeError("Invalid image worker error grammar")
    }
    if (prefix[0]?.type === IMAGE_WORKER_FRAME_TYPES.FACTS) {
      parseImageWorkerFacts(prefix[0].payload)
    }
    return Object.freeze({
      ok: false,
      failureCode: result.failureCode,
    })
  }
  if (
    exitCode !== 0 ||
    !frameSequenceMatches(prefix, successPrefix)
  ) {
    throw new TypeError("Invalid image worker success grammar")
  }
  const facts = parseImageWorkerFacts(prefix[0]!.payload)
  if (jobKind === "INSPECTION_ONLY") {
    return Object.freeze({ ok: true, jobKind, facts })
  }
  return Object.freeze({
    ok: true,
    jobKind,
    facts,
    webpOutputs: Object.freeze([
      Buffer.from(prefix[1]!.payload),
      Buffer.from(prefix[2]!.payload),
      Buffer.from(prefix[3]!.payload),
    ]) as readonly [Buffer, Buffer, Buffer],
  })
}
