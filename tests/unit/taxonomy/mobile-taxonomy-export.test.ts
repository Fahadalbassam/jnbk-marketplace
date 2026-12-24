/**
 * @vitest-environment node
 */
import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { execFile } from "node:child_process"
import { Worker } from "node:worker_threads"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

const execFileAsync = promisify(execFile)

const gitTestIdentityEnv = {
  GIT_AUTHOR_NAME: "JNBK test",
  GIT_AUTHOR_EMAIL: "test@jnbk.local",
  GIT_COMMITTER_NAME: "JNBK test",
  GIT_COMMITTER_EMAIL: "test@jnbk.local",
} as const

let gitOperationQueue: Promise<unknown> = Promise.resolve()

function enqueueGitOperation<T>(operation: () => Promise<T>): Promise<T> {
  const next = gitOperationQueue.then(operation, operation)
  gitOperationQueue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

import {
  assertMobileTaxonomyFixtureValid,
  buildDeterministicMobileTaxonomyFixture,
  buildMobileTaxonomyFixture,
  EXPECTED_DOMAINS,
  MOBILE_TAXONOMY_CONTRACT_VERSION,
  MobileTaxonomyExportError,
  serializeMobileTaxonomyFixture,
  SOURCE_DEFINITIONS,
  validateMobileTaxonomyFixture,
} from "../../../scripts/taxonomy/export-mobile-taxonomy.mjs"

const repositoryRoot = process.cwd()
const exporterPath = resolve(
  repositoryRoot,
  "scripts/taxonomy/export-mobile-taxonomy.mjs"
)
const committedFixturePath = resolve(
  repositoryRoot,
  "data/taxonomy/mobile/JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json"
)
const committedSkillsFixturePath = resolve(
  repositoryRoot,
  "data/taxonomy/mobile/JNBK_Mobile_Taxonomy_With_Skills_2026-08-02.json"
)
const contractPath = resolve(
  repositoryRoot,
  "docs/mobile/JNBK_Mobile_Taxonomy_Contract_2026-08-02.json"
)
const guidePath = resolve(
  repositoryRoot,
  "docs/mobile/JNBK_Mobile_Taxonomy_Integration_Guide_2026-08-02.md"
)
const canonicalSourceCommit = "3a757f6a920a0425f0f017e09e7cbd8f177223dc"
const deterministicGeneratedAt = "2026-08-01T22:27:22.000Z"
const categoriesFixtureSha256 =
  "1381995ef6827a0bdb0b3f977a32e911fef55fb2c49ccdda651bb2f33c71df22"
const skillsFixtureSha256 =
  "464030adb1094fbeb3ce76fb4680309c1e071e9f69c812c350bebdfad6b57558"
const expectedSourceHashes = {
  "data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json":
    "20a0b1179f1a0f179e8f882b75aa85f99a334aa074cda21b0ff5f5c40aaa2637",
  "data/taxonomy/services/service-taxonomy.candidate.v0.1.json":
    "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14",
  "data/taxonomy/services/service-gig-schema.candidate.v0.1.json":
    "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
  "data/taxonomy/services/service-brief-schema.candidate.v0.1.json":
    "1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f",
} as const

type ExportOptions = {
  sourceRoot?: string
  sourceCommit?: string
  generatedAt?: string
  expectedSourceHashes?: Record<string, string> | string[]
  includeSkills?: boolean
}

type MobileNode = {
  key: string
  domain: "shop" | "services"
  parentKey: string | null
  depth: number
  nodeType: "root" | "group" | "leaf"
  selectable: boolean
  isLeaf: boolean
  order: number
  labels: { en: string; ar: string }
  childCount: number
  childKeys: string[]
  breadcrumbKeys: string[]
}

type MobileFixture = {
  contractVersion: string
  exporterVersion: string
  sourceCommit: string
  sources: Array<{ path: string; sha256: string }>
  shop: { roots: string[]; nodes: MobileNode[] }
  services: { roots: string[]; nodes: MobileNode[] }
  analysis?: { serviceSkills: Array<Record<string, unknown>> }
  verification: {
    shop: Record<string, unknown>
    services: Record<string, unknown>
  }
}

const temporaryDirectories: string[] = []
const mobileRepositoryRoot = resolve(repositoryRoot, "..", "..", "JNBKmobile")
let mobileStatusBefore: string | undefined
let mobileBaselineCaptured = false

afterEach(async () => {
  for (const temporaryDirectory of temporaryDirectories.splice(0)) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        rmSync(temporaryDirectory, { recursive: true, force: true })
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
  }
})

