import { readFileSync } from "node:fs"
import { resolve, sep } from "node:path"

export type EvidenceReference = Readonly<{
  path: string
  anchor?: string
}>

const HEADING_ANCHOR_RE = /<a\s+id="([^"]+)"\s*\/>/g
const APPROVED_DOCUMENTATION_ROOTS = [
  "docs/release-reviews/",
  "docs/product-research/",
] as const

export function parseEvidenceReference(source: string): EvidenceReference {
  const hashIndex = source.indexOf("#")
  if (hashIndex === -1) {
    return { path: source }
  }
  return {
    path: source.slice(0, hashIndex),
    anchor: source.slice(hashIndex + 1),
  }
}

function collectMarkdownAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>()
  for (const match of markdown.matchAll(HEADING_ANCHOR_RE)) {
    anchors.add(match[1])
  }
  for (const match of markdown.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const heading = match[1].trim()
    const slug = heading
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
    anchors.add(slug)
  }
  return anchors
}

function assertApprovedDocumentationPath(relativePath: string): void {
  const normalized = relativePath.replace(/\\/g, "/")
  if (normalized.includes("..")) {
    throw new Error(`Evidence reference path traversal rejected: ${relativePath}`)
  }
  if (
    !APPROVED_DOCUMENTATION_ROOTS.some((root) => normalized.startsWith(root))
  ) {
    throw new Error(`Evidence reference path is outside approved roots: ${relativePath}`)
  }
}

export function validateEvidenceReference(
  source: string,
  options: { projectRoot?: string } = {}
): void {
  const { path: relativePath, anchor } = parseEvidenceReference(source)
  if (!relativePath) {
    throw new Error(`Evidence reference path is blank: ${source}`)
  }
  assertApprovedDocumentationPath(relativePath)

  const projectRoot = resolve(options.projectRoot ?? process.cwd())
  const absolutePath = resolve(projectRoot, relativePath)
  if (!absolutePath.startsWith(`${projectRoot}${sep}`) && absolutePath !== projectRoot) {
    throw new Error(`Evidence reference path escapes repository root: ${relativePath}`)
  }

  let markdown: string
  try {
    markdown = readFileSync(absolutePath, "utf8")
  } catch {
    throw new Error(`Evidence reference path does not exist: ${relativePath}`)
  }
  if (!anchor) {
    return
  }
  const anchors = collectMarkdownAnchors(markdown)
  if (!anchors.has(anchor)) {
    throw new Error(
      `Evidence reference anchor does not exist: ${source} (checked ${relativePath})`
    )
  }
}

export function validateEvidenceReferences(
  sources: readonly string[],
  options: { projectRoot?: string } = {}
): void {
  for (const source of sources) {
    validateEvidenceReference(source, options)
  }
}
