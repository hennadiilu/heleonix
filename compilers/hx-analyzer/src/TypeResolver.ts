import path from "node:path"
import ts from "typescript"
import { HX_NAME_PROPERTY, type IQualifierArg, type QualifierRefKind } from "@heleonix/hx-language"
import type { IDiscoveredClass } from "./IDiscoveredClass"
import type { IDiscoveredComponent } from "./IDiscoveredComponent"
import type { IDiscoveredQualifier } from "./IDiscoveredQualifier"
import type { IMemberType, MemberKind } from "./IMemberType"
import type { IResolvedType } from "./IResolvedType"
import type { ITypeProgramHost } from "./ITypeProgramHost"

const QUALIFIER_BASE = "StyleQualifier"
const COMPONENT_BASE = "Component"

export interface ITypeRequest {
  id: string

  dir: string

  typeText: string
}

const ALIAS = "__HxType"

interface IProject {
  readonly programHost: ITypeProgramHost

  // Reused as the `oldProgram` of the next creation so TypeScript reuses the
  // unchanged structure (lib, unedited project files) instead of rebuilding it.
  oldProgram?: ts.Program
}

interface IScan {
  readonly classes: IDiscoveredClass[]

  readonly qualifiers: IDiscoveredQualifier[]

  readonly components: IDiscoveredComponent[]
}

export class TypeResolver {
  private readonly projects: IProject[]

  private readonly discoverable: (fileName: string) => boolean

  // Style qualifiers found by the most recent `discover()` scan (collected in
  // the same pass as converters/actions; read via `getQualifiers()`).
  private lastQualifiers: IDiscoveredQualifier[] = []

  // Programmatic components found by the most recent `discover()` scan.
  private lastComponents: IDiscoveredComponent[] = []

  /**
   * @param discoverable The source files whose classes `discover()` reports (every project file by default) - a
   * project may span more than its caller can see, e.g. a root `tsconfig` mapping every package's sources.
   */
  public constructor(
    programHosts: readonly ITypeProgramHost[],
    discoverable: (fileName: string) => boolean = () => true,
  ) {
    this.projects = programHosts.map((programHost) => ({ programHost }))
    this.discoverable = discoverable
  }

  public getQualifiers(): IDiscoveredQualifier[] {
    return this.lastQualifiers
  }

  public getComponents(): IDiscoveredComponent[] {
    return this.lastComponents
  }

  public resolve(requests: readonly ITypeRequest[]): Map<string, IResolvedType> {
    const result = new Map<string, IResolvedType>()
    const byProject = new Map<IProject, ITypeRequest[]>()

    for (const request of requests) {
      const project = this.findOwner(request.dir)

      if (project) {
        byProject.set(project, [...(byProject.get(project) ?? []), request])
      }
    }

    for (const [project, owned] of byProject) {
      for (const [id, type] of resolveIn(project, owned)) {
        result.set(id, type)
      }
    }

    return result
  }

  // Projects are scanned outermost first. One whose files an earlier program
  // already read (a package inside a root `tsconfig` spanning the monorepo), or
  // none of whose files is discoverable, is not built at all - it stays for
  // typing the files in its directory.
  public discover(): IDiscoveredClass[] {
    const scan: IScan = { classes: [], qualifiers: [], components: [] }
    const scanned = new Set<string>()

    for (const project of this.projects) {
      const { rootFiles, options, host } = project.programHost

      if (rootFiles.length > 0 && rootFiles.every((file) => scanned.has(normalize(file)) || !this.discoverable(file))) {
        continue
      }

      const program = ts.createProgram([...rootFiles], options, host, project.oldProgram)

      project.oldProgram = program

      const checker = program.getTypeChecker()

      for (const source of program.getSourceFiles()) {
        const key = normalize(source.fileName)

        if (scanned.has(key)) {
          continue
        }

        scanned.add(key)

        if (
          !source.isDeclarationFile &&
          !source.fileName.includes("node_modules") &&
          this.discoverable(source.fileName)
        ) {
          scanSource(source, checker, scan)
        }
      }
    }

    this.lastQualifiers = scan.qualifiers
    this.lastComponents = scan.components

    return scan.classes
  }