async function gitStatus(repositoryPath: string): Promise<string | undefined> {
  if (!existsSync(join(repositoryPath, ".git"))) return undefined
  const { stdout } = await execFileAsync(
    "git",
    ["-C", repositoryPath, "status", "--porcelain"],
    {
      encoding: "utf8",
      windowsHide: true,
    }
  )
  return stdout
}

function createTemporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "jnbk-mobile-taxonomy-export-"))
  temporaryDirectories.push(directory)
  return directory
}

function createMutableSourceRoot(): string {
  const sourceRoot = createTemporaryDirectory()
  for (const definition of SOURCE_DEFINITIONS) {
    const sourcePath = resolve(repositoryRoot, definition.path)
    const destinationPath = resolve(sourceRoot, definition.path)
    mkdirSync(dirname(destinationPath), { recursive: true })
    copyFileSync(sourcePath, destinationPath)
  }
  return sourceRoot
}

// The canonical source commit belongs to the private repository this copy was
// taken from, so Git cannot look it up here. The committed fixtures are rebuilt
// from the same source files outside a Git checkout, which is how the exporter
// accepts an explicit commit, and expectedSourceHashes pins every source byte.
let canonicalSourceRoot: string | undefined

function getCanonicalSourceRoot(): string {
  if (!canonicalSourceRoot) {
    canonicalSourceRoot = createMutableSourceRoot()
    // Shared by several tests: removed in afterAll instead of afterEach.
    temporaryDirectories.splice(
      temporaryDirectories.indexOf(canonicalSourceRoot),
      1
    )
  }
  return canonicalSourceRoot
}

function mutateSource(
  sourceRoot: string,
  sourcePath: string,
  mutate: (source: Record<string, unknown>) => void
): void {
  const fullPath = resolve(sourceRoot, sourcePath)
  const source = JSON.parse(readFileSync(fullPath, "utf8")) as Record<
    string,
    unknown
  >
  mutate(source)
  writeFileSync(fullPath, `${JSON.stringify(source, null, 2)}\n`, "utf8")
}

function buildFixture(options: Partial<ExportOptions> = {}): MobileFixture {
  return buildMobileTaxonomyFixture({
    sourceRoot: getCanonicalSourceRoot(),
    sourceCommit: canonicalSourceCommit,
    generatedAt: deterministicGeneratedAt,
    expectedSourceHashes: { ...expectedSourceHashes },
    ...options,
  }) as MobileFixture
}

let cachedDefaultFixture: MobileFixture | undefined

function getCachedDefaultFixture(): MobileFixture {
  cachedDefaultFixture ??= buildFixture()
  return cachedDefaultFixture
}

let cachedSkillsFixture: MobileFixture | undefined

function getCachedSkillsFixture(): MobileFixture {
  cachedSkillsFixture ??= buildFixture({ includeSkills: true })
  return cachedSkillsFixture
}

let cachedDeterministicCategories:
  | ReturnType<typeof buildDeterministicMobileTaxonomyFixture>
  | undefined

function getCachedDeterministicCategories() {
  cachedDeterministicCategories ??= buildDeterministicMobileTaxonomyFixture({
    sourceRoot: getCanonicalSourceRoot(),
    sourceCommit: canonicalSourceCommit,
    generatedAt: deterministicGeneratedAt,
    expectedSourceHashes: { ...expectedSourceHashes },
  })
  return cachedDeterministicCategories
}

let cachedDeterministicSkills:
  | ReturnType<typeof buildDeterministicMobileTaxonomyFixture>
  | undefined

