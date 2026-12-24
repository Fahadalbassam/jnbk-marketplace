import { createHash, randomBytes } from "node:crypto"
import { createServer, type Server } from "node:http"
import { once } from "node:events"
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { spawn, type ChildProcess } from "node:child_process"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import { chromium, type Browser, type Page } from "playwright"
import { MongoClient, type Db } from "mongodb"

createRequire(import.meta.url)("../../scripts/register-server-only.cjs")

const { generateSessionCookie } = await import("@auth0/nextjs-auth0/testing")

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..")
const PROOF_DIST_DIR = ".next-t2b9-browser-proof"
const OWNER_ID = "44444444-4444-4444-8444-444444444444"
const PROVIDER_ID = "33333333-3333-4333-8333-333333333333"
const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const MEDIA_A_UPLOAD_ID = "21000000-0000-4000-8000-000000000001"
const MEDIA_B_UPLOAD_ID = "22000000-0000-4000-8000-000000000001"
const IDENTITY_LINK_ID = "12000000-0000-4000-8000-000000000001"
const SUBJECT = "auth0|t2b9-browser-proof-owner"
const CONNECTION = "Username-Password-Authentication"
const ISSUER = "https://t2b9-proof.invalid"
const auth0CookieKey = randomBytes(48).toString("base64url")
const auth0SecretEnvName = "AUTH0_SECRET"
const JNBK_SESSION_SECRET = randomBytes(48).toString("base64url")
const INITIAL_TITLE = "T2B9 private draft before browser edit"
const PUBLISHED_TITLE = "T2B9 immutable published service"
const REPLACEMENT_TITLE = "T2B9 private replacement — مسودة خاصة"
const PRE_EXISTING_BASE_UI_WARNING =
  "Base UI: CSS transitions and CSS animations both detected on Collapsible or Accordion panel. Only one of either animation type should be used."

type Receipt = {
  database: string
  replicaSet: string
  atlasConnections: number
  routeStatuses: Record<string, number[]>
  screenshots: string[]
  consoleErrors: string[]
  consoleWarnings: string[]
  externalRequests: string[]
  transitions: string[]
  auditActions: string[]
  accessibility: string[]
  media: Record<string, string | number | boolean>
}

type ProofDocument = Record<string, unknown> & { _id: string }

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function freePort(): Promise<number> {
  const server = createServer()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert(
    address && typeof address === "object",
    "Failed to reserve a local port"
  )
  const port = address.port
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  )
  return port
}

function configureTestProcess(appPort: number): void {
  const origin = `http://localhost:${appPort}`
  Object.assign(process.env, {
    NODE_ENV: "test",
    APP_ENV: "test",
    DEPLOYMENT_ENV: "t2b9-browser-proof",
    APP_BASE_URL: origin,
    APP_ORIGIN: origin,
    NEXT_PUBLIC_APP_URL: origin,
    APP_VERSION: "t2b9-browser-proof",
    PORT: String(appPort),
    // This policy-valid, deliberately unresolvable value is never connected.
    // The in-process proof composition supplies the disposable client.
    MONGODB_URI:
      "mongodb+srv://t2b9-proof.invalid/?retryWrites=true&w=majority",
    MONGODB_DB_NAME: "jnbk_v2_test",
    MONGODB_IP_FAMILY: "4",
    AUTH0_ENABLED: "true",
    AUTH0_DOMAIN: "t2b9-proof.invalid",
    AUTH0_ISSUER_BASE_URL: ISSUER,
    AUTH0_CLIENT_ID: "t2b9-proof-web-client",
    AUTH0_CLIENT_SECRET: randomBytes(32).toString("base64url"),
    AUTH0_WEB_APP_BASE_URL: origin,
    AUTH0_AUDIENCE: "https://api.jnbk.sa/",
    [auth0SecretEnvName]: auth0CookieKey,
    AUTH0_ALLOWED_CONNECTIONS: CONNECTION,
    AUTH0_LOGIN_ENABLED: "false",
    AUTH0_MOBILE_API_ENABLED: "false",
    JNBK_DEV_AUTH_PROOF_ENABLED: "false",
    JNBK_DEV_AUTH0_PROFILE_ENABLED: "false",
    JNBK_SESSION_SECRET,
    JNBK_SESSION_COOKIE_NAME: "__Host-jnbk.session",
    JNBK_SESSION_IDLE_SECONDS: "1800",
    JNBK_SESSION_ABSOLUTE_SECONDS: "86400",
    JNBK_IDEMPOTENCY_HMAC_KEY_V1: randomBytes(48).toString("base64url"),
    JNBK_STEP_UP_HMAC_KEY_V1: randomBytes(48).toString("base64url"),
    JNBK_FIELD_ENCRYPTION_KEY_V1: randomBytes(32).toString("base64"),
    JNBK_FIELD_HMAC_KEY_V1: randomBytes(32).toString("base64"),
    TURNSTILE_MODE: "disabled_local",
    TURNSTILE_ALLOWED_HOSTNAMES: "127.0.0.1,localhost",
    RATE_LIMIT_ENFORCE: "false",
    SOCKET_PATH: "/socket.io",
    NEXT_PUBLIC_SOCKET_PATH: "/socket.io",
    SOCKET_ALLOWED_ORIGINS: origin,
    SOCKET_TICKET_ISSUER: "jnbk-proof",
    SOCKET_TICKET_AUDIENCE: "jnbk.socket.v1",
    SOCKET_TICKET_SECRET: randomBytes(48).toString("base64url"),
    SOCKET_TICKET_TTL_SECONDS: "60",
    SOCKET_RECOVERY_MAX_MS: "120000",
    SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_R2_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED: "false",
    RESEND_ENABLED: "false",
    AUTHENTICA_ENABLED: "false",
    ZOOM_ENABLED: "false",
    NEOLEAP_ENABLED: "false",
    JNBK_SERVICE_RETENTION_POLICY_VERSION:
      "service-retention-2026-08-20-approved",
    JNBK_SERVICE_PUBLICATION_POLICY_VERSION: "service-publication-automatic-v1",
    JNBK_SERVICE_CONTACT_POLICY_VERSION: "",
    JNBK_SERVICE_PRICING_POLICY_VERSION: "service-pricing-2026-08-20-v1",
    OTO_ENABLED: "false",
    OTO_MODE: "sandbox",
    OTO_BASE_URL: "https://staging-api.tryoto.com",
    OTO_ALLOW_BASE_URL_OVERRIDE: "false",
    OTO_PROD_OVERRIDE: "false",
    OTO_REQUEST_TIMEOUT_MS: "20000",
    OTO_CHECKOUT_QUOTES_ENABLED: "false",
    OTO_SELLER_SHIP_ENABLED: "false",
    OTO_GROUPED_CHECKOUT_ENABLED: "false",
    OTO_PROVIDER_ORDER_ON_CAPTURED_ENABLED: "false",
    OTO_DYNAMIC_SENDER_ONLY: "true",
    OTO_DOOR_TO_DOOR_ONLY: "true",
    OTO_ALLOWED_DELIVERY_TYPES: "toCustomerDoorstep",
    OTO_HEAVY_BULKY_ENABLED: "false",
    OTO_COLD_DELIVERY_ENABLED: "false",
    OTO_RETURN_SHIPMENTS_ENABLED: "false",
  })
  delete process.env.MONGODB_DB
}

function findMongod(): string {
  const candidates = [
    "C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe",
    "C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe",
  ]
  const executable = candidates.find(existsSync)
  assert(executable, "A local MongoDB server executable is required")
  return executable
}

async function connectUntilReady(
  uri: string,
  attempts = 80
): Promise<MongoClient> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 500,
      connectTimeoutMS: 500,
    })
    try {
      await client.connect()
      return client
    } catch (error) {
      lastError = error
      await client.close().catch(() => undefined)
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error(`Disposable Mongo did not become ready: ${String(lastError)}`)
}

