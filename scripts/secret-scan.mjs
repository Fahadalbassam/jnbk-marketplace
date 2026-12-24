import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = process.cwd()

/**
 * This scanner intentionally reads the Git index. A clean worktree is not
 * evidence that the staged snapshot is clean, and reading through the index
 * also prevents following arbitrary worktree symlinks or nested repositories.
 */
export const INDEX_MODE_POLICY = Object.freeze({
  regular: "scan-index-blob",
  executable: "scan-index-blob",
  symlink: "scan-indexed-target-as-text-without-following",
  gitlink: "fail-closed-without-descending",
  other: "fail-closed",
})

export const BINARY_CONTENT_POLICY = Object.freeze({
  reviewedExtensions: "skip-reviewed-binary-extensions",
  unknownExtensions: "fail-closed",
})

const TRACKED_ARCHIVE_EXTENSIONS = new Set([
  ".7z",
  ".aab",
  ".apk",
  ".bz2",
  ".ear",
  ".gz",
  ".jar",
  ".rar",
  ".tar",
  ".tgz",
  ".war",
  ".whl",
  ".xz",
  ".zip",
])

const REVIEWED_BINARY_EXTENSIONS = new Set([".gif", ".ico", ".png"])
const CREDENTIAL_QUERY_FINDING = "credential-like query parameter"
const ARCHIVE_SIGNATURE_FINDING = "recognized archive signature"
const URI_USERINFO_FINDING = "URI userinfo credential"
const AUTH0_SECRET_FINDING = "AUTH0_SECRET assignment"
const VERCEL_BYPASS_FINDING = "Vercel protection bypass value"
const SERVICE_MEDIA_CREDENTIAL_FINDING = "service media credential assignment"

const SERVICE_MEDIA_CREDENTIAL_ASSIGNMENT_NAMES = new Set([
  "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY",
  "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID",
  "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY",
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID",
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY",
  "SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET",
])

/**
 * Resend-style keys use `re_` + alphanumeric. The boundary avoids false
 * positives on identifiers that embed the token marker after a word/underscore.
 */
export const RESEND_KEY_PATTERN =
  /(?<![A-Za-z0-9_])re_[A-Za-z0-9]{10,}(?![A-Za-z0-9_])/

/**
 * Stripe-style secret markers must begin at an identifier boundary. The
 * optional named segment covers reviewed `sk_live_...`/`sk_test_...` forms.
 */
export const SECRET_KEY_PATTERN =
  /(?<![A-Za-z0-9_])sk_(?:[A-Za-z0-9]+_)?[A-Za-z0-9]{10,}(?![A-Za-z0-9_])/i

export const SECRET_PATTERNS = [
  SECRET_KEY_PATTERN,
  RESEND_KEY_PATTERN,
  /-----BEGIN [A-Z ]+ PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
]

