import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  BINARY_CONTENT_POLICY,
  INDEX_MODE_POLICY,
  listTrackedFiles,
  RESEND_KEY_PATTERN,
  runSecretScan,
  SECRET_KEY_PATTERN,
  scanContent,
} from "../../scripts/secret-scan.mjs"

const temporaryRoots: string[] = []

function createTrackedRepository(
  files: Readonly<Record<string, string | Buffer>>
) {
  const root = mkdtempSync(path.join(tmpdir(), "jnbk-secret-scan-"))
  temporaryRoots.push(root)
  execFileSync("git", ["-C", root, "init", "--quiet"], {
    windowsHide: true,
  })

  for (const [relativePath, content] of Object.entries(files)) {
    const file = path.join(root, relativePath)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
    execFileSync("git", ["-C", root, "add", "--", relativePath], {
      windowsHide: true,
    })
  }

  return root
}

function runGit(root: string, args: string[], input?: string) {
  return execFileSync("git", ["-C", root, ...args], {
    input,
    encoding: "utf8",
    windowsHide: true,
  })
}

function stageSymlink(root: string, relativePath: string, target: string) {
  const object = runGit(root, ["hash-object", "-w", "--stdin"], target)
  runGit(root, [
    "update-index",
    "--add",
    "--cacheinfo",
    `120000,${object.trim()},${relativePath}`,
  ])
}

function stageGitlink(root: string, relativePath: string) {
  const object = runGit(
    root,
    ["hash-object", "-w", "--stdin"],
    "nested repository"
  )
  runGit(root, [
    "update-index",
    "--add",
    "--cacheinfo",
    `160000,${object.trim()},${relativePath}`,
  ])
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { force: true, recursive: true })
  }
})