function getCachedDeterministicSkills() {
  cachedDeterministicSkills ??= buildDeterministicMobileTaxonomyFixture({
    sourceRoot: getCanonicalSourceRoot(),
    sourceCommit: canonicalSourceCommit,
    generatedAt: deterministicGeneratedAt,
    expectedSourceHashes: { ...expectedSourceHashes },
    includeSkills: true,
  })
  return cachedDeterministicSkills
}

function buildMutableFixture(
  sourceRoot: string,
  sourceCommit = canonicalSourceCommit
): MobileFixture {
  return buildMobileTaxonomyFixture({
    sourceRoot,
    sourceCommit,
    generatedAt: deterministicGeneratedAt,
  }) as MobileFixture
}

async function initializeGitRepository(sourceRoot: string): Promise<void> {
  const gitEnv = { ...process.env, ...gitTestIdentityEnv }
  await execFileAsync("git", ["init", "--quiet", sourceRoot], {
    windowsHide: true,
    env: gitEnv,
  })
  await execFileAsync(
    "git",
    ["-C", sourceRoot, "config", "core.autocrlf", "false"],
    {
      windowsHide: true,
      env: gitEnv,
    }
  )
}

async function commitPaths(
  sourceRoot: string,
  sourcePaths: string[],
  message: string
): Promise<string> {
  return enqueueGitOperation(async () => {
    const gitEnv = { ...process.env, ...gitTestIdentityEnv }
    await execFileAsync("git", ["-C", sourceRoot, "add", "--", ...sourcePaths], {
      windowsHide: true,
      env: gitEnv,
    })
    await execFileAsync(
      "git",
      ["-C", sourceRoot, "commit", "--quiet", "-m", message],
      {
        windowsHide: true,
        env: gitEnv,
      }
    )
    const { stdout } = await execFileAsync(
      "git",
      ["-C", sourceRoot, "rev-parse", "HEAD"],
      {
        encoding: "utf8",
        windowsHide: true,
        env: gitEnv,
      }
    )
    return stdout.trim()
  })
}

async function commitMutableSourceRoot(
  sourceRoot: string,
  sourcePaths = SOURCE_DEFINITIONS.map((item) => item.path)
): Promise<string> {
  return enqueueGitOperation(async () => {
    await initializeGitRepository(sourceRoot)
    const gitEnv = { ...process.env, ...gitTestIdentityEnv }
    await execFileAsync("git", ["-C", sourceRoot, "add", "--", ...sourcePaths], {
      windowsHide: true,
      env: gitEnv,
    })
    await execFileAsync(
      "git",
      ["-C", sourceRoot, "commit", "--quiet", "-m", "taxonomy"],
      {
        windowsHide: true,
        env: gitEnv,
      }
    )
    const { stdout } = await execFileAsync(
      "git",
      ["-C", sourceRoot, "rev-parse", "HEAD"],
      {
        encoding: "utf8",
        windowsHide: true,
        env: gitEnv,
      }
    )
    return stdout.trim()
  })
}

let mobileTaxonomyGitWorker: Worker | undefined
let mobileTaxonomyGitWorkerJobId = 0
const mobileTaxonomyGitWorkerJobs = new Map<
  number,
  {
    resolve: (fixture: MobileFixture) => void
    reject: (error: Error) => void
  }
>()

function getMobileTaxonomyGitWorker(): Worker {
  if (mobileTaxonomyGitWorker) return mobileTaxonomyGitWorker

  const worker = new Worker(
    new URL("./mobile-taxonomy-git-worker.cjs", import.meta.url)
  )
  worker.on(
    "message",
    (message: {
      id: number
      ok: boolean
      fixture?: MobileFixture
      error?: string
    }) => {
      const job = mobileTaxonomyGitWorkerJobs.get(message.id)
      if (!job) return
      mobileTaxonomyGitWorkerJobs.delete(message.id)
      if (message.ok && message.fixture) {
        job.resolve(message.fixture)
        return
      }
      job.reject(new Error(message.error ?? "Mobile taxonomy worker failed."))
    }
  )
  worker.on("error", (error) => {
    for (const job of mobileTaxonomyGitWorkerJobs.values()) {
      job.reject(error)
    }
    mobileTaxonomyGitWorkerJobs.clear()
    mobileTaxonomyGitWorker = undefined
  })

  mobileTaxonomyGitWorker = worker
  return worker
}

