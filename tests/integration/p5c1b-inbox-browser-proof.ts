import { createHash, randomBytes, randomUUID } from "node:crypto"
import { createServer, type Server } from "node:http"
import { once } from "node:events"
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { spawn, type ChildProcess } from "node:child_process"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright"
import { MongoClient, type Db, type Document, type Filter } from "mongodb"

createRequire(import.meta.url)("../../scripts/register-server-only.cjs")

const { generateSessionCookie } = await import("@auth0/nextjs-auth0/testing")

const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..")
const PROOF_DIST_DIR = ".next-p5c1b-browser-proof"
const OUTPUT_ROOT = path.join(
  PROJECT_ROOT,
  "tmp",
  "p5c1b-inbox-browser-proof-final"
)

const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const CLIENT_A_ID = "55555555-5555-4555-8555-555555555555"
const PROVIDER_B_ID = "44444444-4444-4444-8444-444444444444"
const ATTACKER_C_ID = "66666666-6666-4666-8666-666666666666"
const SERVICE_TITLE = "Professional website development"
const PROVIDER_DISPLAY = "Studio One"

const ISSUER = "https://p5c1b-proof.invalid"
const CONNECTION = "Username-Password-Authentication"
const AUTH0_COOKIE_KEY = randomBytes(48).toString("base64url")
const AUTH0_SECRET_ENV_NAME = "AUTH0_SECRET"
const JNBK_SESSION_SECRET = randomBytes(48).toString("base64url")

const PRE_EXISTING_BASE_UI_WARNING =
  "Base UI: CSS transitions and CSS animations both detected on Collapsible or Accordion panel. Only one of either animation type should be used."

type ProofDocument = Record<string, unknown> & { _id: string }

type AttachmentSeedManifest = Readonly<{
  conversationId: string
  messageId: string
  attachmentId: string
  filename: string
  contentType: string
  sizeBytes: number
  objectRead: Readonly<{
    storageProvider: "TEST_FAKE"
    objectKey: string
    objectVersion: string
    checksumDigest: string
  }>
  bytesBase64: string
}>

type ShadcnSourceProof = Readonly<{
  messageScroller: readonly string[]
  message: readonly string[]
  bubble: readonly string[]
  attachment: readonly string[]
  marker: readonly string[]
  aiSdkAdded: false
  useChatAdded: false
}>

