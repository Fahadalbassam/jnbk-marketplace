import fs from "node:fs"
import path from "node:path"
import ts from "typescript"

export type ImportClosure = Readonly<{
  files: readonly string[]
  chains: ReadonlyMap<string, readonly string[]>
}>

export type ImportAnalysisIssue = Readonly<{
  kind: "parse-error" | "unresolved-local-import"
  importer: string
  specifier?: string
  message: string
  attemptedPaths: readonly string[]
}>

export class ImportClosureAnalysisError extends Error {
  constructor(
    readonly issues: readonly ImportAnalysisIssue[],
    message: string
  ) {
    super(message)
    this.name = "ImportClosureAnalysisError"
  }
}

export type ImportClosureAnalyzerOptions = Readonly<{
  projectRoot?: string
  compilerOptions?: ts.CompilerOptions
  maxDiagnosticIssues?: number
  maxAttemptedPathsPerIssue?: number
  maxFiles?: number
}>

type RuntimeImport = Readonly<{
  specifier: string
  sourceKind: "import" | "export" | "dynamic-import" | "require"
}>

type AnalyzerContext = Readonly<{
  root: string
  compilerOptions: ts.CompilerOptions
  moduleResolutionCache: ts.ModuleResolutionCache
  maxDiagnosticIssues: number
  maxAttemptedPathsPerIssue: number
  maxFiles: number
}>

const SOURCE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
] as const

function posixPath(filePath: string): string {
  return filePath.replaceAll("\\", "/")
}

export function normalizePathForComparison(filePath: string): string {
  return posixPath(filePath).toLowerCase()
}

function isWithinRoot(root: string, absolutePath: string): boolean {
  const relative = path.relative(root, absolutePath)
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  )
}

function realPathIfAvailable(filePath: string): string {
  try {
    return fs.realpathSync.native(filePath)
  } catch {
    return path.resolve(filePath)
  }
}

function canonicalAbsolute(filePath: string): string {
  const absolute = realPathIfAvailable(path.resolve(filePath))
  return process.platform === "win32" ? absolute.toLowerCase() : absolute
}

function displayPath(root: string, filePath: string): string {
  return posixPath(path.relative(root, path.resolve(filePath)))
}

function readCompilerOptions(projectRoot: string): ts.CompilerOptions {
  const configPath = path.join(projectRoot, "tsconfig.json")
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile)
  if (configFile.error) {
    throw new Error(
      ts.flattenDiagnosticMessageText(configFile.error.messageText, "\n")
    )
  }
  const parsed = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    projectRoot,
    undefined,
    configPath
  )
  if (parsed.errors.length > 0) {
    throw new Error(
      parsed.errors
        .map((diagnostic) =>
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")
        )
        .join("\n")
    )
  }
  return parsed.options
}

function createContext(options: ImportClosureAnalyzerOptions): AnalyzerContext {
  const root = path.resolve(options.projectRoot ?? process.cwd())
  const compilerOptions = options.compilerOptions ?? readCompilerOptions(root)
  return {
    root,
    compilerOptions,
    moduleResolutionCache: ts.createModuleResolutionCache(
      root,
      (fileName) =>
        process.platform === "win32" ? fileName.toLowerCase() : fileName,
      compilerOptions
    ),
    maxDiagnosticIssues: options.maxDiagnosticIssues ?? 10,
    maxAttemptedPathsPerIssue: options.maxAttemptedPathsPerIssue ?? 8,
    maxFiles: options.maxFiles ?? 5_000,
  }
}

function isRuntimeImportDeclaration(statement: ts.ImportDeclaration): boolean {
  const clause = statement.importClause
  if (!clause) {
    return true
  }
  if (clause.isTypeOnly) {
    return false
  }
  if (clause.name) {
    return true
  }
  if (!clause.namedBindings || ts.isNamespaceImport(clause.namedBindings)) {
    return true
  }
  return (
    clause.namedBindings.elements.length === 0 ||
    clause.namedBindings.elements.some((element) => !element.isTypeOnly)
  )
}