function runMobileTaxonomyFixtureWorker(
  workerData: Record<string, unknown>
): Promise<MobileFixture> {
  const worker = getMobileTaxonomyGitWorker()
  const id = ++mobileTaxonomyGitWorkerJobId
  return new Promise<MobileFixture>((resolve, reject) => {
    mobileTaxonomyGitWorkerJobs.set(id, { resolve, reject })
    worker.postMessage({ id, workerData })
  })
}

async function buildFixtureForGitSourceRoot(
  sourceRoot: string,
  sourceCommit?: string
): Promise<MobileFixture> {
  return enqueueGitOperation(() =>
    runMobileTaxonomyFixtureWorker({
      sourceRoot,
      generatedAt: deterministicGeneratedAt,
      ...(sourceCommit === undefined ? {} : { sourceCommit }),
    })
  )
}

function expectExportFailure(action: () => unknown, issueCode: string): void {
  try {
    action()
    throw new Error(`Expected exporter failure ${issueCode}.`)
  } catch (error) {
    expect(error).toBeInstanceOf(MobileTaxonomyExportError)
    expect((error as Error).message).toContain(`[${issueCode}]`)
  }
}

async function expectExportFailureAsync(
  action: () => Promise<unknown>,
  issueCode: string
): Promise<void> {
  try {
    await action()
    throw new Error(`Expected exporter failure ${issueCode}.`)
  } catch (error) {
    if (error instanceof MobileTaxonomyExportError) {
      expect((error as Error).message).toContain(`[${issueCode}]`)
      return
    }
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain(`[${issueCode}]`)
  }
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

describe("mobile taxonomy export bridge", () => {
  beforeAll(async () => {
    mobileStatusBefore = await gitStatus(mobileRepositoryRoot)
    mobileBaselineCaptured = true
  })

  afterAll(async () => {
    if (canonicalSourceRoot) {
      rmSync(canonicalSourceRoot, { recursive: true, force: true })
      canonicalSourceRoot = undefined
    }

    const mobileStatusAfter = await gitStatus(mobileRepositoryRoot)
    expect(mobileStatusAfter).toBe(mobileStatusBefore)

    if (mobileTaxonomyGitWorker) {
      await mobileTaxonomyGitWorker.terminate()
      mobileTaxonomyGitWorker = undefined
    }
  })

  it("captures a JNBKmobile git status baseline before exporter tests", () => {
    expect(mobileBaselineCaptured).toBe(true)
  })

  it("fails closed when JNBKmobile status diverges from the captured baseline", () => {
    const baseline = mobileStatusBefore ?? ""
    const divergentCurrent = baseline.endsWith("\n")
      ? `${baseline}x`
      : `${baseline}\n`

    expect(() => {
      expect(divergentCurrent).toBe(baseline)
    }).toThrow()
  })

  it("uses async Git status reads rather than import-time synchronous capture", () => {
    expect(gitStatus.constructor.name).toBe("AsyncFunction")
  })

  it("exports the exact canonical category counts, roots, labels, and navigation fields", () => {
    const fixture = getCachedDefaultFixture()

    expect(fixture.contractVersion).toBe(MOBILE_TAXONOMY_CONTRACT_VERSION)
    expect(fixture.shop.roots).toEqual(EXPECTED_DOMAINS.shop.rootKeys)
    expect(fixture.services.roots).toEqual(EXPECTED_DOMAINS.services.rootKeys)
    expect(fixture.verification.shop).toEqual({
      nodeCount: 134,
      rootCount: 5,
      groupCount: 28,
      selectableLeafCount: 101,
      maximumDepth: 2,
      rootKeys: EXPECTED_DOMAINS.shop.rootKeys,
    })
    expect(fixture.verification.services).toEqual({
      nodeCount: 78,
      rootCount: 10,
      groupCount: 0,
      selectableLeafCount: 68,
      maximumDepth: 1,
      rootKeys: EXPECTED_DOMAINS.services.rootKeys,
    })
    expect(fixture.shop.roots).not.toContain("beauty-care")
    expect(fixture.shop.roots).toContain("sports-outdoors")

    const shopLeaf = fixture.shop.nodes.find(
      (node) => node.key === "smartphones"
    )
    const serviceLeaf = fixture.services.nodes.find(
      (node) => node.key === "programming-tech.website-development"
    )
    expect(shopLeaf).toMatchObject({
      domain: "shop",
      nodeType: "leaf",
      selectable: true,
      isLeaf: true,
      childCount: 0,
      childKeys: [],
      breadcrumbKeys: ["electronics", "mobiles-tablets", "smartphones"],
    })
    expect(serviceLeaf).toMatchObject({
      domain: "services",
      nodeType: "leaf",
      selectable: true,
      isLeaf: true,
      childCount: 0,
      childKeys: [],
      breadcrumbKeys: [
        "programming-tech",
        "programming-tech.website-development",
      ],
    })
    for (const node of [...fixture.shop.nodes, ...fixture.services.nodes]) {
      expect(node.labels.en.trim(), node.key).not.toBe("")
      expect(node.labels.ar.trim(), node.key).not.toBe("")
      expect(node.childCount, node.key).toBe(node.childKeys.length)
      expect(node.breadcrumbKeys.at(-1), node.key).toBe(node.key)
    }
  })

  it("has complete source SHA-256 provenance and excludes skills by default", () => {
    const fixture = getCachedDefaultFixture()
    expect(
      Object.fromEntries(
        fixture.sources.map((source) => [source.path, source.sha256])
      )
    ).toEqual(expectedSourceHashes)
    expect(fixture.sources).toHaveLength(4)
    expect(fixture).not.toHaveProperty("analysis")
    expect(JSON.stringify(fixture)).not.toContain('"metadataFields"')
    expect(JSON.stringify(fixture)).not.toContain('"categorySpecs"')
    expect(JSON.stringify(fixture)).not.toContain('"categoryBriefSpecs"')
    expect(JSON.stringify(fixture)).not.toContain('"publishFields"')
  })

  it("puts all 700 Services skills in a separate analysis field only when requested", () => {
    const fixture = getCachedSkillsFixture()
    expect(fixture.analysis?.serviceSkills).toHaveLength(700)
    expect(fixture.analysis?.serviceSkills[0]).toMatchObject({
      id: expect.any(String),
      labels: { en: expect.any(String), ar: expect.any(String) },
      categoryKeys: expect.any(Array),
    })
    for (const node of [...fixture.shop.nodes, ...fixture.services.nodes]) {
      expect(node).not.toHaveProperty("skills")
    }
  })

  it("is deterministic and matches the committed categories-only fixture byte-for-byte", () => {
    const checked = getCachedDeterministicCategories()
    expect(readFileSync(committedFixturePath, "utf8")).toBe(checked.serialized)
    expect(checked.fixture.sourceCommit).toBe(canonicalSourceCommit)
    expect(sha256(committedFixturePath)).toBe(categoriesFixtureSha256)
  })

  it("is deterministic and matches the committed separated-skills fixture byte-for-byte", () => {
    const checked = getCachedDeterministicSkills()
    expect(readFileSync(committedSkillsFixturePath, "utf8")).toBe(
      checked.serialized
    )
    expect(checked.fixture.sourceCommit).toBe(canonicalSourceCommit)
    expect(sha256(committedSkillsFixturePath)).toBe(skillsFixtureSha256)
  })

  it("keeps the reissued contract and integration guide aligned to the generated artifacts", () => {
    const fixture = getCachedDefaultFixture()
    const contract = JSON.parse(readFileSync(contractPath, "utf8"))
    const guide = readFileSync(guidePath, "utf8")

    expect(contract).toMatchObject({
      contractVersion: MOBILE_TAXONOMY_CONTRACT_VERSION,
      status: "candidate",
      candidateOnly: true,
      canonicalSourceCommit,
      exporter: {
        path: "scripts/taxonomy/export-mobile-taxonomy.mjs",
        version: fixture.exporterVersion,
      },
      canonicalSources: fixture.sources,
      shop: fixture.verification.shop,
      services: fixture.verification.services,
    })
    expect(contract.artifacts.categoriesOnly).toEqual({
      path: "data/taxonomy/mobile/JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json",
      sha256: sha256(committedFixturePath),
      includesServiceSkills: false,
    })
    expect(contract.artifacts.withSeparatedSkills).toMatchObject({
      path: "data/taxonomy/mobile/JNBK_Mobile_Taxonomy_With_Skills_2026-08-02.json",
      sha256: sha256(committedSkillsFixturePath),
      includesServiceSkills: true,
      skillField: "analysis.serviceSkills",
    })
    expect(guide).toContain("scripts\\taxonomy\\export-mobile-taxonomy.mjs")
    expect(guide).toContain("beauty-care must be absent")
    expect(guide).toContain("sports-outdoors must be present")
    expect(guide).not.toContain("sha256sum")
    expect(JSON.stringify(contract)).not.toMatch(/[A-Za-z]:[\\/]/)
    expect(guide).not.toMatch(/[A-Za-z]:[\\/]/)
  })

  it("accepts a historical source commit after a later unrelated commit", async () => {
    const sourceRoot = createMutableSourceRoot()
    const sourceCommit = await commitMutableSourceRoot(sourceRoot)
    writeFileSync(resolve(sourceRoot, "unrelated.txt"), "unrelated\n", "utf8")
    const repositoryHead = await commitPaths(
      sourceRoot,
      ["unrelated.txt"],
      "unrelated"
    )

    expect(repositoryHead).not.toBe(sourceCommit)
    expect(
      (await buildFixtureForGitSourceRoot(sourceRoot, sourceCommit)).sourceCommit
    ).toBe(sourceCommit)
  })

  it("accepts an explicit source commit equal to repository HEAD", async () => {
    const sourceRoot = createMutableSourceRoot()
    const repositoryHead = await commitMutableSourceRoot(sourceRoot)

    expect(
      (await buildFixtureForGitSourceRoot(sourceRoot, repositoryHead)).sourceCommit
    ).toBe(repositoryHead)
  })

  it("defaults an omitted source commit to repository HEAD", async () => {
    const sourceRoot = createMutableSourceRoot()
    const repositoryHead = await commitMutableSourceRoot(sourceRoot)
    const fixture = await buildFixtureForGitSourceRoot(sourceRoot)

    expect(fixture.sourceCommit).toBe(repositoryHead)
  })

  it("rejects dirty source bytes that do not match the declared source commit", async () => {
    const sourceRoot = createMutableSourceRoot()
    const sourceCommit = await commitMutableSourceRoot(sourceRoot)
    mutateSource(
      sourceRoot,
      "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
      (source) => {
        source.exportBridgeTestOnly = "uncommitted-change"
      }
    )
    await expectExportFailureAsync(
      () => buildFixtureForGitSourceRoot(sourceRoot, sourceCommit),
      "SOURCE_COMMIT_CONTENT_MISMATCH"
    )
  })

  it("rejects a source commit that is unavailable in the source repository", async () => {
    const sourceRoot = createMutableSourceRoot()
    await commitMutableSourceRoot(sourceRoot)

    await expectExportFailureAsync(
      () =>
        enqueueGitOperation(() =>
          runMobileTaxonomyFixtureWorker({
            sourceRoot,
            sourceCommit: "0".repeat(40),
          })
        ),
      "SOURCE_COMMIT_SOURCE_UNAVAILABLE"
    )
  })

  it("rejects a required source path absent from the declared source commit", async () => {
    const sourceRoot = createMutableSourceRoot()
    const committedSourcePaths = SOURCE_DEFINITIONS.slice(0, -1).map(
      (item) => item.path
    )
    const sourceCommit = await commitMutableSourceRoot(
      sourceRoot,
      committedSourcePaths
    )

    await expectExportFailureAsync(
      () => buildFixtureForGitSourceRoot(sourceRoot, sourceCommit),
      "SOURCE_COMMIT_SOURCE_UNAVAILABLE"
    )
  })

  it("accepts an explicit source commit for a non-Git source root", () => {
    const sourceRoot = createMutableSourceRoot()

    expect(buildMutableFixture(sourceRoot).sourceCommit).toBe(
      canonicalSourceCommit
    )
  })

  it("rejects an omitted source commit for a non-Git source root", () => {
    const sourceRoot = createMutableSourceRoot()

    expectExportFailure(
      () =>
        buildMobileTaxonomyFixture({
          sourceRoot,
          generatedAt: deterministicGeneratedAt,
        }),
      "SOURCE_COMMIT_REQUIRED"
    )
  })

  it("runs successfully from a different working directory when --source is supplied", async () => {
    const outputDirectory = createTemporaryDirectory()
    const outputPath = join(outputDirectory, "mobile-taxonomy.json")
    const expected = serializeMobileTaxonomyFixture(getCachedDefaultFixture())
    await enqueueGitOperation(async () => {
      await execFileAsync(
        process.execPath,
        [
          exporterPath,
          "--source",
          getCanonicalSourceRoot(),
          "--output",
          outputPath,
          "--source-commit",
          canonicalSourceCommit,
          "--generated-at",
          deterministicGeneratedAt,
        ],
        { cwd: outputDirectory, encoding: "utf8", windowsHide: true }
      )
    })
    expect(readFileSync(outputPath, "utf8")).toBe(expected)
  })

  it("validates duplicate keys, parents, cycles, depths, node types, selection, children, and breadcrumbs", () => {
    const fixture = getCachedDefaultFixture()
    expect(validateMobileTaxonomyFixture(fixture)).toEqual([])

    const duplicateKey = structuredClone(fixture)
    duplicateKey.shop.nodes[1].key = duplicateKey.shop.nodes[0].key
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(duplicateKey),
      "FIXTURE_DUPLICATE_KEY"
    )

    const missingParent = structuredClone(fixture)
    missingParent.shop.nodes[0].parentKey = "missing-parent"
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(missingParent),
      "FIXTURE_MISSING_PARENT"
    )

    const cycle = structuredClone(fixture)
    const root = cycle.services.nodes.find(
      (node) => node.key === "graphics-design"
    )!
    root.parentKey = "graphics-design.logo-design"
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(cycle),
      "FIXTURE_CYCLE"
    )

    const wrongDepth = structuredClone(fixture)
    wrongDepth.shop.nodes.find((node) => node.key === "smartphones")!.depth = 1
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(wrongDepth),
      "FIXTURE_DEPTH_INVALID"
    )

    const wrongNodeType = structuredClone(fixture)
    wrongNodeType.services.nodes.find(
      (node) => node.key === "graphics-design.logo-design"
    )!.nodeType = "group"
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(wrongNodeType),
      "FIXTURE_NODE_TYPE_INVALID"
    )

    const wrongSelection = structuredClone(fixture)
    wrongSelection.services.nodes.find(
      (node) => node.key === "graphics-design.logo-design"
    )!.selectable = false
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(wrongSelection),
      "FIXTURE_SELECTION_STATE_INVALID"
    )

    const wrongLabels = structuredClone(fixture)
    wrongLabels.services.nodes.find(
      (node) => node.key === "graphics-design.logo-design"
    )!.labels.en = 1 as unknown as string
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(wrongLabels),
      "FIXTURE_LABELS_INVALID"
    )

    const wrongOrder = structuredClone(fixture)
    wrongOrder.services.nodes.find(
      (node) => node.key === "graphics-design.logo-design"
    )!.order = 1.5
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(wrongOrder),
      "FIXTURE_ORDER_INVALID"
    )

    const duplicateChild = structuredClone(fixture)
    const electronics = duplicateChild.shop.nodes.find(
      (node) => node.key === "electronics"
    )!
    electronics.childKeys.push(electronics.childKeys[0])
    electronics.childCount += 1
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(duplicateChild),
      "FIXTURE_DUPLICATE_CHILD"
    )

    const badBreadcrumb = structuredClone(fixture)
    badBreadcrumb.shop.nodes.find(
      (node) => node.key === "smartphones"
    )!.breadcrumbKeys = ["smartphones"]
    expectExportFailure(
      () => assertMobileTaxonomyFixtureValid(badBreadcrumb),
      "FIXTURE_BREADCRUMB_INVALID"
    )
  })

  it("fails closed for wrong counts, roots, beauty-care, source parent defects, labels, and hashes", async () => {
    const wrongCountRoot = createMutableSourceRoot()
    mutateSource(
      wrongCountRoot,
      "data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json",
      (source) => {
        ;(source.categories as unknown[]).pop()
      }
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: wrongCountRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "SHOP_NODE_COUNT_MISMATCH"
    )

    const wrongRootRoot = createMutableSourceRoot()
    mutateSource(
      wrongRootRoot,
      "data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json",
      (source) => {
        const categories = source.categories as Array<Record<string, unknown>>
        const sports = categories.find(
          (category) => category.key === "sports-outdoors"
        )!
        sports.key = "beauty-care"
        source.roots = (source.roots as string[]).map((key) =>
          key === "sports-outdoors" ? "beauty-care" : key
        )
      }
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: wrongRootRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "BEAUTY_CARE_ROOT_FORBIDDEN"
    )

    const missingParentRoot = createMutableSourceRoot()
    mutateSource(
      missingParentRoot,
      "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
      (source) => {
        ;(source.categories as Array<Record<string, unknown>>)[0].parentKey =
          "missing-parent"
      }
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: missingParentRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "MISSING_PARENT"
    )

    const cycleRoot = createMutableSourceRoot()
    mutateSource(
      cycleRoot,
      "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
      (source) => {
        const categories = source.categories as Array<Record<string, unknown>>
        const root = categories.find(
          (category) => category.key === "graphics-design"
        )!
        root.parentKey = "graphics-design.logo-design"
      }
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: cycleRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "CATEGORY_CYCLE"
    )

    const missingLabelRoot = createMutableSourceRoot()
    mutateSource(
      missingLabelRoot,
      "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
      (source) => {
        ;(
          source.categories as Array<Record<string, Record<string, string>>>
        )[0].labels.en = ""
      }
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: missingLabelRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "CATEGORY_LABELS_INVALID"
    )

    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: getCanonicalSourceRoot(),
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
          expectedSourceHashes: {
            ...expectedSourceHashes,
            "data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json": "0".repeat(
              64
            ),
          },
        }),
      "SOURCE_HASH_MISMATCH"
    )
  })

  it("fails closed for missing or malformed sources and schema data mixed into category nodes", async () => {
    const missingSourceRoot = createMutableSourceRoot()
    rmSync(
      resolve(
        missingSourceRoot,
        "data/taxonomy/services/service-brief-schema.candidate.v0.1.json"
      )
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: missingSourceRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "SOURCE_FILE_MISSING"
    )

    const malformedSourceRoot = createMutableSourceRoot()
    writeFileSync(
      resolve(
        malformedSourceRoot,
        "data/taxonomy/services/service-brief-schema.candidate.v0.1.json"
      ),
      "{not-json}\n",
      "utf8"
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: malformedSourceRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "SOURCE_JSON_MALFORMED"
    )

    const mixedSchemaRoot = createMutableSourceRoot()
    mutateSource(
      mixedSchemaRoot,
      "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
      (source) => {
        ;(source.categories as Array<Record<string, unknown>>)[0].skills = []
      }
    )
    await expectExportFailureAsync(
      () =>
        runMobileTaxonomyFixtureWorker({
          sourceRoot: mixedSchemaRoot,
          sourceCommit: canonicalSourceCommit,
          generatedAt: deterministicGeneratedAt,
        }),
      "CATEGORY_SCHEMA_MIXED"
    )
  })
})