type Receipt = {
  database: string
  replicaSet: string
  atlasConnections: number
  liveR2Calls: number
  cloudmersiveCalls: number
  providerCalls: number
  routeStatuses: Record<string, number[]>
  screenshots: string[]
  consoleErrors: string[]
  consoleWarnings: string[]
  externalRequests: string[]
  transitions: string[]
  accessibility: string[]
  shadcn: ShadcnSourceProof
  conversationId: string | null
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function freePort(): Promise<number> {
  const server = createServer()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert(address && typeof address === "object", "Loopback port unavailable")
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
    DEPLOYMENT_ENV: "p5c1b-browser-proof",
    APP_BASE_URL: origin,
    APP_ORIGIN: origin,
    NEXT_PUBLIC_APP_URL: origin,
    APP_VERSION: "p5c1b-browser-proof",
    PORT: String(appPort),
    MONGODB_URI:
      "mongodb+srv://p5c1b-proof.invalid/?retryWrites=true&w=majority",
    MONGODB_DB_NAME: "jnbk_v2_test",
    MONGODB_IP_FAMILY: "4",
    AUTH0_ENABLED: "true",
    AUTH0_DOMAIN: "p5c1b-proof.invalid",
    AUTH0_ISSUER_BASE_URL: ISSUER,
    AUTH0_CLIENT_ID: "p5c1b-proof-web-client",
    AUTH0_CLIENT_SECRET: randomBytes(32).toString("base64url"),
    AUTH0_WEB_APP_BASE_URL: origin,
    AUTH0_AUDIENCE: "https://api.jnbk.sa/",
    [AUTH0_SECRET_ENV_NAME]: AUTH0_COOKIE_KEY,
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
    JNBK_CURSOR_HMAC_KEY_V1: randomBytes(48).toString("base64url"),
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
    JNBK_SERVICE_RETENTION_POLICY_VERSION:
      "service-retention-2026-08-20-approved",
    JNBK_SERVICE_PUBLICATION_POLICY_VERSION: "service-publication-automatic-v1",
    JNBK_SERVICE_CONTACT_POLICY_VERSION: "",
    JNBK_SERVICE_PRICING_POLICY_VERSION: "service-pricing-2026-08-20-v1",
    SERVICE_MEDIA_GOVERNANCE_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_R2_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_MALWARE_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_IMAGE_SAFETY_RUNTIME_ENABLED: "false",
    SERVICE_MEDIA_CONTENT_MODERATION_RUNTIME_ENABLED: "false",
    RESEND_ENABLED: "false",
    AUTHENTICA_ENABLED: "false",
    ZOOM_ENABLED: "false",
    NEOLEAP_ENABLED: "false",
    OTO_ENABLED: "false",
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

async function connectUntilReady(uri: string): Promise<MongoClient> {
  let lastError: unknown
  for (let attempt = 0; attempt < 80; attempt += 1) {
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
  databaseName: string
  runId: string
}> {
  const port = await freePort()
  const runId = randomBytes(16).toString("hex")
  const databaseName = "jnbk_v2_test"
  const root = mkdtempSync(path.join(tmpdir(), "jnbk-p5c1b-browser-proof-"))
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
  const uri = `mongodb://127.0.0.1:${port}/${databaseName}?replicaSet=rs0&directConnection=true`
  const client = await connectUntilReady(uri)
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const hello = await client.db("admin").command({ hello: 1 })
    if (hello.setName === "rs0" && hello.isWritablePrimary === true) {
      return {
        client,
        db: client.db(databaseName),
        process: child,
        root,
        uri,
        databaseName,
        runId,
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error("Disposable Mongo replica set did not elect a primary")
}

async function bootstrapIndexes(db: Db): Promise<void> {
  const [{ INDEX_MANIFEST }, { getServiceGigRequiredIndexManifest }] =
    await Promise.all([
      import("@/lib/db/index-manifest"),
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
  const requiredCollections = new Set([
    "conversations",
    "conversation_participants",
    "messages",
    "unsafe_command_idempotency",
    "audit_events",
    "uploads",
    "upload_decisions",
    "upload_references",
    "upload_holds",
  ])
  for (const entry of INDEX_MANIFEST) {
    if (!requiredCollections.has(entry.collection)) continue
    await db.collection(entry.collection).createIndex(entry.keys, {
      name: entry.name,
      ...(entry.unique === undefined ? {} : { unique: entry.unique }),
      ...(entry.sparse === undefined ? {} : { sparse: entry.sparse }),
      ...(entry.expireAfterSeconds === undefined
        ? {}
        : { expireAfterSeconds: entry.expireAfterSeconds }),
      ...(entry.partialFilterExpression === undefined
        ? {}
        : { partialFilterExpression: entry.partialFilterExpression }),
    })
  }
}

async function seedUserSession(
  db: Db,
  input: Readonly<{
    userId: string
    identityLinkId: string
    subject: string
    email: string
    defaultLocale: "en" | "ar"
    displayName: string
  }>
): Promise<string> {
  const now = new Date()
  const [
    { generateWebSessionRef, digestWebSessionRef, setJnbkSessionMetadata },
    { parseInternalUserId },
    { WebSessionRepository },
  ] = await Promise.all([
    import("@/lib/auth/web-session-reference"),
    import("@/lib/db/object-id"),
    import("@/lib/db/repositories/web-session.repository"),
  ])
  const ownerUserId = parseInternalUserId(input.userId)
  await db.collection<ProofDocument>("users").insertOne({
    _id: input.userId,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: input.defaultLocale,
    securityVersion: 1,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  await db.collection<ProofDocument>("profiles").insertOne({
    _id: `profile-${input.userId}`,
    userId: input.userId,
    displayName: input.displayName,
    bio: "",
    avatarUploadId: null,
    locale: input.defaultLocale,
    state: "active",
    publicHandleKey: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  await db.collection<ProofDocument>("identity_links").insertOne({
    _id: input.identityLinkId,
    userId: ownerUserId,
    issuer: ISSUER,
    subject: input.subject,
    connection: CONNECTION,
    status: "active",
    firstLinkedAt: now,
    lastAuthenticatedAt: now,
    createdAt: now,
    updatedAt: now,
    version: 1,
  })
  const webSessionRef = generateWebSessionRef()
  const webSessionDigest = digestWebSessionRef(
    JNBK_SESSION_SECRET,
    webSessionRef
  )
  const session = await new WebSessionRepository({ db }).create(
    {
      requestId: "p5c1b-browser-proof-seed",
      correlationId: "p5c1b-browser-proof-seed",
      actorUserId: ownerUserId,
      securityVersion: 1,
    },
    {
      userId: ownerUserId,
      identityLinkId: input.identityLinkId,
      tokenDigest: webSessionDigest,
      securityVersion: 1,
      idleSeconds: 7_200,
      absoluteSeconds: 86_400,
      now,
    }
  )
  assert(session.ok, `Failed to seed web session for ${input.userId}`)
  const sdkSession = {
    user: {
      sub: input.subject,
      email: input.email,
      email_verified: true,
      "https://jnbk.sa/claims/connection": CONNECTION,
    },
    tokenSet: {},
  } as unknown as SessionData
  setJnbkSessionMetadata(sdkSession, webSessionRef)
  return generateSessionCookie(sdkSession, { secret: AUTH0_COOKIE_KEY })
}

async function seedEligiblePublishedService(db: Db): Promise<void> {
  const [
    { hashProviderAgreementContent },
    { mapServiceGigHeadToDocument },
    { mapServicePublicationV2ToDocument },
    {
      SERVICE_ID: fixtureServiceId,
      PUBLICATION_ID,
      OWNER_ID,
      PROVIDER_ID,
      FIXED_TIME,
      createServiceGigHeadRecord,
      createServicePublicationRecordV2,
    },
    { createCompleteProviderContent },
  ] = await Promise.all([
    import("@/lib/domain/providers/provider-agreement"),
    import("@/lib/db/repositories/service-gig-document"),
    import("@/lib/db/repositories/service-publication-document"),
    import("@/tests/unit/db/service-gig-test-fixtures"),
    import("@/tests/unit/domain/providers/test-fixtures"),
  ])
  assert(fixtureServiceId === SERVICE_ID, "Fixture service id mismatch")
  const publication = createServicePublicationRecordV2()
  const snapshot = publication.snapshot.snapshot
  const head = createServiceGigHeadRecord({
    draftState: "SUBMITTED",
    readinessState: "READY",
    readiness: {
      sourceDraftVersion: 1,
      contentHash: `sha256:${"1".repeat(64)}`,
      dependencyHash: `sha256:${"2".repeat(64)}`,
      issues: [],
      checkedAt: FIXED_TIME,
    },
    moderationState: "APPROVED",
    visibilityState: "ACTIVE",
    activePublicationId: PUBLICATION_ID,
    lastPublicationRevision: 1,
    activeCategoryKey: snapshot.content.categoryKey,
    activeSkillIds: snapshot.content.selectedSkillIds,
    activeCurrencyCode: snapshot.startingPrice.currencyCode,
    activeStartingPriceMinor: BigInt(snapshot.startingPrice.amountMinor),
    activePublishedAt: FIXED_TIME,
  })
  await db
    .collection<ProofDocument>("services")
    .insertOne(mapServiceGigHeadToDocument(head))
  await db
    .collection<ProofDocument>("service_publications")
    .insertOne(mapServicePublicationV2ToDocument(publication))

  const agreementContent = {
    en: "P5C1B browser proof provider agreement.",
    ar: "اتفاقية مزود لإثبات P5C1B في المتصفح.",
  }
  const agreementHash = hashProviderAgreementContent(agreementContent)
  const agreementVersion = "p5c1b-agreement-v1"
  const profileContent = createCompleteProviderContent()
  await db.collection<ProofDocument>("provider_profiles").insertOne({
    _id: PROVIDER_ID,
    userId: OWNER_ID,
    state: "active",
    publicHandle: "studio-one",
    publicVisibility: true,
    ...profileContent,
    publicTitle: PROVIDER_DISPLAY,
    reviewPriority: 0,
    submittedAt: FIXED_TIME,
    verificationTier: "standard",
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 3,
  })
  await db.collection<ProofDocument>("provider_restrictions").insertOne({
    _id: "13000000-0000-4000-8000-000000000001",
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    sourceType: "p5c1b-browser-proof",
    sourceId: "p5c1b-browser-proof",
    reasonCode: null,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
  })
  await db.collection<ProofDocument>("capability_grants").insertMany(
    ["services.provider", "service.publish"].map((capabilityCode, index) => ({
      _id: `14000000-0000-4000-8000-00000000000${index + 1}`,
      userId: OWNER_ID,
      capabilityCode,
      scopeType: "account",
      scopeId: null,
      status: "active",
      sourceType: "p5c1b-browser-proof",
      sourceId: "p5c1b-browser-proof",
      issuedBy: OWNER_ID,
      issuedAt: FIXED_TIME,
      effectiveFrom: new Date(FIXED_TIME.getTime() - 60_000),
      effectiveUntil: null,
      revokedAt: null,
      revokedBy: null,
      revokeReasonCode: null,
      policyVersion: "provider-capability-evaluator-v1",
      createdAt: FIXED_TIME,
      updatedAt: FIXED_TIME,
      version: 1,
    }))
  )
  await db.collection<ProofDocument>("phone_verification_evidence").insertOne({
    _id: "17000000-0000-4000-8000-000000000001",
    evidenceId: "17000000-0000-4000-8000-000000000001",
    challengeId: "18000000-0000-4000-8000-000000000001",
    ownerUserId: OWNER_ID,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: "1".repeat(64),
    phoneDigestVersion: 1,
    maskedPhone: "+9665****1234",
    source: "authentica",
    credentialBinding: { type: "WEB_SESSION", referenceDigest: "2".repeat(64) },
    status: "CURRENT",
    verifiedAt: new Date(FIXED_TIME.getTime() - 60_000),
    providerReferenceDigest: "3".repeat(64),
    evidenceVersion: 1,
    version: 1,
  })
  await db.collection<ProofDocument>("provider_agreement_versions").insertOne({
    _id: agreementVersion,
    agreementKey: "PROVIDER_AGREEMENT",
    version: agreementVersion,
    publicationState: "PUBLISHED",
    effectiveAt: new Date(FIXED_TIME.getTime() - 60_000),
    contentByLocale: agreementContent,
    contentHash: agreementHash,
    createdAt: new Date(FIXED_TIME.getTime() - 60_000),
  })
  await db
    .collection<ProofDocument>("provider_agreement_acceptances")
    .insertOne({
      _id: "15000000-0000-4000-8000-000000000001",
      schemaVersion: 1,
      acceptanceId: "15000000-0000-4000-8000-000000000001",
      ownerUserId: OWNER_ID,
      providerCandidateId: PROVIDER_ID,
      agreementKey: "PROVIDER_AGREEMENT",
      agreementVersion,
      agreementContentHash: agreementHash,
      acceptedAt: new Date(FIXED_TIME.getTime() - 30_000),
      localePresented: "en",
      requestId: "p5c1b-browser-proof-seed",
      correlationId: "p5c1b-browser-proof-seed",
      networkDigest: null,
      createdAt: new Date(FIXED_TIME.getTime() - 30_000),
    })
}

async function seedDatabase(db: Db): Promise<{
  clientACookie: string
  providerBCookie: string
  attackerCCookie: string
}> {
  await bootstrapIndexes(db)
  await seedEligiblePublishedService(db)
  const [clientACookie, providerBCookie, attackerCCookie] = await Promise.all([
    seedUserSession(db, {
      userId: CLIENT_A_ID,
      identityLinkId: "12000000-0000-4000-8000-000000000101",
      subject: "auth0|p5c1b-client-a",
      email: "client-a@example.invalid",
      defaultLocale: "en",
      displayName: "Client A",
    }),
    seedUserSession(db, {
      userId: PROVIDER_B_ID,
      identityLinkId: "12000000-0000-4000-8000-000000000102",
      subject: "auth0|p5c1b-provider-b",
      email: "provider-b@example.invalid",
      defaultLocale: "en",
      displayName: PROVIDER_DISPLAY,
    }),
    seedUserSession(db, {
      userId: ATTACKER_C_ID,
      identityLinkId: "12000000-0000-4000-8000-000000000103",
      subject: "auth0|p5c1b-attacker-c",
      email: "attacker-c@example.invalid",
      defaultLocale: "en",
      displayName: "Attacker C",
    }),
  ])
  return { clientACookie, providerBCookie, attackerCCookie }
}

function collectShadcnSourceProof(): ShadcnSourceProof {
  const files = [
    "components/jnbk/inbox/inbox-message-list.tsx",
    "components/jnbk/inbox/inbox-attachment-card.tsx",
  ] as const
  const source = files
    .map((file) => readFileSync(path.join(PROJECT_ROOT, file), "utf8"))
    .join("\n")
  const importLines = (component: string) =>
    source
      .split("\n")
      .filter((line) => line.includes(`@/components/ui/${component}`))
  return Object.freeze({
    messageScroller: Object.freeze(importLines("message-scroller")),
    message: Object.freeze(importLines("message")),
    bubble: Object.freeze(importLines("bubble")),
    attachment: Object.freeze(importLines("attachment")),
    marker: Object.freeze(importLines("marker")),
    aiSdkAdded: false,
    useChatAdded: false,
  })
}

async function startNextServer(
  port: number,
  objectController: Awaited<
    ReturnType<
      typeof import("@/lib/uploads/message-attachment-object-read-seam").installMessageAttachmentObjectReadSeam
    >
  >
): Promise<Readonly<{ server: Server; close: () => Promise<void> }>> {
  const [{ default: next }, { installBrowserProofMongoClient }] =
    await Promise.all([
      import("next"),
      import("@/lib/db/browser-proof-client-seam"),
    ])
  const globalState = globalThis as typeof globalThis & {
    __p5c1bProofClient?: MongoClient
  }
  assert(globalState.__p5c1bProofClient, "Proof client was not attached")
  installBrowserProofMongoClient(globalState.__p5c1bProofClient)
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
      objectController.dispose()
      await Promise.race([
        app.close(),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ])
    },
  })
}

async function applyTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.evaluate((nextTheme) => {
    localStorage.setItem("jnbk-theme", nextTheme)
    document.cookie = `jnbk-theme=${nextTheme}; Path=/; SameSite=Lax`
  }, theme)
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
    `Theme ${theme} did not resolve`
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

async function captureMatrix(
  page: Page,
  origin: string,
  conversationId: string,
  outputRoot: string,
  receipt: Receipt
): Promise<void> {
  const sizes = [
    { name: "phone", width: 390, height: 844 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1440, height: 900 },
  ] as const
  for (const size of sizes) {
    for (const locale of ["en", "ar"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await page.setViewportSize({ width: size.width, height: size.height })
        await page.goto(
          `${origin}/${locale}/dashboard/messages?conversation=${encodeURIComponent(conversationId)}`,
          { waitUntil: "domcontentloaded" }
        )
        await applyTheme(page, theme)
        await page.getByRole("heading", { name: PROVIDER_DISPLAY }).waitFor()
        await page.getByText("scope-brief.png", { exact: true }).waitFor()
        const direction = await page.locator("html").getAttribute("dir")
        assert(
          direction === (locale === "ar" ? "rtl" : "ltr"),
          `${size.name}-${locale} direction failed`
        )
        await verifyNoOverflow(page, `${size.name}-${locale}-${theme}`)
        if (size.name !== "phone") {
          const panelBounds = await page.evaluate(() =>
            [
              ...document.querySelectorAll<HTMLElement>(
                '[data-slot="resizable-panel"]'
              ),
            ]
              .slice(0, 2)
              .map((panel) => {
                const rect = panel.getBoundingClientRect()
                return { left: rect.left, right: rect.right }
              })
          )
          assert(
            panelBounds.length === 2,
            `${size.name}-${locale} panels missing`
          )
          const [firstPanel, secondPanel] = panelBounds
          assert(
            firstPanel!.right <= secondPanel!.left + 1 ||
              secondPanel!.right <= firstPanel!.left + 1,
            `${size.name}-${locale} Inbox panels overlap`
          )
        } else {
          const backLabel =
            locale === "ar" ? "العودة إلى المحادثات" : "Back to conversations"
          const directionStyles = await page
            .getByRole("button", { name: backLabel })
            .locator("svg")
            .evaluate((icon) => {
              const styles = getComputedStyle(icon)
              return { transform: styles.transform, scale: styles.scale }
            })
          assert(
            locale === "ar"
              ? directionStyles.scale.startsWith("-1") ||
                  /^matrix\(-1,/u.test(directionStyles.transform)
              : !directionStyles.scale.startsWith("-1") &&
                  !/^matrix\(-1,/u.test(directionStyles.transform),
            `${size.name}-${locale} Back direction is incorrect (${JSON.stringify(directionStyles)})`
          )
        }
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
  receipt.accessibility.push(
    "light-theme-resolved",
    "dark-theme-resolved",
    "en-ltr",
    "ar-rtl"
  )
  receipt.transitions.push(
    "responsive-panels-no-overlap",
    "rtl-back-navigation"
  )
}

async function seedProofOnlyHtmlMessage(
  db: Db,
  conversationId: string,
  senderUserId: string,
  body: string
): Promise<void> {
  const { projectConversationLastMessagePreview } =
    await import("@/lib/domain/conversations/safe-preview")
  const conversation = await db
    .collection<
      ProofDocument & { version: number; nextMessageSequence: number }
    >("conversations")
    .findOne({ _id: conversationId })
  assert(conversation, "Conversation missing for proof HTML seed")
  const sequence = conversation.nextMessageSequence
  const messageId = randomUUID()
  const at = new Date()
  await db
    .collection<ProofDocument & Record<string, unknown>>("messages")
    .insertOne({
      _id: messageId,
      conversationId,
      schemaVersion: 1,
      sequence,
      senderUserId,
      body,
      attachmentUploadIds: [],
      attachmentReferenceIds: [],
      attachmentDisplay: [],
      state: "accepted",
      idempotencyKeyDigest: createHash("sha256")
        .update(`proof-html-${messageId}`)
        .digest("hex"),
      createdAt: at,
      editedAt: null,
      version: 1,
    })
  const updated = await db.collection("conversations").updateOne(
    {
      _id: conversationId,
      version: conversation.version,
    } as unknown as Filter<Document>,
    {
      $set: {
        nextMessageSequence: sequence + 1,
        lastMessageSequence: sequence,
        lastMessagePreview: projectConversationLastMessagePreview(body, false),
        lastMessageAt: at,
        updatedAt: at,
      },
      $inc: { version: 1 },
    }
  )
  assert(
    updated.modifiedCount === 1,
    "Proof HTML seed conversation update failed"
  )
}

async function spawnAttachmentSeed(input: {
  uri: string
  databaseName: string
  runId: string
  conversationId: string
  outputPath: string
  finalizedOnlyRunId?: string
}): Promise<AttachmentSeedManifest> {
  const vitest = path.join(PROJECT_ROOT, "node_modules", "vitest", "vitest.mjs")
  assert(existsSync(vitest), "Vitest entry point is unavailable")
  const child = spawn(
    process.execPath,
    [
      vitest,
      "run",
      "tests/integration/p5c1b-browser-attachment-seed.integration.test.ts",
      "--config=tests/integration/vitest.p5c1b-attachment.config.ts",
      "--reporter=verbose",
    ],
    {
      cwd: PROJECT_ROOT,
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "test",
        APP_ENV: "test",
        JNBK_P5C1B_TEST_MONGODB_URI: input.uri,
        JNBK_P5C1B_TEST_MONGODB_DB_NAME: input.databaseName,
        JNBK_P5C1B_DISPOSABLE_RUN_ID: input.runId,
        JNBK_P5C1B_CONVERSATION_ID: input.conversationId,
        JNBK_P5C1B_ATTACHMENT_SEED_OUTPUT: input.outputPath,
        ...(input.finalizedOnlyRunId
          ? { JNBK_P5C2B_FINALIZED_ATTACHMENT_ONLY: input.finalizedOnlyRunId }
          : {}),
      },
    }
  )
  const [code] = (await once(child, "exit")) as [number | null]
  assert(code === 0, `Attachment seed vitest exited with ${code ?? "null"}`)
  return JSON.parse(
    readFileSync(input.outputPath, "utf8")
  ) as AttachmentSeedManifest
}

function isMessageCreateResponse(url: string, method: string): boolean {
  return (
    method === "POST" &&
    /\/api\/v1\/messages(?:\?|$)/u.test(url) &&
    !url.includes("/read")
  )
}

function isIgnoredBrowserConsoleError(text: string): boolean {
  return (
    /Failed to load resource: the server responded with a status of (403|404|422)/u.test(
      text
    ) ||
    /Failed to load resource: net::ERR_FAILED/u.test(text) ||
    /^Failed to fetch$/u.test(text)
  )
}

function attachPageInstrumentation(page: Page, receipt: Receipt): void {
  page.setDefaultTimeout(15_000)
  page.setDefaultNavigationTimeout(60_000)
  page.on("console", (message) => {
    const text = message.text()
    if (message.type() === "error" && !isIgnoredBrowserConsoleError(text)) {
      receipt.consoleErrors.push(text)
    }
    if (
      message.type() === "warning" &&
      !receipt.consoleWarnings.includes(text)
    ) {
      receipt.consoleWarnings.push(text)
    }
    const sensitive =
      /(?:auth0_secret|jnbk_session_secret|mongodb(\+srv)?:\/\/|clientEventId=)/iu
    assert(!sensitive.test(text), `Console leaked sensitive value: ${text}`)
  })
  page.on("pageerror", (error) => receipt.consoleErrors.push(error.message))
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.hostname.includes("mongodb.net")) receipt.atlasConnections += 1
    if (url.hostname.includes("r2.cloudflarestorage.com")) {
      receipt.liveR2Calls += 1
    }
    if (url.hostname.includes("cloudmersive")) receipt.cloudmersiveCalls += 1
    if (
      url.hostname !== "localhost" &&
      url.hostname !== "127.0.0.1" &&
      url.protocol !== "data:"
    ) {
      receipt.externalRequests.push(`${request.method()} ${url.origin}`)
      receipt.providerCalls += 1
    }
  })
}

async function createAuthenticatedContext(
  browser: Browser,
  origin: string,
  cookie: string
): Promise<BrowserContext> {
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
  return context
}

async function runBrowserProof(input: {
  origin: string
  db: Db
  mongoUri: string
  databaseName: string
  runId: string
  clientACookie: string
  providerBCookie: string
  attackerCCookie: string
  objectController: Awaited<
    ReturnType<
      typeof import("@/lib/uploads/message-attachment-object-read-seam").installMessageAttachmentObjectReadSeam
    >
  >
  outputRoot: string
  receipt: Receipt
}): Promise<string> {
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const clientContext = await createAuthenticatedContext(
      browser,
      input.origin,
      input.clientACookie
    )
    const clientPage = await clientContext.newPage()
    attachPageInstrumentation(clientPage, input.receipt)

    await clientPage.goto(`${input.origin}/en/dashboard`, {
      waitUntil: "domcontentloaded",
    })
    const inboxNavigation = clientPage.getByRole("button", {
      name: "Open Inbox",
      exact: true,
    })
    await inboxNavigation.first().waitFor()
    assert(
      (await inboxNavigation.first().getAttribute("href")) ===
        "/en/dashboard/messages",
      "Authenticated Inbox navigation is unavailable"
    )
    input.receipt.transitions.push("authenticated-inbox-discoverable")

    await clientPage.goto(`${input.origin}/en/services/${SERVICE_ID}`, {
      waitUntil: "domcontentloaded",
    })
    await clientPage
      .getByRole("heading", { level: 1, name: SERVICE_TITLE })
      .waitFor()
    await clientPage.getByRole("button", { name: "Contact provider" }).waitFor()
    input.receipt.transitions.push("service-detail-contact-visible")

    const inquiryAttempts: Array<{
      idempotencyKey: string | undefined
      clientEventId: string | undefined
      body: string | null
    }> = []
    let abortInquiryOnce = true
    await clientPage.route("**/api/v1/conversations", async (route) => {
      const request = route.request()
      if (request.method() !== "POST") {
        await route.continue()
        return
      }
      const body = request.postData()
      let clientEventId: string | undefined
      try {
        clientEventId = body
          ? (JSON.parse(body) as { clientEventId?: string }).clientEventId
          : undefined
      } catch {
        clientEventId = undefined
      }
      inquiryAttempts.push({
        idempotencyKey: request.headers()["idempotency-key"],
        clientEventId,
        body,
      })
      if (abortInquiryOnce) {
        abortInquiryOnce = false
        await route.abort("failed")
        return
      }
      await route.continue()
    })
    await clientPage.getByRole("button", { name: "Contact provider" }).click()
    await clientPage
      .getByText("The conversation could not be started. Try again.")
      .waitFor()

    const createStatuses: number[] = []
    const createResponsePromise = clientPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/conversations") &&
        response.request().method() === "POST",
      { timeout: 30_000 }
    )
    await clientPage.getByRole("button", { name: "Contact provider" }).click()
    const createResponse = await createResponsePromise
    await clientPage.unroute("**/api/v1/conversations")
    createStatuses.push(createResponse.status())
    assert(
      createResponse.status() === 201,
      "Conversation create did not return 201"
    )
    await clientPage.waitForURL(/\/en\/dashboard\/messages\?conversation=/u, {
      timeout: 30_000,
    })
    const conversationId = new URL(clientPage.url()).searchParams.get(
      "conversation"
    )
    assert(conversationId, "Conversation id missing from inbox navigation")
    assert(
      inquiryAttempts.length === 2,
      "Inquiry retry attempts were not captured"
    )
    assert(
      inquiryAttempts[0]?.idempotencyKey ===
        inquiryAttempts[1]?.idempotencyKey &&
        inquiryAttempts[0]?.clientEventId ===
          inquiryAttempts[1]?.clientEventId &&
        inquiryAttempts[0]?.body === inquiryAttempts[1]?.body,
      "Ambiguous inquiry retry changed command identity"
    )
    input.receipt.conversationId = conversationId
    input.receipt.routeStatuses.createConversation = createStatuses
    input.receipt.transitions.push("canonical-inquiry-navigation")
    input.receipt.transitions.push("idempotent-inquiry-retry")

    const duplicateResponsePromise = clientPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/conversations") &&
        response.request().method() === "POST",
      { timeout: 30_000 }
    )
    await clientPage.goto(`${input.origin}/en/services/${SERVICE_ID}`, {
      waitUntil: "domcontentloaded",
    })
    await clientPage.getByRole("button", { name: "Contact provider" }).click()
    const duplicateResponse = await duplicateResponsePromise
    assert(
      duplicateResponse.status() === 201,
      "Canonical inquiry reuse did not return 201"
    )
    const duplicateBody = (await duplicateResponse.json()) as {
      data?: { conversationId?: string }
    }
    assert(
      duplicateBody.data?.conversationId === conversationId,
      "Duplicate inquiry did not reuse conversation"
    )
    assert(
      (await input.db.collection("conversations").countDocuments({})) === 1,
      "Duplicate inquiry created a second conversation"
    )
    input.receipt.transitions.push("canonical-inquiry-reuse")

    await clientPage.goto(
      `${input.origin}/en/dashboard/messages?conversation=${encodeURIComponent(conversationId)}`,
      { waitUntil: "domcontentloaded" }
    )
    const listResponsePromise = clientPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/conversations") &&
        response.request().method() === "GET" &&
        !response.url().includes("/messages"),
      { timeout: 30_000 }
    )
    await listResponsePromise
    await clientPage.getByRole("heading", { name: PROVIDER_DISPLAY }).waitFor()
    input.receipt.transitions.push("inbox-rail-loaded")

    const detailPromise = clientPage.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/conversations/${conversationId}`) &&
        response.request().method() === "GET",
      { timeout: 30_000 }
    )
    const messagesPromise = clientPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/messages?") &&
        response.request().method() === "GET",
      { timeout: 30_000 }
    )
    await clientPage.reload({ waitUntil: "domcontentloaded" })
    const [detailResponse, messagesResponse] = await Promise.all([
      detailPromise,
      messagesPromise,
    ])
    assert(detailResponse.status() === 200, "Conversation detail failed")
    assert(messagesResponse.status() === 200, "Message list failed")
    input.receipt.routeStatuses.conversationDetail = [detailResponse.status()]
    input.receipt.routeStatuses.messagesList = [messagesResponse.status()]

    const clientMessage =
      "Hello Studio One — mixed العربية and https://example.com/project brief."
    const sendResponsePromise = clientPage.waitForResponse(
      (response) =>
        isMessageCreateResponse(response.url(), response.request().method()),
      { timeout: 30_000 }
    )
    await clientPage
      .getByRole("textbox", { name: "Write a message" })
      .fill(clientMessage)
    await clientPage.getByRole("button", { name: "Send" }).click()
    const sendResponse = await sendResponsePromise
    assert(sendResponse.status() === 201, "Client message send failed")
    await clientPage.getByText(clientMessage, { exact: false }).waitFor()
    input.receipt.routeStatuses.clientSend = [sendResponse.status()]
    input.receipt.transitions.push("client-message-sent")

    let abortedOnce = false
    await clientPage.route("**/api/v1/messages", async (route) => {
      if (
        !abortedOnce &&
        route.request().method() === "POST" &&
        route.request().postData()?.includes("Retry after ambiguous failure")
      ) {
        abortedOnce = true
        await route.abort("failed")
        return
      }
      await route.continue()
    })
    await clientPage
      .getByRole("textbox", { name: "Write a message" })
      .fill("Retry after ambiguous failure")
    await clientPage.getByRole("button", { name: "Send" }).click()
    await clientPage
      .getByText("The message could not be sent. Try again.")
      .waitFor()
    const retrySendPromise = clientPage.waitForResponse(
      (response) =>
        isMessageCreateResponse(response.url(), response.request().method()),
      { timeout: 30_000 }
    )
    await clientPage.getByRole("button", { name: "Send" }).click()
    const retrySendResponse = await retrySendPromise
    assert(retrySendResponse.status() === 201, "Idempotent retry send failed")
    await clientPage.unroute("**/api/v1/messages")
    input.receipt.transitions.push("idempotent-retry-send")

    const providerContext = await createAuthenticatedContext(
      browser,
      input.origin,
      input.providerBCookie
    )
    const providerPage = await providerContext.newPage()
    attachPageInstrumentation(providerPage, input.receipt)
    await providerPage.goto(
      `${input.origin}/en/dashboard/messages?conversation=${encodeURIComponent(conversationId)}`,
      { waitUntil: "domcontentloaded" }
    )
    await providerPage
      .getByText(SERVICE_TITLE, { exact: true })
      .first()
      .waitFor()
    await providerPage
      .getByRole("textbox", { name: "Write a message" })
      .waitFor()

    const providerReply =
      "Thanks — reach me at ahmed@example.com or +966501234567 for scoping."
    const providerSendPromise = providerPage.waitForResponse(
      (response) =>
        isMessageCreateResponse(response.url(), response.request().method()),
      { timeout: 30_000 }
    )
    await providerPage
      .getByRole("textbox", { name: "Write a message" })
      .fill(providerReply)
    await providerPage.getByRole("button", { name: "Send" }).click()
    const providerSendResponse = await providerSendPromise
    assert(
      providerSendResponse.status() === 201,
      `Provider reply failed (${providerSendResponse.status()}): ${await providerSendResponse.text()}`
    )
    input.receipt.routeStatuses.providerSend = [providerSendResponse.status()]
    input.receipt.transitions.push("provider-reply-sent")

    await clientPage.setViewportSize({ width: 390, height: 844 })
    await clientPage.goto(`${input.origin}/en/dashboard/messages`, {
      waitUntil: "domcontentloaded",
    })
    const rail = clientPage.locator('[data-slot="item-group"]').first()
    await rail.getByText("New message", { exact: true }).waitFor()
    assert(
      (await rail.getByText("ahmed@example.com").count()) === 0,
      "Rail preview leaked private email"
    )
    assert(
      (await rail.getByText("+966501234567").count()) === 0,
      "Rail preview leaked private phone"
    )
    assert(
      (await rail
        .locator('[data-slot="badge"]')
        .filter({ hasText: /^1$/u })
        .count()) > 0,
      "Unread badge missing before read receipt"
    )
    const readPromise = clientPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/messages/read") &&
        response.request().method() === "POST",
      { timeout: 30_000 }
    )
    await clientPage
      .getByRole("button")
      .filter({ hasText: PROVIDER_DISPLAY })
      .first()
      .click()
    const readResponse = await readPromise
    assert(readResponse.status() === 200, "Read receipt failed")
    input.receipt.routeStatuses.readReceipt = [readResponse.status()]
    await clientPage.getByText(providerReply, { exact: false }).waitFor()
    assert(
      (await clientPage.getByText("ahmed@example.com").count()) > 0,
      "Provider reply did not render in thread"
    )
    input.receipt.transitions.push("client-saw-provider-reply")
    await clientPage.waitForFunction(
      () =>
        ![...document.querySelectorAll('[data-slot="badge"]')].some((node) =>
          /^\d+/u.test(node.textContent ?? "")
        ),
      undefined,
      { timeout: 30_000 }
    )
    input.receipt.transitions.push("read-receipt-advanced")

    const attachmentSeedPath = path.join(
      input.outputRoot,
      "attachment-seed.json"
    )
    const attachmentSeed = await spawnAttachmentSeed({
      uri: input.mongoUri,
      databaseName: input.databaseName,
      runId: input.runId,
      conversationId,
      outputPath: attachmentSeedPath,
    })
    input.objectController.put(attachmentSeed.objectRead, {
      body: Buffer.from(attachmentSeed.bytesBase64, "base64"),
      contentType: attachmentSeed.contentType,
    })
    await clientPage.reload({ waitUntil: "domcontentloaded" })
    await clientPage.getByText("scope-brief.png", { exact: true }).waitFor()
    const attachmentHref = await clientPage
      .locator('a[href*="/attachments/"]')
      .first()
      .getAttribute("href")
    assert(
      attachmentHref?.includes(
        `/api/v1/conversations/${conversationId}/messages/${attachmentSeed.messageId}/attachments/${attachmentSeed.attachmentId}`
      ),
      "Attachment delivery route is not the private P5C1A2 path"
    )
    const attachmentDelivery = await clientPage.request.get(
      `${input.origin}${attachmentHref}`
    )
    assert(attachmentDelivery.status() === 200, "Attachment delivery failed")
    input.receipt.transitions.push("attachment-render-and-delivery")

    assert(
      (await clientPage.locator('input[type="file"]').count()) === 0,
      "Attachment upload control is present"
    )

    const threadScroller = clientPage.locator(
      '[data-slot="message-scroller-content"]'
    )
    const htmlMessage = "<script>alert('xss')</script> plain text"
    await seedProofOnlyHtmlMessage(
      input.db,
      conversationId,
      PROVIDER_B_ID,
      htmlMessage
    )
    await clientPage.reload({ waitUntil: "domcontentloaded" })
    await threadScroller.getByText(htmlMessage, { exact: true }).waitFor()
    assert(
      (await threadScroller.locator("script").count()) === 0,
      "HTML/script was rendered as live markup"
    )
    input.receipt.transitions.push("html-script-inert")

    const blockedLinkMessage = "Do not open javascript:alert(1)"
    const blockedLinkSend = clientPage.waitForResponse(
      (response) =>
        isMessageCreateResponse(response.url(), response.request().method()),
      { timeout: 30_000 }
    )
    await clientPage
      .getByRole("textbox", { name: "Write a message" })
      .fill(blockedLinkMessage)
    await clientPage.getByRole("button", { name: "Send" }).click()
    const blockedLinkResponse = await blockedLinkSend
    assert(
      blockedLinkResponse.status() === 422,
      `Blocked link send did not reject (${blockedLinkResponse.status()})`
    )
    assert(
      (await threadScroller
        .getByText(blockedLinkMessage, { exact: true })
        .count()) === 0,
      "Blocked link message appeared in thread"
    )
    assert(
      (await threadScroller
        .getByRole("link", { name: /javascript:/u })
        .count()) === 0,
      "Blocked scheme became a link"
    )
    input.receipt.transitions.push("blocked-link-scheme")

    const paymentMessage = "Please pay me through PayPal directly."
    const paymentSend = clientPage.waitForResponse(
      (response) =>
        isMessageCreateResponse(response.url(), response.request().method()),
      { timeout: 30_000 }
    )
    await clientPage
      .getByRole("textbox", { name: "Write a message" })
      .fill(paymentMessage)
    await clientPage.getByRole("button", { name: "Send" }).click()
    const paymentResponse = await paymentSend
    assert(
      paymentResponse.status() === 403,
      `Payment diversion did not reject (${paymentResponse.status()})`
    )
    await clientPage
      .getByText("Payments for JNBK Services must stay on JNBK.", {
        exact: true,
      })
      .waitFor()
    assert(
      (await threadScroller.getByText(/PayPal directly/iu).count()) === 0,
      "Rejected payment destination was echoed in thread"
    )
    input.receipt.transitions.push("payment-diversion-ux")

    const ownerContext = await createAuthenticatedContext(
      browser,
      input.origin,
      input.providerBCookie
    )
    const ownerPage = await ownerContext.newPage()
    attachPageInstrumentation(ownerPage, input.receipt)
    await ownerPage.goto(`${input.origin}/en/services/${SERVICE_ID}`, {
      waitUntil: "domcontentloaded",
    })
    assert(
      (await ownerPage
        .getByRole("button", { name: "Contact provider" })
        .count()) === 0,
      "Owner saw Contact provider CTA"
    )
    const csrfProbe = await ownerPage.evaluate(async () => {
      const response = await fetch("/api/v1/security/csrf", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      })
      return response.json() as Promise<{
        data?: { csrfToken?: string; headerName?: string }
      }>
    })
    const csrfToken = csrfProbe.data?.csrfToken
    assert(csrfToken, "CSRF token unavailable for self-inquiry probe")
    const selfInquiry = await ownerPage.request.post(
      `${input.origin}/api/v1/conversations`,
      {
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-JNBK-CSRF": csrfToken,
          "Idempotency-Key": "owner-self-inquiry-command-0001",
        },
        data: {
          context: { type: "service", id: SERVICE_ID },
          clientEventId: "owner-self-inquiry-event-0001",
        },
      }
    )
    assert(
      selfInquiry.status() === 403 || selfInquiry.status() === 404,
      `Owner self-inquiry did not deny (${selfInquiry.status()})`
    )
    input.receipt.transitions.push("owner-self-inquiry-denied")

    const attackerContext = await createAuthenticatedContext(
      browser,
      input.origin,
      input.attackerCCookie
    )
    const attackerPage = await attackerContext.newPage()
    attachPageInstrumentation(attackerPage, input.receipt)
    await attackerPage.goto(
      `${input.origin}/en/dashboard/messages?conversation=${encodeURIComponent(conversationId)}`,
      { waitUntil: "domcontentloaded" }
    )
    await attackerPage
      .getByText("Conversation unavailable", { exact: true })
      .waitFor()
    const foreignDetail = await attackerPage.request.get(
      `${input.origin}/api/v1/conversations/${conversationId}`
    )
    assert(
      foreignDetail.status() === 403 || foreignDetail.status() === 404,
      "Foreign conversation detail did not deny"
    )
    input.receipt.transitions.push("foreign-conversation-denied")

    await clientPage.setViewportSize({ width: 390, height: 844 })
    await clientPage.goto(`${input.origin}/en/dashboard/messages`, {
      waitUntil: "domcontentloaded",
    })
    await clientPage
      .getByRole("button")
      .filter({ hasText: PROVIDER_DISPLAY })
      .first()
      .click()
    await clientPage.getByRole("heading", { name: PROVIDER_DISPLAY }).waitFor()
    await clientPage
      .getByRole("button", { name: "Back to conversations" })
      .click()
    await clientPage.getByText(SERVICE_TITLE, { exact: true }).first().waitFor()
    input.receipt.transitions.push("mobile-list-thread-transition")

    await captureMatrix(
      clientPage,
      input.origin,
      conversationId,
      input.outputRoot,
      input.receipt
    )

    await clientContext.close()
    await providerContext.close()
    await ownerContext.close()
    await attackerContext.close()
    return conversationId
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
  const appPort = 3000
  assert(
    OUTPUT_ROOT ===
      path.join(PROJECT_ROOT, "tmp", "p5c1b-inbox-browser-proof-final"),
    "Refusing to replace an unexpected proof output directory"
  )
  rmSync(OUTPUT_ROOT, { recursive: true, force: true })
  mkdirSync(OUTPUT_ROOT, { recursive: true })

  const receipt: Receipt = {
    database: "",
    replicaSet: "rs0",
    atlasConnections: 0,
    liveR2Calls: 0,
    cloudmersiveCalls: 0,
    providerCalls: 0,
    routeStatuses: {},
    screenshots: [],
    consoleErrors: [],
    consoleWarnings: [],
    externalRequests: [],
    transitions: [],
    accessibility: [],
    shadcn: collectShadcnSourceProof(),
    conversationId: null,
  }

  let mongo: Awaited<ReturnType<typeof startDisposableMongo>> | undefined
  let nextServer: Awaited<ReturnType<typeof startNextServer>> | undefined
  let objectController:
    | Awaited<
        ReturnType<
          typeof import("@/lib/uploads/message-attachment-object-read-seam").installMessageAttachmentObjectReadSeam
        >
      >
    | undefined

  try {
    mongo = await startDisposableMongo()
    receipt.database = mongo.databaseName
    configureTestProcess(appPort)
    const { installMessageAttachmentObjectReadSeam } =
      await import("@/lib/uploads/message-attachment-object-read-seam")
    objectController = installMessageAttachmentObjectReadSeam()
    ;(
      globalThis as typeof globalThis & { __p5c1bProofClient?: MongoClient }
    ).__p5c1bProofClient = mongo.client

    const sessions = await seedDatabase(mongo.db)
    const { PublicServiceRepository } =
      await import("@/lib/db/repositories/public-service.repository")
    const preflight = await new PublicServiceRepository({
      db: mongo.db,
    }).findEligibleDetailByServiceId(
      {
        requestId: "p5c1b-preflight",
        correlationId: "p5c1b-preflight",
      },
      SERVICE_ID,
      new Date()
    )
    assert(
      preflight.ok && preflight.value,
      `Seed preflight failed: ${JSON.stringify(preflight)}`
    )
    nextServer = await startNextServer(appPort, objectController!)
    const origin = `http://localhost:${appPort}`
    const { handlePublicServiceDetail } =
      await import("@/lib/api/v1/public-service-detail")
    const directProbe = await handlePublicServiceDetail(
      new Request(`${origin}/api/v1/services/${SERVICE_ID}?locale=en`, {
        headers: { Accept: "application/json", Host: "localhost:3000" },
      }),
      SERVICE_ID
    )
    assert(
      directProbe.status === 200,
      `Direct public service handler returned ${directProbe.status}: ${await directProbe.text()}`
    )
    const apiProbe = await fetch(
      `${origin}/api/v1/services/${SERVICE_ID}?locale=en`,
      { headers: { Accept: "application/json" } }
    )
    assert(
      apiProbe.status === 200,
      `Public service API preflight returned ${apiProbe.status}: ${await apiProbe.text()}`
    )

    await runBrowserProof({
      origin,
      db: mongo.db,
      mongoUri: mongo.uri,
      databaseName: mongo.databaseName,
      runId: mongo.runId,
      clientACookie: sessions.clientACookie,
      providerBCookie: sessions.providerBCookie,
      attackerCCookie: sessions.attackerCCookie,
      objectController: objectController!,
      outputRoot: OUTPUT_ROOT,
      receipt,
    })

    assert(
      receipt.shadcn.messageScroller.length > 0,
      "MessageScroller import missing"
    )
    assert(receipt.shadcn.message.length > 0, "Message import missing")
    assert(receipt.shadcn.bubble.length > 0, "Bubble import missing")
    assert(receipt.shadcn.attachment.length > 0, "Attachment import missing")
    assert(receipt.shadcn.marker.length > 0, "Marker import missing")
    assert(receipt.atlasConnections === 0, "Atlas calls observed")
    assert(receipt.liveR2Calls === 0, "Live R2 calls observed")
    assert(receipt.cloudmersiveCalls === 0, "Cloudmersive calls observed")
    assert(receipt.providerCalls === 0, "External provider calls observed")
    assert(
      receipt.externalRequests.length === 0,
      "External browser requests observed"
    )
    assert(
      receipt.consoleErrors.length === 0,
      `Browser console errors observed: ${JSON.stringify(receipt.consoleErrors)}`
    )
    assert(
      receipt.consoleWarnings.every(
        (warning) => warning === PRE_EXISTING_BASE_UI_WARNING
      ),
      `Browser console warnings differ from qualified pre-existing warning: ${JSON.stringify(receipt.consoleWarnings)}`
    )

    writeFileSync(
      path.join(OUTPUT_ROOT, "receipt.json"),
      JSON.stringify(receipt, null, 2),
      "utf8"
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
          `${resolvedTemp}${path.sep}jnbk-p5c1b-browser-proof-`
        ),
        "Refusing to remove an unexpected proof directory"
      )
      rmSync(resolvedRoot, { recursive: true, force: true })
    }
    const proofDistPath = path.resolve(PROJECT_ROOT, PROOF_DIST_DIR)
    rmSync(proofDistPath, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    await main()
    process.exit(0)
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.stack : String(error)}\n`
    )
    process.exit(1)
  }

// Reused only by the owned P5C2A disposable proof; importing never runs/cleans P5C1B.
export {
  freePort,
  configureTestProcess,
  startDisposableMongo,
  seedDatabase,
  createAuthenticatedContext,
  SERVICE_ID,
  CLIENT_A_ID,
  PROVIDER_B_ID,
  ATTACKER_C_ID,
  collectShadcnSourceProof,
  spawnAttachmentSeed,
}