describe("secret-scan Resend pattern", () => {
  it("documents the reviewed index and binary policies", () => {
    expect(INDEX_MODE_POLICY.gitlink).toBe("fail-closed-without-descending")
    expect(INDEX_MODE_POLICY.symlink).toContain("without-following")
    expect(BINARY_CONTENT_POLICY.unknownExtensions).toBe("fail-closed")
  })

  it("does not flag the safe feature_definitions collection literal", () => {
    const content = [
      'const name = "feature_definitions"',
      "COLLECTION_NAMES includes feature_definitions",
    ].join("\n")

    expect(RESEND_KEY_PATTERN.test(content)).toBe(false)
    expect(scanContent(content)).toEqual([])
  })

  it("still detects a representative fake Resend-style secret", () => {
    // Build at runtime so the source file never contains a contiguous match.
    const fakeResendKey = "re" + "_" + "abcdefghijklmnopqrstuvwxyz012345"
    expect(RESEND_KEY_PATTERN.test(fakeResendKey)).toBe(true)
    const findings = scanContent(`RESEND_API_KEY=${fakeResendKey}`)
    expect(findings).toContain(String(RESEND_KEY_PATTERN))
    expect(findings.join(" ")).not.toContain(fakeResendKey)
  })

  it("does not flag Resend markers embedded in identifiers", () => {
    const marker = "re" + "_"
    const body = "abcdefghijklmnopqrstuvwxyz"
    expect(RESEND_KEY_PATTERN.test(`safe_identifier_${marker}${body}`)).toBe(
      false
    )
    expect(RESEND_KEY_PATTERN.test(`prefix-${marker}${body}`)).toBe(true)
    expect(RESEND_KEY_PATTERN.test(`${marker}${body}_suffix`)).toBe(false)
  })

  it("detects sk markers only at identifier boundaries", () => {
    const fakeStripeKey = "sk_" + "abcdefghijklmnopqrstuvwxyz"

    expect(SECRET_KEY_PATTERN.test(fakeStripeKey)).toBe(true)
    expect(SECRET_KEY_PATTERN.test(`safe_identifier_${fakeStripeKey}`)).toBe(
      false
    )
    expect(
      scanContent(`const key = "safe_identifier_${fakeStripeKey}"`)
    ).toEqual([])
  })

  it("detects credential-like query values without reporting the value", () => {
    const query = "?sec" + "ret=" + "local-preview-value"
    const findings = scanContent(`https://example.test/path${query}`)

    expect(findings).toEqual(["credential-like query parameter"])
    expect(findings.join(" ")).not.toContain("local-preview-value")
  })

  it("allows explicitly reviewed query placeholders", () => {
    expect(scanContent("https://example.test/path?secret=[REDACTED]")).toEqual(
      []
    )
    expect(
      scanContent("https://example.test/path?token=${ACCESS_TOKEN}")
    ).toEqual([])
    expect(scanContent("https://example.test/path?secret=…")).toEqual([])
    expect(
      scanContent("https://example.test/path?secret=[REDACTED]#reviewed")
    ).toEqual([])
  })

  it("enumerates tracked documentation and ignores untracked content", () => {
    const query = "?sec" + "ret=" + "local-preview-value"
    const root = createTrackedRepository({
      "docs/review.md": `Probe: https://example.test/path${query}`,
    })
    writeFileSync(
      path.join(root, "untracked.txt"),
      "sk_" + "abcdefghijklmnopqrstuvwxyz"
    )

    expect(listTrackedFiles(root)).toEqual(["docs/review.md"])
    const findings = runSecretScan(root)
    expect(findings).toEqual([
      "docs/review.md matched credential-like query parameter",
    ])
    expect(findings.join(" ")).not.toContain("local-preview-value")
  })

  it("scans staged index content instead of sanitized worktree bytes", () => {
    const root = createTrackedRepository({
      "docs/review.md": "reviewed placeholder",
    })
    const stagedSecret = "AUTH0_" + "SECRET=" + "indexed-only-value"
    writeFileSync(path.join(root, "docs/review.md"), stagedSecret)
    runGit(root, ["add", "--", "docs/review.md"])
    writeFileSync(path.join(root, "docs/review.md"), "sanitized worktree")

    const findings = runSecretScan(root)

    expect(findings).toEqual(["docs/review.md matched AUTH0_SECRET assignment"])
    expect(findings.join(" ")).not.toContain("indexed-only-value")
  })

  it("does not scan staged deletions or read the leftover worktree file", () => {
    const root = createTrackedRepository({
      "docs/deleted.md": "safe before deletion",
    })
    writeFileSync(
      path.join(root, "docs/deleted.md"),
      "AUTH0_" + "SECRET=leftover-worktree-value"
    )
    runGit(root, ["rm", "--cached", "--quiet", "-f", "--", "docs/deleted.md"])

    expect(listTrackedFiles(root)).toEqual([])
    expect(runSecretScan(root)).toEqual([])
  })

  it("handles indexed symlinks without following the worktree target", () => {
    const root = createTrackedRepository({ "docs/target.txt": "safe target" })
    stageSymlink(root, "docs/link.txt", "docs/target.txt")
    writeFileSync(
      path.join(root, "docs/target.txt"),
      "AUTH0_" + "SECRET=untracked-target-value"
    )

    const findings = runSecretScan(root)

    expect(findings).toEqual([])
  })

  it("fails closed for an indexed gitlink without descending into it", () => {
    const root = createTrackedRepository({ "README.md": "safe" })
    stageGitlink(root, "vendor/nested")

    expect(runSecretScan(root)).toEqual([
      "vendor/nested is a gitlink and was not scanned",
    ])
  })

  it("rejects a tracked archive without reading its contents", () => {
    const root = createTrackedRepository({
      "docs/evidence.zip": Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    })

    expect(runSecretScan(root)).toEqual([
      "docs/evidence.zip is a tracked archive",
    ])
  })

  it("rejects a renamed archive from its reviewed ZIP magic signature", () => {
    const root = createTrackedRepository({
      "docs/evidence.bin": Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    })

    expect(runSecretScan(root)).toEqual([
      "docs/evidence.bin matched recognized archive signature",
    ])
  })

  it("rejects JAR files through the reviewed extension policy", () => {
    const root = createTrackedRepository({
      "docs/evidence.jar": Buffer.from("not-an-archive"),
    })

    expect(runSecretScan(root)).toEqual([
      "docs/evidence.jar is a tracked archive",
    ])
  })

  it("recognizes UTF-16 LE Markdown from the Git index", () => {
    const root = createTrackedRepository({
      "docs/review.md": Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from("AUTH0_" + "SECRET=indexed-utf16-value", "utf16le"),
      ]),
    })

    const findings = runSecretScan(root)

    expect(findings).toEqual(["docs/review.md matched AUTH0_SECRET assignment"])
    expect(findings.join(" ")).not.toContain("indexed-utf16-value")
  })

  it("ignores untracked archives and tracked binary evidence", () => {
    const root = createTrackedRepository({
      "docs/evidence.png": Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]),
    })
    writeFileSync(path.join(root, "local-only.zip"), Buffer.from([0x50, 0x4b]))

    expect(runSecretScan(root)).toEqual([])
  })

  it("detects additional credential-query names", () => {
    for (const name of [
      "access_token",
      "refresh-token",
      "auth_token",
      "signature",
      "sig",
      "passcode",
    ]) {
      const content = `https://example.test/path?${name}=local-preview-value`
      expect(scanContent(content)).toEqual(["credential-like query parameter"])
    }
  })

  it("detects reviewed credential families without leaking values", () => {
    const cases = [
      "x-vercel-protection-bypass",
      "code",
      "bypass",
      "secret",
      "token",
    ]

    for (const name of cases) {
      const value = `${name}-private-value`
      const content = `https://example.test/callback?${name}=${value}`
      const findings = scanContent(content)

      expect(findings).toContain("credential-like query parameter")
      expect(findings.join(" ")).not.toContain(value)
    }

    expect(scanContent("AUTH0_" + "SECRET=auth0-private-value")).toContain(
      "AUTH0_SECRET assignment"
    )
    expect(
      scanContent("VERCEL_AUTOMATION_BYPASS_" + "SECRET=vercel-private-value")
    ).toContain("Vercel protection bypass value")
    expect(
      scanContent("https://user:" + "password@example.test/private")
    ).toContain("URI userinfo credential")
    expect(
      scanContent("mongodb+srv://user:" + "password@cluster.example.test/db")
    ).toContain("MongoDB URI userinfo credential")
  })

  it("detects every service-media credential assignment without leaking values", () => {
    const credentialNames = [
      "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_" + "KEY",
      "SERVICE_MEDIA_R2_SOURCE_READ_ACCESS_KEY_" + "ID",
      "SERVICE_MEDIA_R2_SOURCE_READ_SECRET_ACCESS_" + "KEY",
      "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_ACCESS_KEY_" + "ID",
      "SERVICE_MEDIA_R2_DERIVATIVE_WRITE_SECRET_ACCESS_" + "KEY",
      "SERVICE_MEDIA_DERIVATIVE_OBJECT_KEY_HMAC_" + "SECRET",
    ]

    for (const [index, name] of credentialNames.entries()) {
      const value = `service-media-private-value-${index}`
      const findings = scanContent(`${name}=${value}`)

      expect(findings).toContain("service media credential assignment")
      expect(findings.join(" ")).not.toContain(value)
    }
  })

  it("allows reviewed service-media placeholders and ignores non-credential fields", () => {
    const apiKeyName = "SERVICE_MEDIA_CLOUDMERSIVE_MALWARE_API_" + "KEY"
    const accountIdName = "SERVICE_MEDIA_R2_ACCOUNT_" + "ID"

    expect(scanContent(`${apiKeyName}=\${SERVICE_MEDIA_API_KEY}`)).toEqual([])
    expect(scanContent(`${apiKeyName}=[REDACTED]`)).toEqual([])
    expect(scanContent(`${apiKeyName}=`)).toEqual([])
    expect(scanContent(`${accountIdName}=abcd1234abcd1234`)).toEqual([])
  })

  it("allows reviewed placeholders for every credential family", () => {
    expect(scanContent("AUTH0_" + "SECRET=${AUTH0_SECRET}")).toEqual([])
    expect(scanContent("VERCEL_AUTOMATION_BYPASS_SECRET=[REDACTED]")).toEqual(
      []
    )
    expect(
      scanContent("https://${MONGO_USER}:${MONGO_PASSWORD}@example.test/db")
    ).toEqual([])
    expect(
      scanContent("https://example.test/callback?code=${OAUTH_CODE}")
    ).toEqual([])
  })
})
