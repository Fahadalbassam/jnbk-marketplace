import { createHash } from "node:crypto"

import sharp from "sharp"

import { SERVICE_MEDIA_MAX_SOURCE_BYTES } from "@/lib/uploads/policy"

const MINIMAL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
)

async function buildJpeg(width: number, height: number, alpha = false): Promise<Buffer> {
  return await sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: alpha
        ? { r: 10, g: 20, b: 30, alpha: 0.5 }
        : { r: 200, g: 100, b: 50 },
    },
  })
    .jpeg()
    .toBuffer()
}

async function buildPng(width: number, height: number, alpha = false): Promise<Buffer> {
  return await sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: alpha
        ? { r: 15, g: 25, b: 35, alpha: 0.75 }
        : { r: 80, g: 120, b: 160 },
    },
  })
    .png()
    .toBuffer()
}

async function buildWebp(width: number, height: number, alpha = false): Promise<Buffer> {
  return await sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: alpha
        ? { r: 5, g: 10, b: 15, alpha: 0.25 }
        : { r: 40, g: 60, b: 80 },
    },
  })
    .webp({ quality: 82, alphaQuality: 100, force: true })
    .toBuffer()
}

async function buildOrientedJpeg(orientation: number): Promise<Buffer> {
  return await sharp({
    create: { width: 120, height: 80, channels: 3, background: "#336699" },
  })
    .withMetadata({ orientation })
    .jpeg()
    .toBuffer()
}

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

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function buildPngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, "ascii")
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length, 0)
  typeBytes.copy(chunk, 4)
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 8 + data.length)
  return chunk
}

function buildRiffWebp(chunks: readonly Buffer[]): Buffer {
  const payload = Buffer.concat([Buffer.from("WEBP", "ascii"), ...chunks])
  const header = Buffer.alloc(8)
  header.write("RIFF", 0, "ascii")
  header.writeUInt32LE(payload.length, 4)
  return Buffer.concat([header, payload])
}

function buildWebpChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.write(type, 0, "ascii")
  header.writeUInt32LE(data.length, 4)
  return Buffer.concat([
    header,
    data,
    data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0),
  ])
}

function insertBeforePngIend(png: Buffer, chunk: Buffer): Buffer {
  return Buffer.concat([png.subarray(0, png.length - 12), chunk, png.subarray(png.length - 12)])
}

function insertJpegApp(jpeg: Buffer, marker: number, payload: Buffer): Buffer {
  const segment = Buffer.alloc(4 + payload.length)
  segment[0] = 0xff
  segment[1] = marker
  segment.writeUInt16BE(payload.length + 2, 2)
  payload.copy(segment, 4)
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)])
}

export type ServiceMediaImageFixtures = Readonly<{
  jpeg: Buffer
  png: Buffer
  webpOpaque: Buffer
  webpAlpha: Buffer
  alphaPng: Buffer
  iccPng: Buffer
  malformedIccPng: Buffer
  transparentRgbA: Buffer
  transparentRgbB: Buffer
  smallPng: Buffer
  largePng: Buffer
  orientedJpegs: Readonly<Record<number, Buffer>>
  wrongMimeJpegAsPngDeclared: Buffer
  gifSignature: Buffer
  truncatedPng: Buffer
  polyglotPng: Buffer
  pngBadCrc: Buffer
  pngHugeDeclaredChunk: Buffer
  pngIhdrNotFirst: Buffer
  apng: Buffer
  animatedWebp: Buffer
  vp8xOnlyWebp: Buffer
  webpTrailing: Buffer
  webpHugeDeclaredChunk: Buffer
  webpDuplicatePrimary: Buffer
  jpegMpf: Buffer
  concatenatedJpeg: Buffer
  jpegTrailingZero: Buffer
  jpegOversizedMetadata: Buffer
  jpegFullDecodeFailure: Buffer
  exactMaxSource: Buffer
  overMaxSource: Buffer
  edge4096: Buffer
  edge4097: Buffer
}>

let cachedFixtures: ServiceMediaImageFixtures | null = null