  // A request belongs to the project with the deepest directory containing it,
  // so a file is typed by its own package's compiler options.
  private findOwner(dir: string): IProject | undefined {
    let owner = this.projects[0]
    let depth = -1

    for (const project of this.projects) {
      const projectDir = project.programHost.projectDir
      const relative = path.relative(projectDir, dir)

      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        continue
      }

      if (projectDir.length > depth) {
        owner = project
        depth = projectDir.length
      }
    }

    return owner
  }
}

function resolveIn(project: IProject, requests: readonly ITypeRequest[]): Map<string, IResolvedType> {
  const result = new Map<string, IResolvedType>()

  // Real paths keep their case so `import("./…")` module resolution works; the
  // overlay Map is keyed case-insensitively so the host's lookups match.
  const virtual = new Map<string, string>()
  const rootNames: string[] = []
  const idByPath = new Map<string, string>()

  requests.forEach((request, index) => {
    const realPath = path.join(request.dir, `__hxtype_${index}.ts`)

    virtual.set(normalize(realPath), `export type ${ALIAS} = (${request.typeText})\n`)
    rootNames.push(realPath)
    idByPath.set(realPath, request.id)
  })

  const { rootFiles, options, host } = project.programHost
  // The project's own files are included so ambient/global types and bare
  // workspace type references resolve, alongside the virtual header modules.
  const program = ts.createProgram([...rootFiles, ...rootNames], options, overlay(host, virtual), project.oldProgram)

  project.oldProgram = program

  const checker = program.getTypeChecker()

  for (const [realPath, id] of idByPath) {
    const source = program.getSourceFile(realPath)

    result.set(id, source ? resolveAlias(source, checker) : { resolved: false, members: [] })
  }

  return result
}

function scanSource(source: ts.SourceFile, checker: ts.TypeChecker, scan: IScan): void {
  for (const node of source.statements) {
    if (!ts.isClassDeclaration(node) || !node.name || isAbstract(node)) {
      continue
    }

    const symbol = checker.getSymbolAtLocation(node.name)

    if (!symbol) {
      continue
    }

    const instanceType = checker.getDeclaredTypeOfSymbol(symbol)
    const matched = matchBase(instanceType, checker)

    if (!matched) {
      continue
    }

    const className = node.name.text
    const hxName = readHxName(node)
    const at = source.getLineAndCharacterOfPosition(node.name.getStart())
    const docs = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()

    if (matched.base === QUALIFIER_BASE) {
      const argType = matched.args[0]
      const qualifier: IDiscoveredQualifier = {
        className,
        name: hxName ?? className,
        hasHxName: hxName !== undefined,
        file: source.fileName,
        line: at.line,
        character: at.character,
        args: argType ? resolveQualifierArgs(argType, checker, node) : [],
      }

      if (docs) {
        qualifier.docs = docs
      }

      scan.qualifiers.push(qualifier)

      continue
    }

    if (matched.base === COMPONENT_BASE) {
      // A programmatic component's contract is its two type arguments; its
      // tag is the name it declares, like every other framework element.
      const args = matched.args
      const component: IDiscoveredComponent = {
        className,
        name: hxName ?? className,
        hasHxName: hxName !== undefined,
        file: source.fileName,
        line: at.line,
        character: at.character,
        props: args[0] ? resolveMembers(args[0], checker, node) : [],
        events: args[1] ? resolveMembers(args[1], checker, node) : [],
      }

      // Component docs keep the doc-comment form `*.hxm` headers have, tags
      // included, so a programmatic component documents itself like one.
      const comment = readDocComment(source, node)

      if (comment) {
        component.docs = comment
      }

      scan.components.push(component)

      continue
    }

    const [method, paramIndex] = matched.base === "Converter" ? (["format", 1] as const) : (["Execute", 0] as const)

    const discovered: IDiscoveredClass = {
      className,
      base: matched.base,
      name: hxName ?? className,
      hasHxName: hxName !== undefined,
      file: source.fileName,
      line: at.line,
      character: at.character,
      params: readParams(instanceType, checker, node, method, paramIndex),
    }

    if (docs) {
      discovered.docs = docs
    }

    scan.classes.push(discovered)
  }
}

