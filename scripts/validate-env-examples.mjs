import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const examples = [
  ".env.example",
  ".env.test.example",
  ".env.production.example",
]

const requiredKeys = [
  "APP_ENV",
  "APP_BASE_URL",
  "APP_ORIGIN",
  "NEXT_PUBLIC_APP_URL",
  "MONGODB_URI",
  "MONGODB_DB_NAME",
  "JNBK_IDEMPOTENCY_HMAC_KEY_V1",
  "JNBK_STEP_UP_HMAC_KEY_V1",
  "AUTH0_ENABLED",
  "AUTH0_DOMAIN",
  "AUTH0_ISSUER_BASE_URL",
  "AUTH0_CLIENT_ID",
  "AUTH0_CLIENT_SECRET",
  "AUTH0_AUDIENCE",
  "AUTH0_WEB_CLIENT_ID",
  "AUTH0_WEB_CLIENT_SECRET",
  "AUTH0_API_AUDIENCE",
  "TURNSTILE_MODE",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET_KEY",
  "RESEND_API_KEY",
  "RESEND_SENDING_DOMAIN",
  "RESEND_REPLY_TO",
  "AUTHENTICA_API_KEY",
  "SOCKET_PATH",
  "JNBK_SERVICE_PRICING_POLICY_VERSION",
  "JNBK_SERVICE_RETENTION_POLICY_VERSION",
  "ZOOM_ENABLED",
  "NEOLEAP_ENABLED",
  "JNBK_DEV_AUTH_PROOF_ENABLED",
  "JNBK_DEV_AUTH0_PROFILE_ENABLED",
  "OTO_ENABLED",
  "OTO_MODE",
  "OTO_BASE_URL",
  "OTO_ALLOW_BASE_URL_OVERRIDE",
  "OTO_PROD_OVERRIDE",
  "OTO_REFRESH_TOKEN",
  "OTO_REQUEST_TIMEOUT_MS",
  "OTO_DYNAMIC_SENDER_ONLY",
  "OTO_DOOR_TO_DOOR_ONLY",
  "OTO_ALLOWED_DELIVERY_TYPES",
]

export const SERVICE_MEDIA_EXAMPLE_KEYS = Object.freeze([
  "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
  "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
  "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
  "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_KEY",
  "SERVICE_MEDIA_R2_ACCOUNT_ID",
  "SERVICE_MEDIA_R2_JURISDICTION",
  "SERVICE_MEDIA_R2_SOURCE_BUCKET",
  "SERVICE_MEDIA_R2_DERIVATIVE_BUCKET",
  "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_ID",
  "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_KEY",
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_ID",
  "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_KEY",
  "SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_SECRET",
  "SERVICE_MEDIA_MALWARE_CONTRACT_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_MALWARE_ACCOUNT_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_CLOUDMERSIVE_PRIVACY_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_IMAGE_SAFETY_CONTRACT_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_CONTENT_MODERATION_CONTRACT_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_STORAGE_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_IMAGE_ENGINE_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_DERIVATIVE_POLICY_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_INDEX_PROOF_RECEIPT_DIGEST",
  "SERVICE_MEDIA_WORKER_PRINCIPAL_PROOF_RECEIPT_DIGEST",
])

const SERVICE_MEDIA_RUNTIME_FLAG_KEYS = Object.freeze([
  "SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_R2_RUNTIME_ENABLED",
  "SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED",
  "SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED",
  "SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED",
])

const SERVICE_MEDIA_BLANK_VALUE_KEYS = Object.freeze(
  SERVICE_MEDIA_EXAMPLE_KEYS.filter(
    (key) =>
      !SERVICE_MEDIA_RUNTIME_FLAG_KEYS.includes(key) &&
      key !== "SERVICE_MEDIA_R2_JURISDICTION"
  )
)

const LEGACY_P3_2_ENV_KEYS = Object.freeze([
  "R2_ENABLED",
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_PRIVATE",
  "R2_BUCKET_PUBLIC",
  "R2_ENDPOINT",
  "R2_PUBLIC_BASE_URL",
  "CLOUDMERSIVE_ENABLED",
  "CLOUDMERSIVE_VIRUS_API_KEY",
  "CLOUDMERSIVE_IMAGE_API_KEY",
])

const SERVICE_MEDIA_KEY_SET = new Set(SERVICE_MEDIA_EXAMPLE_KEYS)
const LEGACY_P3_2_KEY_SET = new Set(LEGACY_P3_2_ENV_KEYS)
const PUBLIC_PROVIDER_PREFIXES = Object.freeze([
  "NEXT_PUBLIC_SERVICE_MEDIA_",
  "NEXT_PUBLIC_R2_",
  "NEXT_PUBLIC_CLOUDMERSIVE_",
])

function parseAssignments(file, content) {
  const assignments = new Map()
  const failures = []

  for (const rawLine of content.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith("#")) {
      continue
    }
    const separator = line.indexOf("=")
    if (separator <= 0) {
      continue
    }
    const key = line.slice(0, separator).trim()
    if (!/^[A-Z][A-Z0-9_]*$/u.test(key)) {
      continue
    }
    if (assignments.has(key)) {
      failures.push(`${file} duplicates ${key}`)
      continue
    }
    assignments.set(key, line.slice(separator + 1))
  }

  return { assignments, failures }
}

export function validateEnvironmentExampleContent(file, content) {
  const { assignments, failures } = parseAssignments(file, content)

  for (const key of requiredKeys) {
    if (!assignments.has(key)) {
      failures.push(`${file} missing ${key}`)
    }
  }

  for (const key of SERVICE_MEDIA_EXAMPLE_KEYS) {
    if (!assignments.has(key)) {
      failures.push(`${file} missing ${key}`)
    }
  }

  for (const key of assignments.keys()) {
    if (key.startsWith("SERVICE_MEDIA_") && !SERVICE_MEDIA_KEY_SET.has(key)) {
      failures.push(`${file} contains unexpected service-media key ${key}`)
    }
    if (
      LEGACY_P3_2_KEY_SET.has(key) ||
      PUBLIC_PROVIDER_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      failures.push(`${file} contains forbidden provider/storage key ${key}`)
    }
  }

  for (const key of SERVICE_MEDIA_RUNTIME_FLAG_KEYS) {
    if (assignments.get(key) !== "false") {
      failures.push(`${file} must keep ${key}=false`)
    }
  }

  if (assignments.get("SERVICE_MEDIA_R2_JURISDICTION") !== "default") {
    failures.push(`${file} must keep SERVICE_MEDIA_R2_JURISDICTION=default`)
  }

  for (const key of SERVICE_MEDIA_BLANK_VALUE_KEYS) {
    if (assignments.get(key) !== "") {
      failures.push(`${file} must keep ${key} blank`)
    }
  }

  if (/mongodb\+srv:\/\/[^<][^:]+:[^<]+@/iu.test(content)) {
    failures.push(`${file} appears to contain a real MongoDB credential`)
  }

  return failures
}

export function runEnvironmentExampleValidation(root = process.cwd()) {
  const failures = []
  for (const file of examples) {
    const fullPath = path.join(root, file)
    const content = readFileSync(fullPath, "utf8")
    failures.push(...validateEnvironmentExampleContent(file, content))
  }
  return failures
}

const isMain =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])

if (isMain) {
  const failures = runEnvironmentExampleValidation()
  if (failures.length > 0) {
    console.error("Environment example validation failed:")
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exit(1)
  }

  console.log("Environment example validation passed.")
}
