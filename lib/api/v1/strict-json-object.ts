import "server-only"

export type StrictJsonLimits = Readonly<{
  maxBytes: number
  maxDepth: number
  maxNodes: number
  maxKeysPerObject: number
  maxArrayLength: number
  maxStringLength: number
  maxNumericTokenLength: number
}>

export const DEFAULT_STRICT_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: 64 * 1024,
  maxDepth: 16,
  maxNodes: 2048,
  maxKeysPerObject: 256,
  maxArrayLength: 256,
  maxStringLength: 16 * 1024,
  maxNumericTokenLength: 64,
})

export type StrictJsonFailureReason =
  | "unsupported_media_type"
  | "payload_too_large"
  | "invalid_json"
  | "duplicate_key"
  | "forbidden_key"
  | "structure_limit"
  | "trailing_data"
  | "invalid_utf8"
  | "unsupported_encoding"

export type StrictJsonParseResult =
  | Readonly<{ ok: true; value: Record<string, unknown> }>
  | Readonly<{ ok: false; reason: StrictJsonFailureReason }>

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"])

/** RFC 8259 number grammar (token form, before numeric evaluation). */
export const JSON_NUMBER_TOKEN_PATTERN =
  /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/

function isForbiddenKey(key: string): boolean {
  if (FORBIDDEN_KEYS.has(key)) {
    return true
  }
  if (key.startsWith("$")) {
    return true
  }
  if (key.includes(".")) {
    return true
  }
  return false
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

function decodeJsonString(source: string, start: number): {
  value: string
  end: number
} | null {
  let i = start + 1
  let result = ""
  while (i < source.length) {
    const ch = source[i]
    if (ch === undefined) {
      return null
    }
    if (ch === '"') {
      return { value: result, end: i + 1 }
    }
    if (ch === "\\") {
      i += 1
      const esc = source[i]
      if (esc === undefined) {
        return null
      }
      switch (esc) {
        case '"':
        case "\\":
        case "/":
          result += esc
          break
        case "b":
          result += "\b"
          break
        case "f":
          result += "\f"
          break
        case "n":
          result += "\n"
          break
        case "r":
          result += "\r"
          break
        case "t":
          result += "\t"
          break
        case "u": {
          const hex = source.slice(i + 1, i + 5)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            return null
          }
          const code = Number.parseInt(hex, 16)
          if (isLowSurrogate(code)) {
            return null
          }
          if (isHighSurrogate(code)) {
            if (source[i + 5] !== "\\" || source[i + 6] !== "u") {
              return null
            }
            const lowHex = source.slice(i + 7, i + 11)
            if (!/^[0-9a-fA-F]{4}$/.test(lowHex)) {
              return null
            }
            const lowCode = Number.parseInt(lowHex, 16)
            if (!isLowSurrogate(lowCode)) {
              return null
            }
            result += String.fromCharCode(code, lowCode)
            i += 10
            break
          }
          result += String.fromCharCode(code)
          i += 4
          break
        }
        default:
          return null
      }
      i += 1
      continue
    }
    if (ch.charCodeAt(0) < 0x20) {
      return null
    }
    result += ch
    i += 1
  }
  return null
}

type JsonPrimitive = null | boolean | number | string
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }

class StrictJsonParser {
  private index = 0
  private nodeCount = 0

  constructor(
    private readonly source: string,
    private readonly limits: StrictJsonLimits
  ) {}

  parseTopLevelObject(): StrictJsonParseResult {
    this.skipWhitespace()
    const valueResult = this.parseValue(0, true)
    if (!valueResult.ok) {
      return valueResult
    }
    if (!valueResult.isObject) {
      return { ok: false, reason: "structure_limit" }
    }
    this.skipWhitespace()
    if (this.index < this.source.length) {
      return { ok: false, reason: "trailing_data" }
    }
    return { ok: true, value: valueResult.value as Record<string, unknown> }
  }