export async function getServiceMediaImageFixtures(): Promise<ServiceMediaImageFixtures> {
  if (cachedFixtures) return cachedFixtures
  const orientedJpegs: Record<number, Buffer> = {}
  for (let orientation = 1; orientation <= 8; orientation += 1) {
    orientedJpegs[orientation] = await buildOrientedJpeg(orientation)
  }
  const exactMaxSource = Buffer.alloc(SERVICE_MEDIA_MAX_SOURCE_BYTES, 0xff)
  exactMaxSource[0] = 0xff
  exactMaxSource[1] = 0xd8
  exactMaxSource[2] = 0xff
  exactMaxSource[SERVICE_MEDIA_MAX_SOURCE_BYTES - 2] = 0xff
  exactMaxSource[SERVICE_MEDIA_MAX_SOURCE_BYTES - 1] = 0xd9
  const overMaxSource = Buffer.alloc(SERVICE_MEDIA_MAX_SOURCE_BYTES + 1, 0xff)
  overMaxSource[0] = 0xff
  overMaxSource[1] = 0xd8
  overMaxSource[2] = 0xff
  const jpeg = await buildJpeg(64, 48)
  const png = await buildPng(64, 48)
  const webpOpaque = await buildWebp(64, 48, false)
  const webpAlpha = await buildWebp(64, 48, true)
  const vp8x = buildWebpChunk(
    "VP8X",
    Buffer.from([0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  )
  const firstWebpChunkSize = webpOpaque.readUInt32LE(16)
  const firstWebpChunkEnd = 20 + firstWebpChunkSize + (firstWebpChunkSize % 2)
  const firstWebpChunk = webpOpaque.subarray(12, firstWebpChunkEnd)
  const duplicateWebp = Buffer.concat([webpOpaque, firstWebpChunk])
  duplicateWebp.writeUInt32LE(duplicateWebp.length - 8, 4)
  const oversizedAppPayload = Buffer.alloc(65_533, 0x41)
  let jpegOversizedMetadata = jpeg
  for (let index = 0; index < 17; index += 1) {
    jpegOversizedMetadata = insertJpegApp(
      jpegOversizedMetadata,
      0xe1,
      oversizedAppPayload
    )
  }
  const sosOffset = jpeg.indexOf(Buffer.from([0xff, 0xda]))
  const sosLength = jpeg.readUInt16BE(sosOffset + 2)
  const entropyStart = sosOffset + 2 + sosLength
  const corruptedJpeg = Buffer.concat([
    jpeg.subarray(
      0,
      entropyStart + Math.max(1, Math.floor((jpeg.length - entropyStart) / 4))
    ),
    Buffer.from([0xff, 0xd9]),
  ])
  cachedFixtures = Object.freeze({
    jpeg,
    png,
    webpOpaque,
    webpAlpha,
    alphaPng: await buildPng(64, 48, true),
    iccPng: await sharp(png).withIccProfile("srgb").png().toBuffer(),
    malformedIccPng: Buffer.concat([
      png.subarray(0, 33),
      buildPngChunk("iCCP", Buffer.from([0x70, 0, 0, 1, 2, 3])),
      png.subarray(33),
    ]),
    transparentRgbA: await sharp(
      Buffer.from([255, 0, 0, 0, 10, 20, 30, 255]),
      { raw: { width: 2, height: 1, channels: 4 } }
    )
      .png()
      .toBuffer(),
    transparentRgbB: await sharp(
      Buffer.from([0, 255, 0, 0, 10, 20, 30, 255]),
      { raw: { width: 2, height: 1, channels: 4 } }
    )
      .png()
      .toBuffer(),
    smallPng: MINIMAL_PNG,
    largePng: await buildPng(800, 600),
    orientedJpegs: Object.freeze(orientedJpegs),
    wrongMimeJpegAsPngDeclared: await buildJpeg(32, 32),
    gifSignature: Buffer.from("GIF89a", "ascii"),
    truncatedPng: MINIMAL_PNG.subarray(0, MINIMAL_PNG.length - 4),
    polyglotPng: Buffer.concat([MINIMAL_PNG, Buffer.from("TRAIL", "ascii")]),
    pngBadCrc: Buffer.from(png).fill(0, png.length - 4, png.length),
    pngHugeDeclaredChunk: (() => {
      const value = Buffer.from(png)
      value.writeUInt32BE(0xffff_ffff, 8)
      return value
    })(),
    pngIhdrNotFirst: Buffer.concat([
      png.subarray(0, 8),
      buildPngChunk("tEXt", Buffer.from("x", "ascii")),
      png.subarray(8),
    ]),
    apng: insertBeforePngIend(
      png,
      buildPngChunk("acTL", Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]))
    ),
    animatedWebp: buildRiffWebp([
      vp8x,
      buildWebpChunk("ANIM", Buffer.alloc(6)),
    ]),
    vp8xOnlyWebp: buildRiffWebp([
      buildWebpChunk(
        "VP8X",
        Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
      ),
    ]),
    webpTrailing: Buffer.concat([webpOpaque, Buffer.from([0])]),
    webpHugeDeclaredChunk: (() => {
      const value = Buffer.from(webpOpaque)
      value.writeUInt32LE(0xffff_ffff, 16)
      return value
    })(),
    webpDuplicatePrimary: duplicateWebp,
    jpegMpf: insertJpegApp(jpeg, 0xe2, Buffer.from("MPF\0", "ascii")),
    concatenatedJpeg: Buffer.concat([jpeg, jpeg]),
    jpegTrailingZero: Buffer.concat([jpeg, Buffer.from([0])]),
    jpegOversizedMetadata,
    jpegFullDecodeFailure: corruptedJpeg,
    exactMaxSource,
    overMaxSource,
    edge4096: await buildPng(4096, 1),
    edge4097: await buildPng(4097, 1),
  })
  return cachedFixtures
}

export function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}