function isRuntimeExportDeclaration(statement: ts.ExportDeclaration): boolean {
  if (statement.isTypeOnly) {
    return false
  }
  if (!statement.exportClause || ts.isNamespaceExport(statement.exportClause)) {
    return true
  }
  return (
    statement.exportClause.elements.length === 0 ||
    statement.exportClause.elements.some((element) => !element.isTypeOnly)
  )
}

function literalModuleSpecifier(node: ts.Expression): string | undefined {
  return ts.isStringLiteralLike(node) ? node.text : undefined
}

function scriptKindForFile(filePath: string): ts.ScriptKind {
  const extension = path.extname(filePath).toLowerCase()
  if (extension === ".tsx") {
    return ts.ScriptKind.TSX
  }
  if (extension === ".jsx") {
    return ts.ScriptKind.JSX
  }
  if ([".js", ".mjs", ".cjs"].includes(extension)) {
    return ts.ScriptKind.JS
  }
  return ts.ScriptKind.TS
}

function collectRuntimeImports(
  source: ts.SourceFile
): readonly RuntimeImport[] {
  const imports: RuntimeImport[] = []

  for (const statement of source.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      isRuntimeImportDeclaration(statement)
    ) {
      const specifier = literalModuleSpecifier(statement.moduleSpecifier)
      if (specifier) {
        imports.push({ specifier, sourceKind: "import" })
      }
    }
    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      isRuntimeExportDeclaration(statement)
    ) {
      const specifier = literalModuleSpecifier(statement.moduleSpecifier)
      if (specifier) {
        imports.push({ specifier, sourceKind: "export" })
      }
    }
    if (
      ts.isImportEqualsDeclaration(statement) &&
      !statement.isTypeOnly &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      statement.moduleReference.expression
    ) {
      const specifier = literalModuleSpecifier(
        statement.moduleReference.expression
      )
      if (specifier) {
        imports.push({ specifier, sourceKind: "require" })
      }
    }
  }

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const firstArgument = node.arguments[0]
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        firstArgument
      ) {
        const specifier = literalModuleSpecifier(firstArgument)
        if (specifier) {
          imports.push({ specifier, sourceKind: "dynamic-import" })
        }
      }
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        firstArgument
      ) {
        const specifier = literalModuleSpecifier(firstArgument)
        if (specifier) {
          imports.push({ specifier, sourceKind: "require" })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  return [
    ...new Map(
      imports.map((runtimeImport) => [runtimeImport.specifier, runtimeImport])
    ).values(),
  ]
}

function configuredAliasMatches(
  specifier: string,
  compilerOptions: ts.CompilerOptions
): boolean {
  return Object.keys(compilerOptions.paths ?? {}).some((pattern) => {
    const wildcard = pattern.indexOf("*")
    return wildcard === -1
      ? specifier === pattern
      : specifier.startsWith(pattern.slice(0, wildcard)) &&
          specifier.endsWith(pattern.slice(wildcard + 1))
  })
}

function isProjectLocalSpecifier(
  specifier: string,
  context: AnalyzerContext
): boolean {
  const normalized = posixPath(specifier)
  return (
    normalized.startsWith("./") ||
    normalized.startsWith("../") ||
    path.isAbsolute(specifier) ||
    configuredAliasMatches(normalized, context.compilerOptions)
  )
}

function manualResolutionCandidates(
  specifier: string,
  containingFile: string,
  context: AnalyzerContext
): readonly string[] {
  const normalized = posixPath(specifier)
  const bases: string[] = []
  if (normalized.startsWith("./") || normalized.startsWith("../")) {
    bases.push(path.resolve(path.dirname(containingFile), normalized))
  } else if (path.isAbsolute(specifier)) {
    bases.push(path.resolve(specifier))
  } else {
    for (const [pattern, targets] of Object.entries(
      context.compilerOptions.paths ?? {}
    )) {
      const wildcard = pattern.indexOf("*")
      const matches =
        wildcard === -1
          ? normalized === pattern
          : normalized.startsWith(pattern.slice(0, wildcard)) &&
            normalized.endsWith(pattern.slice(wildcard + 1))
      if (!matches) {
        continue
      }
      const substitution =
        wildcard === -1
          ? ""
          : normalized.slice(
              wildcard,
              normalized.length - (pattern.length - wildcard - 1)
            )
      for (const target of targets) {
        const mapped = target.replace("*", substitution)
        bases.push(
          path.resolve(context.compilerOptions.baseUrl ?? context.root, mapped)
        )
      }
    }
  }

  const candidates = new Set<string>()
  for (const base of bases) {
    candidates.add(base)
    for (const extension of SOURCE_EXTENSIONS) {
      candidates.add(`${base}${extension}`)
      candidates.add(path.join(base, `index${extension}`))
    }
  }
  return [...candidates].map((candidate) =>
    displayPath(context.root, candidate)
  )
}

function resolveRuntimeImport(
  runtimeImport: RuntimeImport,
  containingFile: string,
  context: AnalyzerContext
): Readonly<{
  projectFile?: string
  issue?: ImportAnalysisIssue
}> {
  const normalizedSpecifier = posixPath(runtimeImport.specifier)
  const resolution = ts.resolveModuleName(
    normalizedSpecifier,
    containingFile,
    context.compilerOptions,
    ts.sys,
    context.moduleResolutionCache
  )
  const resolvedFileName = resolution.resolvedModule?.resolvedFileName

  if (resolvedFileName) {
    const absolute = realPathIfAvailable(path.resolve(resolvedFileName))
    const isLocalSpecifier = isProjectLocalSpecifier(
      normalizedSpecifier,
      context
    )
    if (
      isWithinRoot(context.root, absolute) &&
      !normalizePathForComparison(absolute).includes("/node_modules/") &&
      fs.existsSync(absolute)
    ) {
      return { projectFile: absolute }
    }
    if (isLocalSpecifier) {
      return {
        issue: {
          kind: "unresolved-local-import",
          importer: displayPath(context.root, containingFile),
          specifier: runtimeImport.specifier,
          message:
            "Project-local import resolved outside the analyzed project root",
          attemptedPaths: [displayPath(context.root, absolute)],
        },
      }
    }
    return {}
  }

  if (!isProjectLocalSpecifier(normalizedSpecifier, context)) {
    return {}
  }

  const failedLookups = (
    resolution as typeof resolution & {
      failedLookupLocations?: readonly string[]
    }
  ).failedLookupLocations
  const attemptedPaths = new Set<string>(
    manualResolutionCandidates(normalizedSpecifier, containingFile, context)
  )
  for (const failedLookup of failedLookups ?? []) {
    if (isWithinRoot(context.root, path.resolve(failedLookup))) {
      attemptedPaths.add(displayPath(context.root, failedLookup))
    }
  }

  return {
    issue: {
      kind: "unresolved-local-import",
      importer: displayPath(context.root, containingFile),
      specifier: runtimeImport.specifier,
      message: `Unresolved project-local ${runtimeImport.sourceKind}`,
      attemptedPaths: [...attemptedPaths],
    },
  }
}

function parseIssues(
  source: ts.SourceFile,
  context: AnalyzerContext
): readonly ImportAnalysisIssue[] {
  const diagnostics = (
    source as ts.SourceFile & {
      parseDiagnostics?: readonly ts.DiagnosticWithLocation[]
    }
  ).parseDiagnostics
  return (diagnostics ?? []).map((diagnostic) => {
    const position = diagnostic.file?.getLineAndCharacterOfPosition(
      diagnostic.start ?? 0
    )
    return {
      kind: "parse-error" as const,
      importer: displayPath(context.root, source.fileName),
      message: `${position ? `${position.line + 1}:${position.character + 1} ` : ""}${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
      attemptedPaths: [],
    }
  })
}

function formatIssues(
  issues: readonly ImportAnalysisIssue[],
  context: AnalyzerContext
): string {
  const shown = issues.slice(0, context.maxDiagnosticIssues)
  const details = shown.map((issue) => {
    const attempted = issue.attemptedPaths.slice(
      0,
      context.maxAttemptedPathsPerIssue
    )
    const attemptedSummary =
      attempted.length > 0
        ? `\n  attempted (${attempted.length} of ${issue.attemptedPaths.length}): ${attempted.join(
            ", "
          )}`
        : ""
    return `- ${issue.importer}${issue.specifier ? ` -> ${issue.specifier}` : ""}: ${issue.message}${attemptedSummary}`
  })
  return `Import-closure analysis failed. Showing ${shown.length} of ${issues.length} issue(s):\n${details.join(
    "\n"
  )}`
}

function resolveEntry(entry: string, context: AnalyzerContext): string {
  const absolute = path.resolve(context.root, entry)
  if (!isWithinRoot(context.root, absolute) || !fs.existsSync(absolute)) {
    throw new Error(`Unable to resolve import-closure entry: ${entry}`)
  }
  return absolute
}

export function collectImportClosure(
  entry: string,
  options: ImportClosureAnalyzerOptions = {}
): ImportClosure {
  const context = createContext(options)
  const start = resolveEntry(entry, context)
  const queue: Array<readonly [string, readonly string[]]> = [[start, [start]]]
  const seen = new Set<string>()
  const chains = new Map<string, readonly string[]>()
  const issues: ImportAnalysisIssue[] = []
  const issueKeys = new Set<string>()

  while (queue.length > 0) {
    const item = queue.shift()
    if (!item) {
      break
    }
    const [filePath, chain] = item
    const identity = canonicalAbsolute(filePath)
    if (seen.has(identity)) {
      continue
    }
    if (seen.size >= context.maxFiles) {
      throw new Error(
        `Import closure exceeded the ${context.maxFiles}-file safety bound.`
      )
    }
    seen.add(identity)

    const normalizedFilePath = displayPath(context.root, filePath)
    chains.set(
      normalizedFilePath,
      chain.map((chainFile) => displayPath(context.root, chainFile))
    )
    if (filePath.toLowerCase().endsWith(".json")) {
      continue
    }

    const source = ts.createSourceFile(
      filePath,
      fs.readFileSync(filePath, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      scriptKindForFile(filePath)
    )
    const sourceParseIssues = parseIssues(source, context)
    for (const issue of sourceParseIssues) {
      const key = `${issue.kind}:${issue.importer}:${issue.message}`
      if (!issueKeys.has(key)) {
        issueKeys.add(key)
        issues.push(issue)
      }
    }
    if (sourceParseIssues.length > 0) {
      continue
    }

    for (const runtimeImport of collectRuntimeImports(source)) {
      const resolution = resolveRuntimeImport(runtimeImport, filePath, context)
      if (resolution.issue) {
        const key = `${resolution.issue.kind}:${resolution.issue.importer}:${resolution.issue.specifier}`
        if (!issueKeys.has(key)) {
          issueKeys.add(key)
          issues.push(resolution.issue)
        }
      }
      if (resolution.projectFile) {
        queue.push([resolution.projectFile, [...chain, resolution.projectFile]])
      }
    }
  }

  if (issues.length > 0) {
    throw new ImportClosureAnalysisError(issues, formatIssues(issues, context))
  }

  return { files: [...chains.keys()], chains }
}

export function pathsMatching(
  closure: ImportClosure,
  predicate: (normalizedLowercasePath: string) => boolean
): readonly string[] {
  return closure.files.filter((filePath) =>
    predicate(normalizePathForComparison(filePath))
  )
}

export function formatClosureViolations(
  closure: ImportClosure,
  matches: readonly string[],
  maxViolations = 10,
  maxChainSegments = 20
): string {
  const shown = matches.slice(0, maxViolations)
  const details = shown.map((filePath) => {
    const chain = closure.chains.get(filePath) ?? []
    const boundedChain = chain.slice(0, maxChainSegments)
    const suffix =
      chain.length > boundedChain.length
        ? ` -> … (${chain.length - boundedChain.length} more)`
        : ""
    return `${filePath}: ${boundedChain.join(" -> ")}${suffix}`
  })
  return `Showing ${shown.length} of ${matches.length} violation(s):\n${details.join(
    "\n"
  )}`
}