const CREDENTIAL_QUERY_PATTERN =
  /[?&](?:secret|token|access[_-]?token|refresh[_-]?token|auth[_-]?token|api[_-]?key|access[_-]?key|password|passcode|client[_-]?secret|signature|sig|code|authorization[_-]?code|oauth[_-]?code|auth[_-]?code|bypass|vercel[_-]?(?:protection[_-]?)?bypass|x[_-]vercel[_-]protection[_-]bypass)=([^&#\s"'<>]+)/gi

const ASSIGNMENT_VALUE_PATTERN =
  /\b([A-Z][A-Z0-9_]*)[ \t]*[:=][ \t]*([^\s,;"'<>]+)/g

const URI_USERINFO_PATTERN =
  /\b[a-z][a-z0-9+.-]{1,31}:\/\/([^\s/@:"'<>]+(?::[^\s/@"'<>]*)?)@/gi

const MONGODB_USERINFO_PATTERN =
  /\bmongodb(?:\+srv)?:\/\/([^\s/@:"'<>]+(?::[^\s/@"'<>]*)?)@/gi

function isReviewedPlaceholder(value) {
  let decoded = value
  try {
    decoded = decodeURIComponent(value)
  } catch {
    // An invalid encoded value is not a reviewed placeholder.
  }

  if (decoded === "..." || decoded === "…") {
    return true
  }

  if (
    (decoded.startsWith("<") && decoded.endsWith(">")) ||
    (decoded.startsWith("[") && decoded.endsWith("]"))
  ) {
    return true
  }

  if (
    /^\$\{[A-Z0-9_]+\}$/i.test(decoded) ||
    /^\{\{[A-Z0-9_.-]+\}\}$/i.test(decoded)
  ) {
    return true
  }

  const normalized = decoded
    .trim()
    .replace(/^[([{_\s-]+/, "")
    .replace(/[)\]}_\s-]+$/, "")
    .replace(/[-\s]+/g, "_")
    .toLowerCase()

  return /^(?:redacted|removed|placeholder|reviewed_placeholder|example(?:_value)?|your_[a-z0-9_]+|replace_me|not_a_real_[a-z0-9_]+)$/.test(
    normalized
  )
}

function isReviewedUserinfo(value) {
  return value.split(":").every((part) => isReviewedPlaceholder(part))
}

function containsCredentialQueryValue(content) {
  for (const match of content.matchAll(CREDENTIAL_QUERY_PATTERN)) {
    if (!isReviewedPlaceholder(match[1])) {
      return true
    }
  }

  return false
}

function containsSensitiveAssignment(content, predicate) {
  for (const match of content.matchAll(ASSIGNMENT_VALUE_PATTERN)) {
    const value = match[2]
    const isReference =
      value.startsWith("env.") ||
      value.startsWith("z.") ||
      value === "undefined" ||
      value === "null"
    if (predicate(match[1]) && !isReviewedPlaceholder(value) && !isReference) {
      return true
    }
  }

  return false
}

function containsUriUserinfo(content) {
  for (const match of content.matchAll(URI_USERINFO_PATTERN)) {
    if (!isReviewedUserinfo(match[1])) {
      return true
    }
  }

  return false
}

function isTrackedArchive(relativePath) {
  return TRACKED_ARCHIVE_EXTENSIONS.has(
    path.extname(relativePath).toLowerCase()
  )
}

function hasMagic(buffer, bytes, offset = 0) {
  if (buffer.length < offset + bytes.length) {
    return false
  }

  return bytes.every((byte, index) => buffer[offset + index] === byte)
}

function hasRecognizedArchiveSignature(buffer) {
  // ZIP/JAR/PK-family local, empty, spanned, and central-directory records.
  if (
    hasMagic(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
    hasMagic(buffer, [0x50, 0x4b, 0x05, 0x06]) ||
    hasMagic(buffer, [0x50, 0x4b, 0x07, 0x08]) ||
    hasMagic(buffer, [0x50, 0x4b, 0x01, 0x02])
  ) {
    return true
  }

  return (
    hasMagic(buffer, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) ||
    hasMagic(buffer, [0x1f, 0x8b]) ||
    hasMagic(buffer, [0x42, 0x5a, 0x68]) ||
    hasMagic(buffer, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]) ||
    hasMagic(buffer, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]) ||
    hasMagic(buffer, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]) ||
    (buffer.length >= 265 && buffer.subarray(257, 262).toString() === "ustar")
  )
}

function hasExcessiveControls(content) {
  if (content.length === 0) {
    return false
  }

  let controlCharacters = 0
  for (const character of content) {
    const codePoint = character.codePointAt(0) ?? 0
    if (
      codePoint < 9 ||
      (codePoint > 13 && codePoint < 32) ||
      codePoint === 0x7f
    ) {
      controlCharacters += 1
    }
  }

  return controlCharacters / content.length > 0.01
}

function decodeIndexedText(buffer) {
  let content
  try {
    if (hasMagic(buffer, [0xff, 0xfe])) {
      content = new TextDecoder("utf-16le", { fatal: true }).decode(
        buffer.subarray(2)
      )
    } else if (hasMagic(buffer, [0xfe, 0xff])) {
      content = new TextDecoder("utf-16be", { fatal: true }).decode(
        buffer.subarray(2)
      )
    } else {
      content = new TextDecoder("utf-8", { fatal: true }).decode(buffer)
    }
  } catch {
    return null
  }

  if (hasExcessiveControls(content)) {
    return null
  }

  return content
}

function parseIndexEntries(output) {
  return output
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf("\t")
      if (tab < 0) {
        throw new Error("Git index entry was malformed")
      }

      const [mode, object, stage] = record.slice(0, tab).split(" ")
      return { mode, object, path: record.slice(tab + 1), stage }
    })
}

export function listIndexEntries(root = ROOT) {
  const output = execFileSync("git", ["-C", root, "ls-files", "-s", "-z"], {
    encoding: "utf8",
    windowsHide: true,
  })

  return parseIndexEntries(output)
}

export function listTrackedFiles(root = ROOT) {
  return listIndexEntries(root).map((entry) => entry.path)
}

function readIndexedBlobs(root, entries) {
  const objects = [
    ...new Set(
      entries
        .filter(
          (entry) =>
            !isTrackedArchive(entry.path) &&
            (entry.mode === "100644" ||
              entry.mode === "100755" ||
              entry.mode === "120000")
        )
        .map((entry) => entry.object)
    ),
  ]
  if (objects.length === 0) {
    return new Map()
  }

  let output
  try {
    output = execFileSync("git", ["-C", root, "cat-file", "--batch"], {
      input: `${objects.join("\n")}\n`,
      encoding: null,
      maxBuffer: 128 * 1024 * 1024,
      windowsHide: true,
    })
  } catch {
    return new Map(objects.map((object) => [object, null]))
  }

  const blobs = new Map()
  let offset = 0
  for (const object of objects) {
    const headerEnd = output.indexOf(0x0a, offset)
    if (headerEnd < 0) {
      blobs.set(object, null)
      break
    }

    const header = output.subarray(offset, headerEnd).toString("utf8")
    const [, type, sizeText] = header.split(" ")
    const size = Number(sizeText)
    const dataStart = headerEnd + 1
    const dataEnd = dataStart + size
    if (
      type !== "blob" ||
      !Number.isSafeInteger(size) ||
      dataEnd > output.length
    ) {
      blobs.set(object, null)
      offset = dataEnd + 1
      continue
    }

    blobs.set(object, output.subarray(dataStart, dataEnd))
    offset = dataEnd + 1
  }

  return blobs
}

function scanIndexedEntry(entry, blobs) {
  const relativePath = entry.path
  if (isTrackedArchive(relativePath)) {
    return [`${relativePath} is a tracked archive`]
  }

  if (entry.mode === "160000") {
    return [`${relativePath} is a gitlink and was not scanned`]
  }

  if (
    entry.mode !== "100644" &&
    entry.mode !== "100755" &&
    entry.mode !== "120000"
  ) {
    return [`${relativePath} has unsupported Git index mode ${entry.mode}`]
  }

  const buffer = blobs.get(entry.object)
  if (!buffer) {
    return [`${relativePath} could not be read from the Git index`]
  }

  if (hasRecognizedArchiveSignature(buffer)) {
    return [`${relativePath} matched ${ARCHIVE_SIGNATURE_FINDING}`]
  }

  const content = decodeIndexedText(buffer)
  if (content === null) {
    const extension = path.extname(relativePath).toLowerCase()
    if (REVIEWED_BINARY_EXTENSIONS.has(extension)) {
      return []
    }

    return [`${relativePath} has unrecognized binary content`]
  }

  const findings = scanContent(content)
  return findings.map((finding) => `${relativePath} matched ${finding}`)
}

export function scanContent(content) {
  const matched = []
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(content)) {
      matched.push(String(pattern))
    }
  }

  if (containsCredentialQueryValue(content)) {
    matched.push(CREDENTIAL_QUERY_FINDING)
  }

  if (containsSensitiveAssignment(content, (name) => name === "AUTH0_SECRET")) {
    matched.push(AUTH0_SECRET_FINDING)
  }

  if (
    containsSensitiveAssignment(content, (name) =>
      SERVICE_MEDIA_CREDENTIAL_ASSIGNMENT_NAMES.has(name)
    )
  ) {
    matched.push(SERVICE_MEDIA_CREDENTIAL_FINDING)
  }

  if (
    containsSensitiveAssignment(
      content,
      (name) =>
        name === "VERCEL_AUTOMATION_BYPASS_SECRET" ||
        name === "VERCEL_PROTECTION_BYPASS" ||
        name === "VERCEL_PROTECTION_BYPASS_SECRET" ||
        name === "X_VERCEL_PROTECTION_BYPASS"
    )
  ) {
    matched.push(VERCEL_BYPASS_FINDING)
  }

  if (containsUriUserinfo(content)) {
    matched.push(URI_USERINFO_FINDING)
  }

  // Keep a specific MongoDB pass separate in the reviewed policy even though
  // it is also covered by the generic URI userinfo rule.
  if (
    [...content.matchAll(MONGODB_USERINFO_PATTERN)].some(
      (match) => !isReviewedUserinfo(match[1])
    )
  ) {
    matched.push("MongoDB URI userinfo credential")
  }

  return [...new Set(matched)]
}

export function runSecretScan(root = ROOT) {
  const findings = []
  const entries = listIndexEntries(root)
  const blobs = readIndexedBlobs(root, entries)

  for (const entry of entries) {
    findings.push(...scanIndexedEntry(entry, blobs))
  }

  return findings
}

const isMain =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])

if (isMain) {
  const findings = runSecretScan()

  if (findings.length > 0) {
    console.error("Secret scan failed:")
    for (const finding of findings) {
      console.error(`- ${finding}`)
    }
    process.exit(1)
  }

  console.log("Secret scan passed.")
}