function readHxName(node: ts.ClassDeclaration): string | undefined {
  for (const member of node.members) {
    if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name) || member.name.text !== HX_NAME_PROPERTY) {
      continue
    }

    if (!member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)) {
      continue
    }

    const initializer =
      member.initializer && ts.isAsExpression(member.initializer) ? member.initializer.expression : member.initializer

    if (initializer && ts.isStringLiteral(initializer)) {
      return initializer.text
    }
  }

  return undefined
}

function readDocComment(source: ts.SourceFile, node: ts.Node): string | undefined {
  const text = source.getFullText()
  const comment = ts.getLeadingCommentRanges(text, node.getFullStart())?.at(-1)

  if (!comment || comment.kind !== ts.SyntaxKind.MultiLineCommentTrivia) {
    return undefined
  }

  const inner = text.slice(comment.pos + 2, comment.end - 2)

  return inner.startsWith("*") && inner.slice(1).trim() ? inner : undefined
}

function isAbstract(node: ts.ClassDeclaration): boolean {
  return node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AbstractKeyword) ?? false
}

interface IBaseType {
  type: ts.Type

  args: readonly ts.Type[]
}

function matchBase(
  type: ts.Type,
  checker: ts.TypeChecker,
): { base: "Converter" | "Action" | "StyleQualifier" | "Component"; args: readonly ts.Type[] } | undefined {
  const stack = [...resolveBaseTypes(type, [], checker)]
  const seen = new Set<ts.Symbol>()

  while (stack.length > 0) {
    const current = stack.pop() as IBaseType
    const name = current.type.symbol?.getName()

    if (name === "Converter" || name === "Action" || name === QUALIFIER_BASE || name === COMPONENT_BASE) {
      return { base: name, args: current.args }
    }

    if (current.type.symbol) {
      if (seen.has(current.type.symbol)) {
        continue
      }

      seen.add(current.type.symbol)
    }

    stack.push(...resolveBaseTypes(current.type, current.args, checker))
  }

  return undefined
}

function resolveBaseTypes(type: ts.Type, args: readonly ts.Type[], checker: ts.TypeChecker): readonly IBaseType[] {
  const declared = isTypeReference(type) ? type.target : type

  if (!declared.isClassOrInterface()) {
    return []
  }

  const parameters: readonly ts.Type[] = declared.typeParameters ?? []

  const substitute = (arg: ts.Type): ts.Type => {
    const index = parameters.indexOf(arg)

    return index >= 0 && index < args.length ? args[index] : arg
  }

  return (checker.getBaseTypes(declared) ?? []).map((base) => ({
    type: base,
    args: isTypeReference(base) ? checker.getTypeArguments(base).map(substitute) : [],
  }))
}

function isTypeReference(type: ts.Type): type is ts.TypeReference {
  return (
    (type.flags & ts.TypeFlags.Object) !== 0 && ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0
  )
}

function readParams(
  instanceType: ts.Type,
  checker: ts.TypeChecker,
  node: ts.Node,
  method: string,
  paramIndex: number,
): IMemberType[] {
  const symbol = instanceType.getProperty(method)

  if (!symbol) {
    return []
  }

  const signature = checker.getTypeOfSymbolAtLocation(symbol, node).getCallSignatures()[0]

  if (!signature || signature.parameters.length <= paramIndex) {
    return []
  }

  return resolveMembers(checker.getTypeOfSymbolAtLocation(signature.parameters[paramIndex], node), checker, node)
}

function resolveAlias(source: ts.SourceFile, checker: ts.TypeChecker): IResolvedType {
  const alias = source.statements.find(
    (statement): statement is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(statement) && statement.name.text === ALIAS,
  )

  if (!alias) {
    return { resolved: false, members: [] }
  }

  const type = checker.getTypeAtLocation(alias.type)

  // An unresolved type name collapses to `any`/`error`; treat it as unresolved
  // so the analyzer can report it rather than silently accepting anything.
  if (type.flags & ts.TypeFlags.Any) {
    return { resolved: false, members: [] }
  }

  return { resolved: true, members: resolveMembers(type, checker, alias) }
}