async function startDisposableMongo(): Promise<{
  client: MongoClient
  db: Db
  process: ChildProcess
  root: string
  uri: string
}> {
  const port = await freePort()
  const root = mkdtempSync(path.join(tmpdir(), "jnbk-t2b9-browser-proof-"))
  const dbPath = path.join(root, "db")
  mkdirSync(dbPath)
  const child = spawn(
    findMongod(),
    [
      "--dbpath",
      dbPath,
      "--port",
      String(port),
      "--bind_ip",
      "127.0.0.1",
      "--replSet",
      "rs0",
      "--quiet",
    ],
    { cwd: root, windowsHide: true, stdio: "ignore" }
  )

  const directUri = `mongodb://127.0.0.1:${port}/admin?directConnection=true`
  const bootstrap = await connectUntilReady(directUri)
  try {
    await bootstrap.db("admin").command({
      replSetInitiate: {
        _id: "rs0",
        members: [{ _id: 0, host: `127.0.0.1:${port}` }],
      },
    })
  } finally {
    await bootstrap.close()
  }

  const uri = `mongodb://127.0.0.1:${port}/jnbk_v2_test?replicaSet=rs0&directConnection=true`
  const client = await connectUntilReady(uri)
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const hello = await client.db("admin").command({ hello: 1 })
    if (hello.setName === "rs0" && hello.isWritablePrimary === true) {
      return {
        client,
        db: client.db("jnbk_v2_test"),
        process: child,
        root,
        uri,
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error("Disposable Mongo replica set did not elect a primary")
}

async function seedDatabase(db: Db): Promise<{
  cookie: string
  media: readonly Awaited<
    ReturnType<
      typeof import("./p5b1-governed-media-fixture").seedP5B1GovernedMedia
    >
  >[]
}> {
  const now = new Date()
  const [
    { generateWebSessionRef, digestWebSessionRef, setJnbkSessionMetadata },
    { parseInternalUserId },
    { WebSessionRepository },
    { createCompleteProviderContent },
    { resolvePublicationReleaseAuthority },
    { resolveServiceAuthoringValidationContext },
    { CURRENT_SERVICE_PRICING_POLICY },
    { createTestContactPolicy },
    { validateAndNormalizeServiceGigContent },
    { createServiceGigHeadRecord },
    { mapServiceGigHeadToDocument },
    { hashProviderAgreementContent },
    { encryptSettlementBeneficiaryIban, fingerprintSettlementBeneficiaryIban },
    { generateSyntheticSaudiIban },
    { createInitialVerifiedSettlementBeneficiaryDocument },
    { getServiceGigRequiredIndexManifest },
  ] = await Promise.all([
    import("@/lib/auth/web-session-reference"),
    import("@/lib/db/object-id"),
    import("@/lib/db/repositories/web-session.repository"),
    import("@/tests/unit/domain/providers/test-fixtures"),
    import("@/lib/services/gigs/service-publication-runtime"),
    import("@/lib/services/gigs/authoring-validation-context"),
    import("@/lib/domain/services/gigs/pricing-policy"),
    import("@/tests/unit/services/gigs/test-fixtures"),
    import("@/lib/domain/services/gigs/content-validation"),
    import("@/tests/unit/db/service-gig-test-fixtures"),
    import("@/lib/db/repositories/service-gig-document"),
    import("@/lib/domain/providers/provider-agreement"),
    import("@/lib/account/settlement-beneficiary/field-protection"),
    import("@/lib/finance/iban"),
    import("@/lib/db/repositories/settlement-beneficiary-document"),
    import("@/lib/db/service-gig-index-bootstrap"),
  ])

  await db.collection("services").createIndexes(
    getServiceGigRequiredIndexManifest().map((definition) => ({
      name: definition.name,
      key: definition.keys,
      ...(definition.unique === undefined ? {} : { unique: definition.unique }),
      ...(definition.sparse === undefined ? {} : { sparse: definition.sparse }),
      ...(definition.expireAfterSeconds === undefined
        ? {}
        : { expireAfterSeconds: definition.expireAfterSeconds }),
      ...(definition.partialFilterExpression === undefined
        ? {}
        : { partialFilterExpression: definition.partialFilterExpression }),
    }))
  )

  const ownerUserId = parseInternalUserId(OWNER_ID)
  const profileContent = createCompleteProviderContent()
  const webSessionRef = generateWebSessionRef()
  const webSessionDigest = digestWebSessionRef(
    JNBK_SESSION_SECRET,
    webSessionRef
  )

  await db.collection<ProofDocument>("users").insertOne({
    _id: ownerUserId,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
    securityVersion: 1,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  await db.collection<ProofDocument>("identity_links").insertOne({
    _id: IDENTITY_LINK_ID,
    userId: ownerUserId,
    issuer: ISSUER,
    subject: SUBJECT,
    connection: CONNECTION,
    status: "active",
    firstLinkedAt: now,
    lastAuthenticatedAt: now,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  const session = await new WebSessionRepository({ db }).create(
    {
      requestId: "t2b9-browser-proof-seed",
      correlationId: "t2b9-browser-proof-seed",
      actorUserId: ownerUserId,
      securityVersion: 1,
    },
    {
      userId: ownerUserId,
      identityLinkId: IDENTITY_LINK_ID,
      tokenDigest: webSessionDigest,
      securityVersion: 1,
      idleSeconds: 7_200,
      absoluteSeconds: 86_400,
      now,
    }
  )
  assert(session.ok, "Failed to seed the proof web session")

  await db.collection<ProofDocument>("provider_profiles").insertOne({
    _id: PROVIDER_ID,
    userId: ownerUserId,
    state: "active",
    publicHandle: "t2b9-proof-studio",
    publicVisibility: true,
    ...profileContent,
    publicTitle: "استوديو جدة | Jeddah Studio",
    reviewPriority: 0,
    submittedAt: now,
    verificationTier: "standard",
    createdAt: now,
    updatedAt: now,
    version: 3,
  })
  await db.collection<ProofDocument>("provider_restrictions").insertOne({
    _id: "13000000-0000-4000-8000-000000000001",
    ownerUserId,
    providerProfileId: PROVIDER_ID,
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    sourceType: "t2b9-test-harness",
    sourceId: "t2b9-test-harness",
    reasonCode: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  await db.collection<ProofDocument>("capability_grants").insertMany(
    ["services.provider", "service.publish"].map((capabilityCode, index) => ({
      _id: `14000000-0000-4000-8000-00000000000${index + 1}`,
      userId: ownerUserId,
      capabilityCode,
      scopeType: "account",
      scopeId: null,
      status: "active",
      sourceType: "t2b9-test-harness",
      sourceId: "t2b9-test-harness",
      issuedBy: ownerUserId,
      issuedAt: now,
      effectiveFrom: new Date(now.getTime() - 60_000),
      effectiveUntil: null,
      revokedAt: null,
      revokedBy: null,
      revokeReasonCode: null,
      policyVersion: "provider-capability-evaluator-v1",
      createdAt: now,
      updatedAt: now,
      version: 1,
    }))
  )

  await db.collection<ProofDocument>("phone_verification_evidence").insertOne({
    _id: "17000000-0000-4000-8000-000000000001",
    evidenceId: "17000000-0000-4000-8000-000000000001",
    challengeId: "18000000-0000-4000-8000-000000000001",
    ownerUserId,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: "1".repeat(64),
    phoneDigestVersion: 1,
    maskedPhone: "+9665****1234",
    source: "authentica",
    credentialBinding: { type: "WEB_SESSION", referenceDigest: "2".repeat(64) },
    status: "CURRENT",
    verifiedAt: new Date(now.getTime() - 60_000),
    providerReferenceDigest: "3".repeat(64),
    evidenceVersion: 1,
    version: 1,
  })

  const agreementContent = {
    en: "Synthetic provider agreement for isolated browser proof.",
    ar: "اتفاقية مزود اصطناعية لإثبات المتصفح المعزول.",
  }
  const agreementHash = hashProviderAgreementContent(agreementContent)
  await db.collection<ProofDocument>("provider_agreement_versions").insertOne({
    _id: "t2b9-agreement-v1",
    agreementKey: "PROVIDER_AGREEMENT",
    version: "t2b9-agreement-v1",
    publicationState: "PUBLISHED",
    effectiveAt: new Date(now.getTime() - 60_000),
    contentByLocale: agreementContent,
    contentHash: agreementHash,
    createdAt: new Date(now.getTime() - 60_000),
  })
  await db
    .collection<ProofDocument>("provider_agreement_acceptances")
    .insertOne({
      _id: "15000000-0000-4000-8000-000000000001",
      schemaVersion: 1,
      acceptanceId: "15000000-0000-4000-8000-000000000001",
      ownerUserId,
      providerCandidateId: PROVIDER_ID,
      agreementKey: "PROVIDER_AGREEMENT",
      agreementVersion: "t2b9-agreement-v1",
      agreementContentHash: agreementHash,
      acceptedAt: new Date(now.getTime() - 30_000),
      localePresented: "en",
      requestId: "t2b9-browser-proof-seed",
      correlationId: "t2b9-browser-proof-seed",
      networkDigest: null,
      createdAt: new Date(now.getTime() - 30_000),
    })

  const beneficiaryId = "16000000-0000-4000-8000-000000000001"
  const iban = generateSyntheticSaudiIban("t2b9-browser-proof", "80")
  const beneficiary = createInitialVerifiedSettlementBeneficiaryDocument({
    beneficiaryId,
    ownerUserId,
    ibanEnvelope: encryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId,
      normalizedIban: iban,
    }),
    ibanFingerprint: fingerprintSettlementBeneficiaryIban({
      ownerUserId,
      normalizedIban: iban,
    }),
    ibanLastFour: iban.slice(-4),
    bankCode: "80",
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: "Synthetic Browser Proof Owner",
    commandTime: new Date(now.getTime() - 30_000),
  })
  await db
    .collection<ProofDocument>("seller_settlement_beneficiaries")
    .insertOne(beneficiary)

  const { authority } = resolvePublicationReleaseAuthority("test")
  const releaseRefs = {
    taxonomy: { kind: "service-taxonomy" as const, ...authority.taxonomy },
    gigSchema: { kind: "service-gig-schema" as const, ...authority.gigSchema },
    briefSchema: {
      kind: "service-brief-schema" as const,
      ...authority.briefSchema,
    },
  }
  const categoryKey = "graphics-design.logo-design"
  const validationContext = resolveServiceAuthoringValidationContext({
    releaseRefs,
    categoryKey,
    environment: "test",
    pricingPolicyVersion: CURRENT_SERVICE_PRICING_POLICY.version,
    contactPolicyVersion: "contact-test-v1",
    retentionPolicyVersion: "service-retention-2026-08-20-approved",
  })
  assert(
    validationContext,
    "Published Service validation context is unavailable"
  )

  const metadataValues: Record<string, unknown> = {}
  for (const field of validationContext.metadataDefinitions.filter(
    (candidate) => candidate.required && candidate.clientWritable
  )) {
    metadataValues[field.key] =
      field.type === "single-select"
        ? { kind: "single", optionKey: field.options[0] }
        : field.type === "multi-select"
          ? { kind: "multi", optionKeys: [field.options[0]] }
          : field.type === "number"
            ? { kind: "integer", value: String(field.constraints.min ?? 1) }
            : field.type === "boolean"
              ? { kind: "boolean", value: true }
              : { kind: "text", value: "Synthetic browser proof content" }
  }
  const featureValues: Record<string, unknown> = {}
  for (const field of validationContext.packageFeatures.filter(
    (candidate) => candidate.required
  )) {
    featureValues[field.key] =
      field.type === "boolean"
        ? { kind: "boolean", value: true }
        : field.type === "number"
          ? { kind: "integer", value: String(field.min ?? 1) }
          : field.type === "single-select"
            ? { kind: "single", optionKey: field.options[0] }
            : { kind: "multi", optionKeys: [field.options[0]] }
  }
  const content = {
    contentLocale: "en" as const,
    title: INITIAL_TITLE,
    description:
      "Carefully prepared bilingual brand identity service with accessible deliverables clear revision boundaries and maintainable source assets for the client team ".repeat(
        2
      ),
    categoryKey,
    selectedSkillIds: validationContext.skills
      .filter(
        (skill) => skill.active && skill.categoryKeys.includes(categoryKey)
      )
      .slice(0, 1)
      .map((skill) => skill.id),
    serviceType: validationContext.serviceType.required
      ? {
          groupKey: validationContext.serviceType.groupKey!,
          valueKey: validationContext.serviceType.allowedValues[0]!,
        }
      : null,
    metadataValues,
    packageMode: "fixed" as const,
    packages: [
      {
        packageId: "fixed-package",
        tierKey: "fixed",
        title: "Complete identity package",
        description: "A focused zero-media brand identity delivery.",
        price: { currency: "SAR", amount: "100" },
        deliveryDays: 5,
        revisions: { kind: "count" as const, count: 2 },
        featureValues,
      },
    ],
    extras: [],
    buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
    mediaUploadIds: [MEDIA_A_UPLOAD_ID],
  }
  const normalized = validateAndNormalizeServiceGigContent(
    content,
    validationContext,
    {
      pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
      contactPolicy: createTestContactPolicy(),
      pricingScope: {
        command: "submit-publication",
        categoryKey,
        providerProfileId: PROVIDER_ID,
      },
    }
  )
  assert(
    normalized.ok,
    `Synthetic Service content is not publication-valid: ${JSON.stringify(normalized)}`
  )
  const head = createServiceGigHeadRecord({
    serviceId: SERVICE_ID,
    ownerUserId,
    providerProfileId: PROVIDER_ID,
    content: normalized.value.content,
    releaseRefs,
    readinessState: "INCOMPLETE",
    readiness: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
  })
  await db
    .collection<ProofDocument>("services")
    .insertOne(mapServiceGigHeadToDocument(head))
  const { seedP5B1GovernedMedia } = await import(
    "./p5b1-governed-media-fixture"
  )
  const media = await Promise.all([
    seedP5B1GovernedMedia(db, head, "a"),
    seedP5B1GovernedMedia(db, head, "b"),
  ])

  const sdkSession = {
    user: {
      sub: SUBJECT,
      email: "proof-owner@example.invalid",
      email_verified: true,
      "https://jnbk.sa/claims/connection": CONNECTION,
    },
    tokenSet: {},
  } as unknown as SessionData
  setJnbkSessionMetadata(sdkSession, webSessionRef)
  return {
    cookie: await generateSessionCookie(sdkSession, { secret: auth0CookieKey }),
    media: Object.freeze(media),
  }
}

async function markCurrentDraftReady(
  client: MongoClient,
  db: Db
): Promise<number> {
  const [
    { ServiceGigRepository },
    { runServiceGigTransaction },
    { parseInternalUserId },
  ] = await Promise.all([
    import("@/lib/db/repositories/service-gig.repository"),
    import("@/lib/db/repositories/service-gig-transaction"),
    import("@/lib/db/object-id"),
  ])
  const raw = await db
    .collection<ProofDocument>("services")
    .findOne({ _id: SERVICE_ID })
  const version = raw?.version as
    number | { toNumber?: () => number } | undefined
  const expectedVersion =
    typeof version === "number" ? version : version?.toNumber?.()
  assert(
    typeof expectedVersion === "number" &&
      Number.isSafeInteger(expectedVersion),
    "Draft version unavailable"
  )
  const now = new Date()
  const repository = new ServiceGigRepository({ db, now: () => now })
  const result = await runServiceGigTransaction(
    client,
    {
      requestId: "t2b9-readiness-worker",
      correlationId: "t2b9-readiness-worker",
      actorUserId: parseInternalUserId(OWNER_ID),
      securityVersion: 1,
    },
    (context) =>
      repository.recordReadinessCas(context, {
        scope: {
          ownerUserId: parseInternalUserId(OWNER_ID),
          providerProfileId: PROVIDER_ID,
        },
        serviceId: SERVICE_ID,
        expectedVersion,
        allowedDraftStates: ["DRAFT"],
        readinessState: "READY",
        readiness: {
          sourceDraftVersion: expectedVersion,
          contentHash: `sha256:${"1".repeat(64)}`,
          dependencyHash: `sha256:${"2".repeat(64)}`,
          issues: [],
          checkedAt: now,
        },
      })
  )
  assert(result.ok, "Readiness worker CAS failed")
  return result.value.version
}

async function replaceCurrentDraftMedia(
  client: MongoClient,
  db: Db,
  uploadId: string
): Promise<number> {
  const [
    { ServiceGigRepository },
    { runServiceGigTransaction },
    { parseInternalUserId },
  ] = await Promise.all([
    import("@/lib/db/repositories/service-gig.repository"),
    import("@/lib/db/repositories/service-gig-transaction"),
    import("@/lib/db/object-id"),
  ])
  const ownerUserId = parseInternalUserId(OWNER_ID)
  const repository = new ServiceGigRepository({ db, now: () => new Date() })
  const result = await runServiceGigTransaction(
    client,
    {
      requestId: "p5b1-replacement-media",
      correlationId: "p5b1-replacement-media",
      actorUserId: ownerUserId,
      securityVersion: 1,
    },
    async (context) => {
      const current = await repository.findOwnedHead(
        context,
        { ownerUserId, providerProfileId: PROVIDER_ID },
        SERVICE_ID
      )
      if (!current.ok || !current.value) {
        throw new Error("Replacement draft is unavailable")
      }
      return repository.replaceOwnedContentCas(context, {
        scope: { ownerUserId, providerProfileId: PROVIDER_ID },
        serviceId: SERVICE_ID,
        expectedVersion: current.value.version,
        allowedDraftStates: ["DRAFT"],
        nextReadinessState: "STALE",
        content: Object.freeze({
          ...current.value.content,
          mediaUploadIds: Object.freeze([uploadId]),
        }),
        retention: current.value.retention,
      })
    }
  )
  assert(result.ok, "Replacement draft media update failed")
  return result.value.version
}

async function startNextServer(
  port: number,
  media: readonly Awaited<
    ReturnType<
      typeof import("./p5b1-governed-media-fixture").seedP5B1GovernedMedia
    >
  >[]
): Promise<Readonly<{ server: Server; close: () => Promise<void> }>> {
  const [
    { default: next },
    { installBrowserProofMongoClient },
    seam,
    runtime,
    fixtures,
    { SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1 },
    { createServiceRetentionPolicySet, SERVICE_RETENTION_CLASSES },
    objectReadSeam,
  ] = await Promise.all([
    import("next"),
    import("@/lib/db/browser-proof-client-seam"),
    import("@/lib/services/gigs/service-publication-browser-proof-seam"),
    import("@/lib/services/gigs/service-publication-runtime"),
    import("@/tests/unit/services/gigs/test-fixtures"),
    import("@/lib/domain/services/gigs/publication-policy"),
    import("@/lib/domain/services/gigs/retention-policy"),
    import("@/lib/uploads/public-service-media-object-read-seam"),
  ])
  const globalState = globalThis as typeof globalThis & {
    __t2b9ProofClient?: MongoClient
  }
  assert(globalState.__t2b9ProofClient, "Proof client was not attached")
  installBrowserProofMongoClient(globalState.__t2b9ProofClient)
  const uninstallObjectReadSeam =
    objectReadSeam.installPublicServiceMediaObjectReadSeam()
  for (const item of media) {
    for (const object of item.objectReads) {
      objectReadSeam.registerPublicServiceMediaObjectRead(object, object.body)
    }
  }
  const governedPublicationPolicy = Object.freeze({
    ...SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
    policyVersion: "service-publication-browser-proof-governed-media-v1",
    mediaEligibilityMode: "GOVERNED_MEDIA" as const,
  })
  seam.installServicePublicationBrowserProofFactory(({ auth, client, db }) => {
    return runtime.createServicePublicationRuntimeDependencies({
      client,
      db,
      environment: "test",
      testOnly: {
        execute: true,
        policies: () => ({
          pricing: auth.config.servicePricing.policy,
          contact: fixtures.createTestContactPolicy(),
          retention: createServiceRetentionPolicySet({
            policyVersion: "service-publication-retention-browser-proof-v1",
            approvalState: "APPROVED",
            jurisdiction: "SA",
            effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
            effectiveUntil: null,
            classes: SERVICE_RETENTION_CLASSES.map((retentionClass) => ({
              retentionClass,
              clockAnchor:
                retentionClass === "service-command-idempotency"
                  ? "TERMINAL_OUTCOME"
                  : "RECORD_CREATION",
              retentionPeriod: { unit: "DAY", amount: 90 },
              warningPeriod: null,
              purpose: {
                "service-gig-draft": "provider_service_draft_authoring",
                "service-command-idempotency": "service_command_reconciliation",
                "service-audit-event": "service_security_accountability",
                "service-publication": "service_publication_history",
                "service-publication-fence":
                  "service_publication_serialization",
              }[retentionClass],
              disposition: "DELETE",
              backupPropagation: { unit: "DAY", amount: 1 },
              operationalOwner: "T2B9 browser proof",
              accessBoundary: "isolated-test-process",
              legalHoldBehavior: "BLOCK_PURGE",
              referenceBehavior: "BLOCK_PURGE",
            })),
          }),
          publication: governedPublicationPolicy,
        }),
      },
    })
  })

  const app = next({
    dev: true,
    dir: PROJECT_ROOT,
    hostname: "localhost",
    port,
    conf: { distDir: PROOF_DIST_DIR },
  })
  await app.prepare()
  const handler = app.getRequestHandler()
  const server = createServer((request, response) => {
    void handler(request, response)
  })
  server.listen(port, "localhost")
  await once(server, "listening")
  return Object.freeze({
    server,
    close: async () => {
      server.closeAllConnections()
      server.close()
      await Promise.race([
        app.close(),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ])
      uninstallObjectReadSeam()
    },
  })
}

async function waitForResponse(
  page: Page,
  pathFragment: string,
  action: () => Promise<void>
): Promise<number> {
  const responsePromise = page.waitForResponse(
    (response) => response.url().includes(pathFragment),
    { timeout: 30_000 }
  )
  await action()
  const response = await responsePromise
  return response.status()
}

async function confirmDialog(page: Page, expectedTitle: RegExp): Promise<void> {
  const dialog = page.getByRole("alertdialog")
  await dialog.waitFor()
  await page.getByRole("heading", { name: expectedTitle }).waitFor()
  const focusedInside = await page.evaluate(() => {
    const active = document.activeElement
    const alertDialog = document.querySelector('[role="alertdialog"]')
    return Boolean(active && alertDialog?.contains(active))
  })
  assert(focusedInside, "AlertDialog did not move focus inside")
  const box = await dialog.boundingBox()
  const viewport = page.viewportSize()
  assert(box && viewport, "AlertDialog geometry unavailable")
  assert(
    box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1,
    "AlertDialog is clipped horizontally"
  )
}

async function verifyNoOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  assert(
    metrics.scrollWidth <= metrics.width + 1,
    `${label} has horizontal overflow (${metrics.scrollWidth}/${metrics.width})`
  )
}

async function verifyRenderedGovernedMedia(
  page: Page,
  origin: string,
  expectedBody: Buffer,
  expectedVariant: "thumbnail" | "preview",
  label: string
): Promise<string> {
  const image = page.locator('img[data-service-media=""]').first()
  await image.waitFor()
  await image.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    (element) => {
      const imageElement = element as HTMLImageElement
      return imageElement.complete && imageElement.naturalWidth > 0
    },
    await image.elementHandle(),
    { timeout: 30_000 }
  )
  const state = await image.evaluate((element) => {
    const imageElement = element as HTMLImageElement
    return {
      src: imageElement.getAttribute("src"),
      complete: imageElement.complete,
      naturalWidth: imageElement.naturalWidth,
      naturalHeight: imageElement.naturalHeight,
      objectFit: getComputedStyle(imageElement).objectFit,
    }
  })
  assert(
    state.src &&
      state.src.startsWith(`/api/v1/services/${SERVICE_ID}/media/`) &&
      state.src.endsWith(`?variant=${expectedVariant}`),
    `${label} did not use the governed media route`
  )
  assert(
    state.complete &&
      state.naturalWidth > 0 &&
      state.naturalHeight > 0 &&
      state.objectFit === "cover",
    `${label} governed media did not render as a cropped raster`
  )

  const response = await page.request.get(`${origin}${state.src}`)
  const body = await response.body()
  assert(response.status() === 200, `${label} media did not return 200`)
  assert(
    response.headers()["content-type"] === "image/webp",
    `${label} media MIME is not image/webp`
  )
  assert(
    response.headers()["x-content-type-options"] === "nosniff",
    `${label} media response is missing nosniff`
  )
  assert(
    Number(response.headers()["content-length"]) === expectedBody.byteLength &&
      body.byteLength === expectedBody.byteLength,
    `${label} media length is not authority-consistent`
  )
  assert(
    createHash("sha256").update(body).digest("hex") ===
      createHash("sha256").update(expectedBody).digest("hex"),
    `${label} media checksum is not authority-consistent`
  )
  return state.src
}

async function assertDisposableMutationRevokesMedia(
  client: MongoClient,
  db: Db,
  mediaRef: string,
  collectionName: string,
  filter: Record<string, unknown>,
  label: string,
  updateFor: (original: ProofDocument) => Record<string, unknown>
): Promise<void> {
  const session = client.startSession()
  const collection = db.collection<ProofDocument>(collectionName)
  try {
    session.startTransaction()
    const original = await collection.findOne(filter as never, { session })
    assert(original, `${label} proof record is unavailable`)
    const updated = await collection.updateOne(
      { _id: original._id },
      updateFor(original) as never,
      { session }
    )
    assert(updated.matchedCount === 1, `${label} proof mutation did not apply`)
    const {
      createDefaultPublicServiceMediaDeliveryServices,
      resolvePublicServiceMediaDelivery,
    } = await import(
      "@/lib/services/gigs/public-service-media-delivery-authority"
    )
    const resolved = await resolvePublicServiceMediaDelivery({
      publicReadContext: {
        requestId: `p5b1-${label.replaceAll(" ", "-")}`,
        correlationId: `p5b1-${label.replaceAll(" ", "-")}`,
        session,
      },
      db,
      services: createDefaultPublicServiceMediaDeliveryServices(db),
      serviceId: SERVICE_ID,
      mediaRef,
      variant: "preview",
      now: new Date(),
      allowTestAuthority: true,
    })
    assert(
      !resolved.ok && resolved.code === "NOT_FOUND",
      `${label} did not fail closed as NOT_FOUND: ${JSON.stringify(resolved)}`
    )
  } finally {
    if (session.inTransaction()) {
      await session.abortTransaction()
    }
    await session.endSession()
  }
}

async function verifyPublicMediaAuthorityMutationMatrix(
  page: Page,
  client: MongoClient,
  db: Db,
  origin: string,
  mediaUrl: string,
  mediaRef: string
): Promise<void> {
  const wrongIdentity = "99999999-9999-4999-8999-999999999999"
  const wrongOwner = "88888888-8888-4888-8888-888888888888"
  const previewTargetPath = "targetSet.targets.1"
  const cases: readonly Readonly<{
    collection: string
    filter: Record<string, unknown>
    label: string
    update: (original: ProofDocument) => Record<string, unknown>
  }>[] = [
    {
      collection: "service_publications",
      filter: { serviceId: SERVICE_ID },
      label: "wrong publication revision",
      update: () => ({ $set: { revision: 2 } }),
    },
    {
      collection: "service_publications",
      filter: { serviceId: SERVICE_ID },
      label: "wrong publication owner",
      update: () => ({ $set: { ownerUserId: wrongOwner } }),
    },
    {
      collection: "service_publications",
      filter: { serviceId: SERVICE_ID },
      label: "wrong publication provider",
      update: () => ({ $set: { providerProfileId: wrongIdentity } }),
    },
    {
      collection: "upload_references",
      filter: { publicMediaRef: mediaRef },
      label: "wrong binding publication id",
      update: () => ({ $set: { subjectId: wrongIdentity } }),
    },
    {
      collection: "upload_references",
      filter: { publicMediaRef: mediaRef },
      label: "wrong binding publication revision",
      update: () => ({ $set: { subjectVersion: 2 } }),
    },
    {
      collection: "upload_references",
      filter: { publicMediaRef: mediaRef },
      label: "wrong binding owner",
      update: () => ({ $set: { ownerUserId: wrongOwner } }),
    },
    {
      collection: "upload_references",
      filter: { publicMediaRef: mediaRef },
      label: "wrong binding upload",
      update: () => ({ $set: { uploadId: MEDIA_B_UPLOAD_ID } }),
    },
    {
      collection: "upload_references",
      filter: { publicMediaRef: mediaRef },
      label: "wrong media freeze digest",
      update: () => ({ $set: { mediaFreezeCoreDigest: "f".repeat(64) } }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "wrong upload parent",
      update: () => ({ $set: { parentId: wrongIdentity } }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "wrong governance seal",
      update: () => ({ $set: { "governanceSeal.sealDigest": "f".repeat(64) } }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "blocking hold authority",
      update: () => ({
        $set: {
          activeHoldCount: 1,
          activeHoldSetDigest: "f".repeat(64),
        },
      }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "deleted upload",
      update: () => ({
        $set: {
          state: "DELETED",
          deletionState: "deleted",
          deletedAt: new Date(),
        },
      }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "missing preview derivative",
      update: (original) => {
        const targetSet = original.targetSet as
          | { targets?: unknown[]; targetCount?: number }
          | undefined
        return {
          $set: {
            "targetSet.targets": targetSet?.targets?.filter(
              (target) =>
                (target as { variant?: unknown }).variant !== "PREVIEW"
            ),
            "targetSet.targetCount": 2,
          },
        }
      },
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "wrong object version",
      update: () => ({
        $set: { [`${previewTargetPath}.objectVersion`]: "wrong-version" },
      }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "wrong object checksum",
      update: () => ({
        $set: { [`${previewTargetPath}.checksumDigest`]: "f".repeat(64) },
      }),
    },
    {
      collection: "uploads",
      filter: { _id: MEDIA_A_UPLOAD_ID },
      label: "unsafe derivative MIME",
      update: () => ({
        $set: { [`${previewTargetPath}.detectedMimeType`]: "image/svg+xml" },
      }),
    },
    {
      collection: "upload_decisions",
      filter: { uploadId: MEDIA_A_UPLOAD_ID, acceptedOrder: 1 },
      label: "stale decision truth",
      update: () => ({ $set: { policyVersion: "stale-v2" } }),
    },
    {
      collection: "provider_profiles",
      filter: { _id: PROVIDER_ID },
      label: "provider public ineligibility",
      update: () => ({ $set: { publicVisibility: false } }),
    },
    {
      collection: "users",
      filter: { _id: OWNER_ID },
      label: "account public ineligibility",
      update: () => ({ $set: { accountState: "disabled" } }),
    },
    {
      collection: "services",
      filter: { _id: SERVICE_ID },
      label: "superseded publication",
      update: () => ({ $set: { activePublicationId: wrongIdentity } }),
    },
  ]

  for (const item of cases) {
    await assertDisposableMutationRevokesMedia(
      client,
      db,
      mediaRef,
      item.collection,
      item.filter,
      item.label,
      item.update
    )
  }
  const invalidVariant = await page.request.get(
    `${origin}${mediaUrl.replace("variant=preview", "variant=original")}`
  )
  assert(
    invalidVariant.status() === 422,
    "Invalid derivative variant did not fail closed"
  )
}

async function captureMatrix(
  page: Page,
  origin: string,
  outputRoot: string,
  receipt: Receipt
): Promise<void> {
  const sizes = [
    { name: "phone", width: 390, height: 844 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ]
  for (const size of sizes) {
    for (const locale of ["en", "ar"] as const) {
      for (const theme of ["light", "dark"] as const) {
        const route =
          size.name === "phone"
            ? `/${locale}/services`
            : size.name === "tablet"
              ? `/${locale}/services/${SERVICE_ID}`
              : `/${locale}/dashboard/services/provider/gigs/${SERVICE_ID}`
        await page.setViewportSize({ width: size.width, height: size.height })
        await page.goto(`${origin}${route}`, { waitUntil: "domcontentloaded" })
        await page.evaluate(
          (nextTheme) => {
            localStorage.setItem("jnbk-theme", nextTheme)
            document.cookie = `jnbk-theme=${nextTheme}; Path=/; SameSite=Lax`
          },
          theme
        )
        await page.reload({ waitUntil: "domcontentloaded" })
        const resolvedTheme = await page.evaluate(() => ({
          className: document.documentElement.className,
          colorScheme: getComputedStyle(document.documentElement).colorScheme,
          stored: localStorage.getItem("jnbk-theme"),
        }))
        assert(
          resolvedTheme.className.split(/\s+/u).includes(theme) &&
            resolvedTheme.colorScheme === theme &&
            resolvedTheme.stored === theme,
          `${route} did not resolve the ${theme} theme`
        )
        if (size.name === "phone") {
          await page
            .getByRole("heading", {
              level: 1,
              name: locale === "ar" ? "الخدمات" : "Services",
            })
            .waitFor()
          await page.getByText(PUBLISHED_TITLE, { exact: true }).waitFor()
        } else if (size.name === "tablet") {
          await page
            .getByRole("heading", { level: 1, name: PUBLISHED_TITLE })
            .waitFor()
        } else {
          await page.locator("[data-service-lifecycle]").waitFor()
          await page.getByText(PUBLISHED_TITLE, { exact: true }).first().waitFor()
        }
        const direction = await page.locator("html").getAttribute("dir")
        assert(
          direction === (locale === "ar" ? "rtl" : "ltr"),
          `${route} direction failed`
        )
        await verifyNoOverflow(page, `${size.name}-${locale}-${theme}`)
        const file = path.join(
          outputRoot,
          `${size.name}-${locale}-${theme}.png`
        )
        await page.screenshot({ path: file, fullPage: true })
        receipt.screenshots.push(file)
      }
    }
  }
  assert(receipt.screenshots.length === 12, "Visual proof matrix is incomplete")
  for (const size of sizes) {
    for (const locale of ["en", "ar"] as const) {
      const digest = (theme: "light" | "dark") =>
        createHash("sha256")
          .update(
            readFileSync(
              path.join(outputRoot, `${size.name}-${locale}-${theme}.png`)
            )
          )
          .digest("hex")
      assert(
        digest("light") !== digest("dark"),
        `${size.name}-${locale} light and dark screenshots are identical`
      )
    }
  }
  receipt.accessibility.push("light-theme-resolved", "dark-theme-resolved")
}

async function runBrowserProof(
  origin: string,
  cookie: string,
  client: MongoClient,
  db: Db,
  outputRoot: string,
  receipt: Receipt,
  media: readonly Awaited<
    ReturnType<
      typeof import("./p5b1-governed-media-fixture").seedP5B1GovernedMedia
    >
  >[]
): Promise<void> {
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    })
    await context.addCookies([
      {
        name: "__session",
        value: cookie,
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ])
    const page = await context.newPage()
    const mediaA = media.find((item) => item.uploadId === MEDIA_A_UPLOAD_ID)
    const mediaB = media.find((item) => item.uploadId === MEDIA_B_UPLOAD_ID)
    assert(mediaA && mediaB, "Governed media proof fixtures are unavailable")
    page.setDefaultTimeout(15_000)
    page.setDefaultNavigationTimeout(60_000)
    page.on("console", (message) => {
      if (message.type() === "error") receipt.consoleErrors.push(message.text())
      if (
        message.type() === "warning" &&
        !receipt.consoleWarnings.includes(message.text())
      ) {
        receipt.consoleWarnings.push(message.text())
      }
    })
    page.on("pageerror", (error) => receipt.consoleErrors.push(error.message))
    page.on("request", (request) => {
      const url = new URL(request.url())
      if (url.hostname !== "localhost" && url.protocol !== "data:") {
        receipt.externalRequests.push(`${request.method()} ${url.origin}`)
      }
    })

    const editorUrl = `${origin}/en/dashboard/services/provider/gigs/${SERVICE_ID}`
    const catalogResponsePromise = page.waitForResponse(
      (response) => response.url().includes("/authoring-catalog"),
      { timeout: 30_000 }
    )
    await page.goto(editorUrl, { waitUntil: "domcontentloaded" })
    const catalogResponse = await catalogResponsePromise
    assert(
      catalogResponse.status() === 200,
      `Authoring catalog returned ${catalogResponse.status()}`
    )
    await page.getByRole("button", { name: "Overview" }).click()
    const title = page.locator("#service-title")
    try {
      await title.waitFor({ timeout: 30_000 })
    } catch (error) {
      const diagnosticPath = path.join(outputRoot, "editor-load-failure.png")
      await page.screenshot({ path: diagnosticPath, fullPage: true })
      const bodyText = (await page.locator("body").innerText()).slice(0, 2_000)
      throw new Error(
        `Editor title input did not render. Body: ${JSON.stringify(bodyText)}`,
        { cause: error }
      )
    }
    await title.fill(PUBLISHED_TITLE)
    const csrfProbe = await page.evaluate(async () => {
      const response = await fetch("/api/v1/security/csrf", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      })
      return { status: response.status, body: await response.text() }
    })
    assert(
      csrfProbe.status === 200,
      `CSRF proof request failed: ${JSON.stringify(csrfProbe)}`
    )
    const patchResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/account/services/${SERVICE_ID}`) &&
        response.request().method() === "PATCH",
      { timeout: 30_000 }
    )
    await page.getByRole("button", { name: "Save & continue" }).click()
    const patchStatus = (await patchResponsePromise).status()
    assert(patchStatus === 200, `Draft PATCH returned ${patchStatus}`)
    receipt.routeStatuses.privateDraftPatch = [patchStatus]
    receipt.transitions.push("private-draft-browser-edit")

    await markCurrentDraftReady(client, db)
    await page.reload({ waitUntil: "domcontentloaded" })
    await page.getByRole("button", { name: "Publish" }).waitFor()
    receipt.transitions.push("readiness-ready")

    await page.getByRole("button", { name: "Publish" }).click()
    await confirmDialog(page, /Publish this service/iu)
    const publishResponsePromise = page.waitForResponse(
      (response) => response.url().includes("/commands/submit-publication"),
      { timeout: 30_000 }
    )
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Confirm" })
      .click()
    const publishResponse = await publishResponsePromise
    const publishStatus = publishResponse.status()
    assert(
      publishStatus === 201,
      `Publication command returned ${publishStatus}`
    )
    receipt.routeStatuses.submitPublication = [publishStatus]
    await page.getByRole("button", { name: "Pause" }).waitFor()
    receipt.transitions.push("published-active")

    const { PublicServiceRepository } =
      await import("@/lib/db/repositories/public-service.repository")
    const publicRepositoryResult = await new PublicServiceRepository({
      db,
    }).listEligibleCandidates(
      {
        requestId: "t2b9-public-list-proof",
        correlationId: "t2b9-public-list-proof",
      },
      {
        query: {
          locale: "en",
          mode: "newest",
          cursor: null,
          limit: 24,
        },
      },
      new Date()
    )
    assert(
      publicRepositoryResult.ok &&
        publicRepositoryResult.value.items.length === 1,
      "Published service did not pass the real public-read eligibility layer"
    )

    const listProbe = await page.evaluate(async () => {
      const response = await fetch(
        "/api/v1/services?locale=en&mode=newest&limit=24",
        { headers: { Accept: "application/json" } }
      )
      return { status: response.status, body: await response.text() }
    })
    assert(
      listProbe.status === 200,
      `Public list proof failed: ${JSON.stringify(listProbe)}`
    )
    assert(
      !listProbe.body.includes(MEDIA_A_UPLOAD_ID) &&
        !listProbe.body.includes(mediaA.referenceId) &&
        !listProbe.body.includes(mediaA.objectReads[0]!.objectKey),
      "Public list DTO leaked an internal media identity"
    )

    await page.goto(`${origin}/en/services`, { waitUntil: "domcontentloaded" })
    await page.getByRole("heading", { name: PUBLISHED_TITLE }).waitFor()
    assert(
      (await page.locator('[data-zero-media=""]').count()) === 0,
      "Governed-media public card fell back to zero media"
    )
    assert(
      (await page.getByRole("searchbox").count()) === 0,
      "Unsupported Service full-text search was rendered"
    )
    const thumbnailUrl = await verifyRenderedGovernedMedia(
      page,
      origin,
      mediaA.body,
      "thumbnail",
      "Public browse"
    )
    receipt.media.thumbnailUrl = thumbnailUrl
    receipt.transitions.push("public-browse-visible")

    await page.goto(`${origin}/en/services/${SERVICE_ID}`, {
      waitUntil: "domcontentloaded",
    })
    await page
      .getByRole("heading", { level: 1, name: PUBLISHED_TITLE })
      .waitFor()
    assert(
      (await page
        .getByText("استوديو جدة | Jeddah Studio", { exact: true })
        .count()) > 0,
      "Provider-authored display label is missing"
    )
    const previewUrl = await verifyRenderedGovernedMedia(
      page,
      origin,
      mediaA.body,
      "preview",
      "Public detail"
    )
    receipt.media.previewUrl = previewUrl
    const mediaRef = new URL(`${origin}${previewUrl}`).pathname.split("/").at(-1)
    assert(mediaRef, "Public media reference was not present in the route")
    const wrongServiceResponse = await page.request.get(
      `${origin}/api/v1/services/99999999-9999-4999-8999-999999999999/media/${mediaRef}?variant=preview`
    )
    const wrongRefResponse = await page.request.get(
      `${origin}/api/v1/services/${SERVICE_ID}/media/${"B".repeat(43)}?variant=preview`
    )
    assert(
      wrongServiceResponse.status() === 404 && wrongRefResponse.status() === 404,
      "Public media IDOR probes did not fail as generic 404"
    )
    receipt.routeStatuses.mediaIdor = [
      wrongServiceResponse.status(),
      wrongRefResponse.status(),
    ]
    await verifyPublicMediaAuthorityMutationMatrix(
      page,
      client,
      db,
      origin,
      previewUrl,
      mediaRef
    )
    receipt.media.authorityMutationCases = 20
    receipt.transitions.push("public-detail-visible")

    await page.goto(`${origin}/ar/services/${SERVICE_ID}`, {
      waitUntil: "domcontentloaded",
    })
    await page
      .getByRole("heading", { level: 1, name: PUBLISHED_TITLE })
      .waitFor()
    assert(
      (await page.locator("html").getAttribute("dir")) === "rtl",
      "Arabic detail is not RTL"
    )
    receipt.accessibility.push(
      "en-ltr",
      "ar-rtl",
      "provider-copy-not-translated"
    )

    await captureMatrix(page, origin, outputRoot, receipt)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(
      `${origin}/ar/dashboard/services/provider/gigs/${SERVICE_ID}`,
      { waitUntil: "domcontentloaded" }
    )
    await page.getByRole("button", { name: "إيقاف مؤقت" }).click()
    await confirmDialog(page, /إيقاف.*مؤقت/u)
    const pauseStatus = await waitForResponse(page, "/commands/pause", () =>
      page
        .getByRole("alertdialog")
        .getByRole("button", { name: "تأكيد" })
        .click()
    )
    assert(pauseStatus === 200, `Pause command returned ${pauseStatus}`)
    receipt.routeStatuses.pause = [pauseStatus]
    receipt.transitions.push("paused")

    const pausedResponse = await page.request.get(
      `${origin}/en/services/${SERVICE_ID}`
    )
    assert(
      pausedResponse.status() === 404,
      "Paused public detail did not become 404"
    )
    assert(
      !(await pausedResponse.text()).includes(PUBLISHED_TITLE),
      "Paused detail leaked content"
    )
    receipt.routeStatuses.pausedPublicDetail = [pausedResponse.status()]
    const pausedMediaResponse = await page.request.get(`${origin}${previewUrl}`)
    assert(
      pausedMediaResponse.status() === 404,
      "Paused Service continued to deliver prior media"
    )
    receipt.routeStatuses.pausedMedia = [pausedMediaResponse.status()]
    const pausedBrowseResponse = await page.goto(`${origin}/en/services`, {
      waitUntil: "domcontentloaded",
    })
    assert(pausedBrowseResponse?.status() === 200, "Paused browse failed")
    assert(
      (await page.getByText(PUBLISHED_TITLE, { exact: true }).count()) === 0,
      "Paused service remained in browse"
    )
    receipt.routeStatuses.pausedPublicBrowse = [
      pausedBrowseResponse?.status() ?? 0,
    ]

    await page.goto(editorUrl, { waitUntil: "domcontentloaded" })
    await page.getByRole("button", { name: "Resume" }).click()
    await confirmDialog(page, /Resume this service/iu)
    const resumeStatus = await waitForResponse(page, "/commands/resume", () =>
      page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm" })
        .click()
    )
    assert(resumeStatus === 200, `Resume command returned ${resumeStatus}`)
    receipt.routeStatuses.resume = [resumeStatus]
    receipt.transitions.push("resumed")
    const resumedResponse = await page.goto(
      `${origin}/en/services/${SERVICE_ID}`,
      {
        waitUntil: "domcontentloaded",
      }
    )
    assert(
      resumedResponse?.status() === 200,
      "Resumed public detail did not return"
    )
    await page
      .getByRole("heading", { level: 1, name: PUBLISHED_TITLE })
      .waitFor()
    const resumedMediaUrl = await verifyRenderedGovernedMedia(
      page,
      origin,
      mediaA.body,
      "preview",
      "Resumed public detail"
    )
    assert(resumedMediaUrl === previewUrl, "Resume changed immutable media identity")

    await page.goto(editorUrl, { waitUntil: "domcontentloaded" })
    await page.getByRole("button", { name: "Start replacement" }).click()
    await confirmDialog(page, /Start a replacement draft/iu)
    const replacementStatus = await waitForResponse(
      page,
      "/commands/start-replacement",
      () =>
        page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Confirm" })
          .click()
    )
    assert(
      replacementStatus === 201,
      `Start replacement returned ${replacementStatus}`
    )
    receipt.routeStatuses.startReplacement = [replacementStatus]
    await page.getByRole("button", { name: "Overview" }).click()
    await page.locator("#service-title").fill(REPLACEMENT_TITLE)
    const replacementPatchStatus = await waitForResponse(
      page,
      `/api/v1/account/services/${SERVICE_ID}`,
      () => page.getByRole("button", { name: "Save & continue" }).click()
    )
    assert(replacementPatchStatus === 200, "Replacement draft edit failed")
    receipt.routeStatuses.privateDraftPatch.push(replacementPatchStatus)
    await replaceCurrentDraftMedia(client, db, MEDIA_B_UPLOAD_ID)
    receipt.transitions.push("replacement-private-edit")

    await page.goto(`${origin}/ar/services/${SERVICE_ID}`, {
      waitUntil: "domcontentloaded",
    })
    await page
      .getByRole("heading", { level: 1, name: PUBLISHED_TITLE })
      .waitFor()
    assert(
      (await page.getByText(REPLACEMENT_TITLE, { exact: true }).count()) === 0,
      "Private replacement leaked into public detail"
    )
    const replacementPublicMediaUrl = await verifyRenderedGovernedMedia(
      page,
      origin,
      mediaA.body,
      "preview",
      "Replacement non-leakage detail"
    )
    assert(
      replacementPublicMediaUrl === previewUrl,
      "Replacement draft changed current publication media"
    )
    const replacementDto = await page.request.get(
      `${origin}/api/v1/services/${SERVICE_ID}?locale=en`
    )
    const replacementDtoText = await replacementDto.text()
    assert(
      replacementDto.status() === 200 &&
        !replacementDtoText.includes(MEDIA_B_UPLOAD_ID) &&
        !replacementDtoText.includes(mediaB.referenceId) &&
        !mediaB.objectReads.some((object) =>
          replacementDtoText.includes(object.objectKey)
        ) &&
        !replacementDtoText.includes("Red governed media proof"),
      "Replacement media B leaked through the current publication DTO"
    )
    receipt.transitions.push("replacement-nonleakage")

    await page.goto(editorUrl, { waitUntil: "domcontentloaded" })
    await page.getByRole("button", { name: "Archive" }).click()
    await confirmDialog(page, /Archive this service/iu)
    const archiveStatus = await waitForResponse(page, "/commands/archive", () =>
      page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm" })
        .click()
    )
    assert(archiveStatus === 200, `Archive command returned ${archiveStatus}`)
    receipt.routeStatuses.archive = [archiveStatus]
    receipt.transitions.push("archived")

    const archivedResponse = await page.request.get(
      `${origin}/en/services/${SERVICE_ID}`
    )
    assert(
      archivedResponse.status() === 404,
      "Archived public detail did not become terminal 404"
    )
    assert(
      !(await archivedResponse.text()).includes(PUBLISHED_TITLE),
      "Archived detail leaked content"
    )
    receipt.routeStatuses.archivedPublicDetail = [archivedResponse.status()]
    const archivedMediaResponse = await page.request.get(`${origin}${previewUrl}`)
    assert(
      archivedMediaResponse.status() === 404,
      "Archived Service continued to deliver prior media"
    )
    receipt.routeStatuses.archivedMedia = [archivedMediaResponse.status()]

    await page.goto(`${origin}/en/services`, { waitUntil: "domcontentloaded" })
    assert(
      (await page.getByText(PUBLISHED_TITLE, { exact: true }).count()) === 0,
      "Archived service remained in browse"
    )
    await page.keyboard.press("Tab")
    const focusVisible = await page.evaluate(
      () => document.activeElement !== document.body
    )
    assert(focusVisible, "Keyboard focus did not advance")
    receipt.accessibility.push(
      "alertdialog-focus-contained",
      "semantic-h1",
      "labelled-title-input",
      "keyboard-tab-focus",
      "reduced-motion-context",
      "no-horizontal-overflow"
    )
    await context.close()
  } finally {
    if (browser) {
      await Promise.race([
        browser.close(),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ])
    }
  }
}

async function main(): Promise<void> {
  // Port 3000 is the repository's explicit local request-security authority.
  // The earlier Composer server is stopped before this proof process starts.
  const appPort = 3000
  configureTestProcess(appPort)
  const outputRoot = path.join(PROJECT_ROOT, "tmp", "t2b9-browser-proof-final")
  assert(
    outputRoot === path.join(PROJECT_ROOT, "tmp", "t2b9-browser-proof-final"),
    "Refusing to replace an unexpected proof output directory"
  )
  rmSync(outputRoot, { recursive: true, force: true })
  mkdirSync(outputRoot, { recursive: true })
  const receipt: Receipt = {
    database: "jnbk_v2_test",
    replicaSet: "rs0",
    atlasConnections: 0,
    routeStatuses: {},
    screenshots: [],
    consoleErrors: [],
    consoleWarnings: [],
    externalRequests: [],
    transitions: [],
    auditActions: [],
    accessibility: [],
    media: {},
  }

  let mongo: Awaited<ReturnType<typeof startDisposableMongo>> | undefined
  let nextServer: Awaited<ReturnType<typeof startNextServer>> | undefined
  try {
    mongo = await startDisposableMongo()
    ;(
      globalThis as typeof globalThis & { __t2b9ProofClient?: MongoClient }
    ).__t2b9ProofClient = mongo.client
    const seed = await seedDatabase(mongo.db)
    nextServer = await startNextServer(appPort, seed.media)
    const origin = `http://localhost:${appPort}`
    await runBrowserProof(
      origin,
      seed.cookie,
      mongo.client,
      mongo.db,
      outputRoot,
      receipt,
      seed.media
    )

    const head = await mongo.db
      .collection<ProofDocument>("services")
      .findOne({ _id: SERVICE_ID })
    assert(head?.visibilityState === "ARCHIVED", "Final head is not archived")
    assert(head?.draftState === "ARCHIVED", "Final draft state is not archived")
    const finalContent = head?.content as
      | { title?: unknown; mediaUploadIds?: unknown }
      | undefined
    assert(
      finalContent?.title === REPLACEMENT_TITLE,
      "Private replacement was not persisted"
    )
    assert(
      Array.isArray(finalContent?.mediaUploadIds) &&
        finalContent.mediaUploadIds.length === 1 &&
        finalContent.mediaUploadIds[0] === MEDIA_B_UPLOAD_ID,
      "Private replacement media B was not persisted"
    )
    const publication = await mongo.db
      .collection<ProofDocument>("service_publications")
      .findOne({ serviceId: SERVICE_ID })
    const publicationSnapshot = publication?.snapshot as
      {
        snapshot?: {
          content?: { title?: unknown; mediaUploadIds?: unknown }
          orderedMedia?: unknown[]
        }
      }
      | undefined
    assert(
      publicationSnapshot?.snapshot?.content?.title === PUBLISHED_TITLE,
      "Immutable publication changed"
    )
    assert(
      Array.isArray(publicationSnapshot?.snapshot?.content?.mediaUploadIds) &&
        publicationSnapshot.snapshot.content.mediaUploadIds[0] ===
          MEDIA_A_UPLOAD_ID &&
        publicationSnapshot.snapshot.orderedMedia?.length === 1,
      "Immutable publication media A changed"
    )
    const audits = await mongo.db
      .collection<ProofDocument>("audit_events")
      .find({ targetId: SERVICE_ID })
      .project({ actionCode: 1, _id: 0 })
      .toArray()
    receipt.auditActions = audits
      .map((audit) => String(audit.actionCode))
      .sort()
    for (const required of [
      "service_gig.draft.updated",
      "service_gig.publication.requested",
      "service_gig.publication.activated",
      "service_gig.publication.paused",
      "service_gig.publication.resumed",
      "service_gig.replacement.started",
      "service_gig.archived",
    ]) {
      assert(
        receipt.auditActions.includes(required),
        `Missing audit action ${required}`
      )
    }
    assert(
      receipt.externalRequests.length === 0,
      "External browser requests were observed"
    )
    assert(
      receipt.consoleErrors.length === 0,
      "Browser console errors were observed"
    )
    assert(
      receipt.consoleWarnings.length === 1 &&
        receipt.consoleWarnings[0] === PRE_EXISTING_BASE_UI_WARNING,
      "Browser console warnings differ from the qualified pre-existing warning"
    )
    process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`)
  } finally {
    await nextServer?.close()
    if (mongo) {
      await mongo.db.dropDatabase().catch(() => undefined)
      await mongo.client.close().catch(() => undefined)
      mongo.process.kill("SIGTERM")
      await Promise.race([
        once(mongo.process, "exit"),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ])
      if (mongo.process.exitCode === null) mongo.process.kill("SIGKILL")
      const resolvedRoot = path.resolve(mongo.root)
      const resolvedTemp = path.resolve(tmpdir())
      assert(
        resolvedRoot.startsWith(
          `${resolvedTemp}${path.sep}jnbk-t2b9-browser-proof-`
        ),
        "Refusing to remove an unexpected proof directory"
      )
      rmSync(resolvedRoot, { recursive: true, force: true })
    }
    const proofDistPath = path.resolve(PROJECT_ROOT, PROOF_DIST_DIR)
    assert(
      proofDistPath === path.join(PROJECT_ROOT, PROOF_DIST_DIR),
      "Refusing to remove an unexpected Next proof directory"
    )
    rmSync(proofDistPath, { recursive: true, force: true })
  }
}

try {
  await main()
  process.exit(0)
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.stack : String(error)}\n`
  )
  process.exit(1)
}