  private skipWhitespace(): void {
    while (this.index < this.source.length) {
      const ch = this.source[this.index]
      if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") {
        this.index += 1
        continue
      }
      break
    }
  }

  private parseValue(
    depth: number,
    requireObjectTop: boolean
  ):
    | { ok: true; value: JsonValue; isObject: boolean }
    | { ok: false; reason: StrictJsonFailureReason } {
    this.skipWhitespace()
    if (this.index >= this.source.length) {
      return { ok: false, reason: "invalid_json" }
    }

    this.nodeCount += 1
    if (this.nodeCount > this.limits.maxNodes) {
      return { ok: false, reason: "structure_limit" }
    }

    const ch = this.source[this.index]
    if (ch === "{") {
      return this.parseObject(depth)
    }
    if (ch === "[") {
      if (requireObjectTop) {
        return { ok: false, reason: "structure_limit" }
      }
      return this.parseArray(depth)
    }
    if (ch === '"') {
      const decoded = decodeJsonString(this.source, this.index)
      if (!decoded) {
        return { ok: false, reason: "invalid_json" }
      }
      if (decoded.value.length > this.limits.maxStringLength) {
        return { ok: false, reason: "structure_limit" }
      }
      this.index = decoded.end
      return { ok: true, value: decoded.value, isObject: false }
    }
    if (ch === "t" && this.source.startsWith("true", this.index)) {
      this.index += 4
      return { ok: true, value: true, isObject: false }
    }
    if (ch === "f" && this.source.startsWith("false", this.index)) {
      this.index += 5
      return { ok: true, value: false, isObject: false }
    }
    if (ch === "n" && this.source.startsWith("null", this.index)) {
      this.index += 4
      return { ok: true, value: null, isObject: false }
    }

    const numberResult = this.parseNumber()
    if (numberResult.ok) {
      return { ok: true, value: numberResult.value, isObject: false }
    }
    return { ok: false, reason: "invalid_json" }
  }

  private parseNumber():
    | { ok: true; value: number }
    | { ok: false } {
    const start = this.index
    const ch = this.source[this.index]
    if (ch === "-") {
      this.index += 1
    } else if (ch === "+") {
      return { ok: false }
    }

    while (this.index < this.source.length) {
      const digit = this.source[this.index]
      if (!digit || !/[0-9.eE+-]/.test(digit)) {
        break
      }
      this.index += 1
    }

    const token = this.source.slice(start, this.index)
    if (token.length > this.limits.maxNumericTokenLength) {
      return { ok: false }
    }
    if (!JSON_NUMBER_TOKEN_PATTERN.test(token)) {
      return { ok: false }
    }

    const value = Number(token)
    if (!Number.isFinite(value)) {
      return { ok: false }
    }
    return { ok: true, value }
  }

  private parseObject(
    depth: number
  ):
    | { ok: true; value: Record<string, JsonValue>; isObject: true }
    | { ok: false; reason: StrictJsonFailureReason } {
    if (depth >= this.limits.maxDepth) {
      return { ok: false, reason: "structure_limit" }
    }
    this.index += 1
    const obj: Record<string, JsonValue> = {}
    const keys = new Set<string>()
    this.skipWhitespace()
    if (this.source[this.index] === "}") {
      this.index += 1
      return { ok: true, value: obj, isObject: true }
    }

    while (true) {
      this.skipWhitespace()
      if (this.source[this.index] !== '"') {
        return { ok: false, reason: "invalid_json" }
      }
      const keyDecoded = decodeJsonString(this.source, this.index)
      if (!keyDecoded) {
        return { ok: false, reason: "invalid_json" }
      }
      const key = keyDecoded.value
      if (isForbiddenKey(key)) {
        return { ok: false, reason: "forbidden_key" }
      }
      if (keys.has(key)) {
        return { ok: false, reason: "duplicate_key" }
      }
      keys.add(key)
      if (keys.size > this.limits.maxKeysPerObject) {
        return { ok: false, reason: "structure_limit" }
      }
      this.index = keyDecoded.end
      this.skipWhitespace()
      if (this.source[this.index] !== ":") {
        return { ok: false, reason: "invalid_json" }
      }
      this.index += 1
      const valueResult = this.parseValue(depth + 1, false)
      if (!valueResult.ok) {
        return valueResult
      }
      obj[key] = valueResult.value
      this.skipWhitespace()
      const sep = this.source[this.index]
      if (sep === ",") {
        this.index += 1
        continue
      }
      if (sep === "}") {
        this.index += 1
        break
      }
      return { ok: false, reason: "invalid_json" }
    }

    return { ok: true, value: obj, isObject: true }
  }

  private parseArray(
    depth: number
  ):
    | { ok: true; value: JsonValue[]; isObject: false }
    | { ok: false; reason: StrictJsonFailureReason } {
    if (depth >= this.limits.maxDepth) {
      return { ok: false, reason: "structure_limit" }
    }
    this.index += 1
    const arr: JsonValue[] = []
    this.skipWhitespace()
    if (this.source[this.index] === "]") {
      this.index += 1
      return { ok: true, value: arr, isObject: false }
    }
    while (true) {
      const valueResult = this.parseValue(depth + 1, false)
      if (!valueResult.ok) {
        return valueResult
      }
      arr.push(valueResult.value)
      if (arr.length > this.limits.maxArrayLength) {
        return { ok: false, reason: "structure_limit" }
      }
      this.skipWhitespace()
      const sep = this.source[this.index]
      if (sep === ",") {
        this.index += 1
        continue
      }
      if (sep === "]") {
        this.index += 1
        break
      }
      return { ok: false, reason: "invalid_json" }
    }
    return { ok: true, value: arr, isObject: false }
  }
}