export function resolveMembers(type: ts.Type, checker: ts.TypeChecker, location?: ts.Node): IMemberType[] {
  const members: IMemberType[] = []

  for (const symbol of checker.getPropertiesOfType(type)) {
    const at = location ?? symbol.valueDeclaration
    const declared = at ? checker.getTypeOfSymbolAtLocation(symbol, at) : checker.getTypeOfSymbol(symbol)
    const optional = Boolean(symbol.flags & ts.SymbolFlags.Optional)
    const valueType = optional ? checker.getNonNullableType(declared) : declared
    const classified = classify(valueType, checker)
    const member: IMemberType = {
      name: symbol.getName(),
      optional,
      kind: classified.kind,
      isFunction: classified.isFunction,
    }

    if (classified.enumValues) {
      member.enumValues = classified.enumValues
    }

    if (isReadonly(symbol)) {
      member.readonly = true
    }

    const docs = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()

    if (docs) {
      member.docs = docs
    }

    members.push(member)
  }

  return members
}

function resolveQualifierArgs(type: ts.Type, checker: ts.TypeChecker, location: ts.Node): IQualifierArg[] {
  const refKinds = new Map<string, QualifierRefKind>()

  for (const symbol of checker.getPropertiesOfType(type)) {
    const declared = checker.getTypeOfSymbolAtLocation(symbol, location)
    const kind = getRefKind(checker.getNonNullableType(declared))

    if (kind) {
      refKinds.set(symbol.getName(), kind)
    }
  }

  return resolveMembers(type, checker, location).map((member) => {
    const refKind = refKinds.get(member.name)

    return refKind ? { ...member, refKind } : member
  })
}

function getRefKind(type: ts.Type): QualifierRefKind | undefined {
  switch (type.aliasSymbol?.getName()) {
    case "PropertyRef":
      return "property"
    case "EventRef":
      return "event"
    case "ThemeTokenRef":
      return "theme"
    default:
      return undefined
  }
}

function isReadonly(symbol: ts.Symbol): boolean {
  return (symbol.declarations ?? []).some(
    (declaration) => (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Readonly) !== 0,
  )
}

function classify(
  type: ts.Type,
  checker: ts.TypeChecker,
): { kind: MemberKind; enumValues?: string[]; isFunction: boolean } {
  if (type.getCallSignatures().length > 0) {
    return { kind: "unknown", isFunction: true }
  }

  const literals = collectStringLiterals(type)

  if (literals) {
    return { kind: "enum", enumValues: literals, isFunction: false }
  }

  if (type.flags & ts.TypeFlags.StringLike) {
    return { kind: "string", isFunction: false }
  }

  if (type.flags & ts.TypeFlags.NumberLike) {
    return { kind: "number", isFunction: false }
  }

  if (type.flags & ts.TypeFlags.BooleanLike) {
    return { kind: "boolean", isFunction: false }
  }

  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    return { kind: "array", isFunction: false }
  }

  if (type.flags & ts.TypeFlags.Object) {
    return { kind: "object", isFunction: false }
  }

  return { kind: "unknown", isFunction: false }
}

function collectStringLiterals(type: ts.Type): string[] | undefined {
  if (!type.isUnion()) {
    return type.isStringLiteral() ? [type.value] : undefined
  }

  const values: string[] = []

  for (const part of type.types) {
    if (part.isStringLiteral()) {
      values.push(part.value)
    } else {
      return undefined
    }
  }

  return values.length > 0 ? values : undefined
}

function overlay(base: ts.CompilerHost, virtual: Map<string, string>): ts.CompilerHost {
  const getSourceFile = base.getSourceFile.bind(base)
  const fileExists = base.fileExists.bind(base)
  const readFile = base.readFile.bind(base)

  return {
    ...base,
    getSourceFile: (fileName, languageVersion, onError, shouldCreate) => {
      const content = virtual.get(normalize(fileName))

      return content !== undefined
        ? ts.createSourceFile(fileName, content, languageVersion, true)
        : getSourceFile(fileName, languageVersion, onError, shouldCreate)
    },
    fileExists: (fileName) => virtual.has(normalize(fileName)) || fileExists(fileName),
    readFile: (fileName) => virtual.get(normalize(fileName)) ?? readFile(fileName),
  }
}

function normalize(fileName: string): string {
  return path.resolve(fileName).replace(/\\/g, "/").toLowerCase()
}