export function validateJsonContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false
  }
  const primary = contentType.split(";")[0]?.trim().toLowerCase()
  if (primary !== "application/json") {
    return false
  }
  const params = contentType
    .split(";")
    .slice(1)
    .map((part) => part.trim().toLowerCase())
  for (const param of params) {
    if (param.length === 0) {
      continue
    }
    if (param === "charset=utf-8") {
      continue
    }
    return false
  }
  return true
}

export function parseStrictJsonObjectFromText(
  text: string,
  limits: StrictJsonLimits = DEFAULT_STRICT_JSON_LIMITS
): StrictJsonParseResult {
  if (Buffer.byteLength(text, "utf8") > limits.maxBytes) {
    return { ok: false, reason: "payload_too_large" }
  }
  const parser = new StrictJsonParser(text, limits)
  return parser.parseTopLevelObject()
}

export async function readAndParseStrictJsonObject(
  request: Request,
  limits: StrictJsonLimits = DEFAULT_STRICT_JSON_LIMITS
): Promise<StrictJsonParseResult> {
  const contentType = request.headers.get("content-type")
  if (!validateJsonContentType(contentType)) {
    return { ok: false, reason: "unsupported_media_type" }
  }

  const contentLengthHeader = request.headers.get("content-length")
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10)
    if (Number.isFinite(declared) && declared > limits.maxBytes) {
      return { ok: false, reason: "payload_too_large" }
    }
  }

  const encoding = request.headers.get("content-encoding")?.trim().toLowerCase()
  if (encoding && encoding.length > 0) {
    return { ok: false, reason: "unsupported_encoding" }
  }

  let bytes: ArrayBuffer
  try {
    bytes = await request.arrayBuffer()
  } catch {
    return { ok: false, reason: "invalid_json" }
  }

  if (bytes.byteLength > limits.maxBytes) {
    return { ok: false, reason: "payload_too_large" }
  }

  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, reason: "invalid_utf8" }
  }

  return parseStrictJsonObjectFromText(text, limits)
}
