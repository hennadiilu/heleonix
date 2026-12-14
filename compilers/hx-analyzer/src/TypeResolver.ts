import path from "node:path"
import ts from "typescript"
import { HX_NAME_PROPERTY, type IComponentPartMetaEntry, type ITypeFact, type MemberRole } from "@heleonix/hx-language"
import type { IDiscoveredClass } from "./IDiscoveredClass"
import type { IDiscoveredComponent } from "./IDiscoveredComponent"
import type { IDiscoveredQualifier } from "./IDiscoveredQualifier"
import type { IMemberType, MemberKind } from "./IMemberType"
import type { IResolvedType } from "./IResolvedType"
import type { ITypeProgramHost } from "./ITypeProgramHost"
import type { ITypeRequest } from "./ITypeRequest"
import type { ITypeResolution } from "./ITypeResolution"

// How deep an object type's members are resolved; deeper ones stay opaque.
const MAX_FACT_DEPTH = 4

// TypeScript's own declarations of the platform - `Date`, `Map`, DOM types.
const LIBRARY_FILE = /[\\/]typescript[\\/]lib[\\/]lib\.[^\\/]*\.d\.ts$/

// The file name prefix of the modules requested types are written into.
const MODULE_PREFIX = "__hxtype_"

const QUALIFIER_BASE = "StyleQualifier"
const COMPONENT_BASE = "Component"

// A qualifier extending it applies its rules for a pulse each time something happens.
const PULSE_QUALIFIER_BASE = "PulseQualifier"

// A component extending it builds its children each time it handles something.
const HANDLER_BASE = "Handler"

// A component extending it acts once, when it is built.
const STATEMENT_BASE = "Statement"

// The marker types a member's text is declared with, by what it stands for.
const ROLE_TYPES: ReadonlyMap<string, MemberRole> = new Map([
  ["StatePath", "statePath"],
  ["StateTarget", "stateTarget"],
  ["EventPath", "eventPath"],
  ["EventName", "eventName"],
  ["StatePattern", "statePattern"],
  ["EventPattern", "eventPattern"],
  ["ActionName", "actionName"],
  ["BindingSource", "bindingSource"],
  ["HandledValue", "handledValue"],
])

// A handler writes what it handles, of a type the path it handles gives; every other role is text.
const VALUE_ROLES: ReadonlySet<MemberRole> = new Set(["handledValue"])

const ALIAS = "__HxType"

interface IProject {
  readonly programHost: ITypeProgramHost

  // Reused as the `oldProgram` of the next creation so TypeScript reuses the
  // unchanged structure (lib, unedited project files) instead of rebuilding it.
  oldProgram?: ts.Program

  // The module each requested type is written into, by path: kept while its
  // text is unchanged, so an unchanged request leaves the program as it was.
  modules: Map<string, IModule>
}

interface IModule {
  readonly request: ITypeRequest

  readonly path: string

  readonly text: string

  file?: ts.SourceFile
}

interface IScan {
  readonly classes: IDiscoveredClass[]

  readonly qualifiers: IDiscoveredQualifier[]

  readonly components: IDiscoveredComponent[]
}

interface IBuilt {
  readonly program: ts.Program

  readonly modules: readonly IModule[]

  // Its files are read by a project built earlier, or none can declare a class.
  readonly covered: boolean
}

export class TypeResolver {
  private readonly projects: IProject[]

  private readonly discoverable: (fileName: string) => boolean

  // The projects' files as of the last resolution: while each is the same, so
  // are the classes they declare and the types written against them.
  private sources: readonly ts.SourceFile[] = []

  private scan: IScan = { classes: [], qualifiers: [], components: [] }

  private readonly types = new Map<string, IResolvedType>()

  /**
   * @param discoverable The source files whose classes are reported (every project file by default) - a project may
   * span more than its caller can see, e.g. a root `tsconfig` mapping every package's sources.
   */
  public constructor(
    programHosts: readonly ITypeProgramHost[],
    discoverable: (fileName: string) => boolean = () => true,
  ) {
    this.projects = programHosts.map((programHost) => ({ programHost, modules: new Map() }))
    this.discoverable = discoverable
  }

  /**
   * The classes the projects declare and each requested type, one program per project: a project is built when it
   * owns a request or has files no earlier project read. While the projects' files stay the same, the classes are
   * not scanned again and a type already resolved is not resolved again.
   */
  public resolve(requests: readonly ITypeRequest[] = []): ITypeResolution {
    const owned = new Map<IProject, ITypeRequest[]>()

    for (const request of requests) {
      const project = this.findOwner(request.dir)

      if (project) {
        owned.set(project, [...(owned.get(project) ?? []), request])
      }
    }

    const built: IBuilt[] = []
    const read = new Set<string>()
    const sources: ts.SourceFile[] = []

    for (const project of this.projects) {
      const { rootFiles, options, host } = project.programHost
      const covered =
        rootFiles.length > 0 && rootFiles.every((file) => read.has(normalize(file)) || !this.discoverable(file))
      const own = owned.get(project) ?? []

      if (covered && own.length === 0) {
        continue
      }

      const modules = writeModules(project, own)
      const program = ts.createProgram(
        [...rootFiles, ...modules.map((module) => module.path)],
        options,
        overlay(host, project.modules),
        project.oldProgram,
      )

      project.oldProgram = program

      for (const source of program.getSourceFiles()) {
        if (!project.modules.has(normalize(source.fileName))) {
          read.add(normalize(source.fileName))
          sources.push(source)
        }
      }

      built.push({ program, modules, covered })
    }

    if (sources.length !== this.sources.length || sources.some((source, index) => source !== this.sources[index])) {
      this.sources = sources
      this.scan = this.scanPrograms(built)
      this.types.clear()
    }

    return { ...this.scan, types: this.resolveModules(built) }
  }

  private scanPrograms(built: readonly IBuilt[]): IScan {
    const scan: IScan = { classes: [], qualifiers: [], components: [] }
    const scanned = new Set<string>()

    for (const { program, covered } of built) {
      if (covered) {
        continue
      }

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
          !source.fileName.includes(MODULE_PREFIX) &&
          this.discoverable(source.fileName)
        ) {
          scanSource(source, checker, scan)
        }
      }
    }

    return scan
  }

  private resolveModules(built: readonly IBuilt[]): Map<string, IResolvedType> {
    const result = new Map<string, IResolvedType>()

    for (const { program, modules } of built) {
      let checker: ts.TypeChecker | undefined

      for (const module of modules) {
        const key = `${normalize(module.request.dir)}|${module.request.typeText}`
        let type = this.types.get(key)

        if (!type) {
          const source = program.getSourceFile(module.path)

          checker ??= program.getTypeChecker()
          type = source ? resolveAlias(source, checker) : { resolved: false, members: [] }
          this.types.set(key, type)
        }

        result.set(module.request.id, type)
      }
    }

    return result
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

// Each request is written into a module beside the file it comes from, so its
// `import("./…")` resolves as it would there; the module's name follows from the
// request, so the same request keeps its module.
function writeModules(project: IProject, requests: readonly ITypeRequest[]): IModule[] {
  const modules = new Map<string, IModule>()

  for (const request of requests) {
    const base = `${MODULE_PREFIX}${hashText(request.id)}`
    let modulePath = path.join(request.dir, `${base}.ts`)

    for (let suffix = 1; modules.has(normalize(modulePath)); suffix++) {
      modulePath = path.join(request.dir, `${base}_${suffix}.ts`)
    }

    const key = normalize(modulePath)
    const text = `export type ${ALIAS} = (${request.typeText})\n`
    const known = project.modules.get(key)

    modules.set(key, known?.text === text ? { ...known, request } : { request, path: modulePath, text })
  }

  project.modules = modules

  return [...modules.values()]
}

function hashText(text: string): string {
  let hash = 0x811c9dc5

  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
  }

  return (hash >>> 0).toString(36)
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
        args: argType ? resolveMembers(argType, checker, node) : [],
        pulse: matched.lineage.includes(PULSE_QUALIFIER_BASE),
      }

      if (docs) {
        qualifier.docs = docs
      }

      scan.qualifiers.push(qualifier)

      continue
    }

    if (matched.base === COMPONENT_BASE) {
      // A programmatic component's contract is its type arguments; its tag is
      // the name it declares, like every other framework element.
      const args = matched.args
      const functionProps: IDiscoveredComponent["functionProps"] = []
      const component: IDiscoveredComponent = {
        className,
        name: hxName ?? className,
        hasHxName: hxName !== undefined,
        file: source.fileName,
        line: at.line,
        character: at.character,
        props: args[0]
          ? resolveMembers(args[0], checker, node, (path, member) => functionProps.push(locateMember(path, member)))
          : [],
        functionProps,
        open: args[0] ? hasStringIndex(args[0], checker) : false,
        events: args[1] ? resolveMembers(args[1], checker, node) : [],
        handler: matched.lineage.includes(HANDLER_BASE),
        statement: matched.lineage.includes(STATEMENT_BASE),
      }

      // Component docs keep the doc-comment form `*.hxm` headers have, tags
      // included, so a programmatic component documents itself like one.
      const comment = readDocComment(source, node)

      if (comment) {
        component.docs = comment
      }

      const typeParameters = node.typeParameters?.map((parameter) => parameter.name.text) ?? []

      if (typeParameters.length > 0) {
        component.typeParameters = typeParameters
      }

      const parts = args[2] ? readParts(args[2], checker, node) : undefined

      if (parts) {
        component.parts = parts
      }

      scan.components.push(component)

      continue
    }

    const [method, paramIndex] = matched.base === "Converter" ? (["format", 1] as const) : (["execute", 0] as const)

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

    if (matched.base === "Converter") {
      const value = matched.args[0] ? resolveTypeFact(matched.args[0], checker, node, []).fact : undefined
      const result = matched.args[1] ? resolveTypeFact(matched.args[1], checker, node, []).fact : undefined

      if (value && !isUnknownFact(value)) {
        discovered.value = value
      }

      if (result && !isUnknownFact(result)) {
        discovered.result = result
      }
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

// A part contract type left out (`undefined`) leaves the parts unknown; an
// object type names each part's tag and what it is given.
function readParts(type: ts.Type, checker: ts.TypeChecker, node: ts.Node): IComponentPartMetaEntry[] | undefined {
  if (type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) {
    return undefined
  }

  return checker.getPropertiesOfType(type).map((symbol) => {
    const part: IComponentPartMetaEntry = { tag: symbol.getName() }
    const props = resolveMembers(checker.getTypeOfSymbolAtLocation(symbol, node), checker, node)

    part.props = props

    return part
  })
}

// Where TypeScript declares a member: at its name.
function locateMember(
  path: string,
  symbol: ts.Symbol,
): { path: string; name: string; file: string; line: number; character: number } {
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
  const name = declaration ? (ts.getNameOfDeclaration(declaration) ?? declaration) : undefined
  const source = name?.getSourceFile()
  const at = source && name ? source.getLineAndCharacterOfPosition(name.getStart()) : { line: 0, character: 0 }

  return { path, name: symbol.getName(), file: source?.fileName ?? "", line: at.line, character: at.character }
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

function hasStringIndex(type: ts.Type, checker: ts.TypeChecker): boolean {
  return checker.getIndexInfosOfType(type).some((info) => (info.keyType.flags & ts.TypeFlags.String) !== 0)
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
):
  | { base: "Converter" | "Action" | "StyleQualifier" | "Component"; args: readonly ts.Type[]; lineage: string[] }
  | undefined {
  const stack = [...resolveBaseTypes(type, [], checker)]
  const seen = new Set<ts.Symbol>()
  const lineage: string[] = []

  while (stack.length > 0) {
    const current = stack.pop() as IBaseType
    const name = current.type.symbol?.getName()

    if (name === "Converter" || name === "Action" || name === QUALIFIER_BASE || name === COMPONENT_BASE) {
      return { base: name, args: current.args, lineage }
    }

    if (name) {
      lineage.push(name)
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

  const functions: string[] = []
  const members = resolveMembers(type, checker, alias, (path) => functions.push(path))

  return functions.length > 0 ? { resolved: true, members, functions } : { resolved: true, members }
}

/**
 * The members of a type as facts.
 * @param onFunction Told of each member that is a function, however deep - its path and its symbol, or the symbol of
 * the member holding it, for an array's element.
 */
function resolveMembers(
  type: ts.Type,
  checker: ts.TypeChecker,
  location?: ts.Node,
  onFunction?: (path: string, symbol: ts.Symbol) => void,
): IMemberType[] {
  return resolveMembersWithin(type, checker, location, [], "", onFunction)
}

function resolveMembersWithin(
  type: ts.Type,
  checker: ts.TypeChecker,
  location: ts.Node | undefined,
  enclosing: readonly ts.Type[],
  within: string,
  onFunction: ((path: string, symbol: ts.Symbol) => void) | undefined,
): IMemberType[] {
  const members: IMemberType[] = []

  for (const symbol of checker.getPropertiesOfType(type)) {
    const at = location ?? symbol.valueDeclaration
    const declared = at ? checker.getTypeOfSymbolAtLocation(symbol, at) : checker.getTypeOfSymbol(symbol)
    const optional = Boolean(symbol.flags & ts.SymbolFlags.Optional)
    const valueType = optional ? checker.getNonNullableType(declared) : declared
    const role = getRole(valueType)
    const path = within ? `${within}.${symbol.getName()}` : symbol.getName()
    const resolved = resolveTypeFact(
      valueType,
      checker,
      location,
      enclosing,
      path,
      (at) => onFunction?.(at, symbol),
      onFunction,
    )
    const member: IMemberType = {
      name: symbol.getName(),
      optional,
      ...(role ? { kind: VALUE_ROLES.has(role) ? ("unknown" as const) : ("string" as const) } : resolved.fact),
    }

    if (role) {
      member.role = role
    }

    if (resolved.isFunction) {
      onFunction?.(path, symbol)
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

// A type's fact, its object members and array element resolved in turn - up to
// a depth, never into a type it is already inside, never into a library type.
function resolveTypeFact(
  type: ts.Type,
  checker: ts.TypeChecker,
  location: ts.Node | undefined,
  enclosing: readonly ts.Type[],
  path = "",
  onElementFunction?: (path: string) => void,
  onFunction?: (path: string, symbol: ts.Symbol) => void,
): { fact: ITypeFact; isFunction: boolean } {
  const value = type.isUnion() ? checker.getNonNullableType(type) : type

  if (value.flags & ts.TypeFlags.TypeParameter) {
    return { fact: { kind: "unknown", parameter: value.symbol.getName() }, isFunction: false }
  }

  const classified = classify(value, checker)
  const fact: ITypeFact = { kind: classified.kind }

  if (classified.enumValues) {
    fact.enumValues = classified.enumValues
  }

  if (classified.isFunction || enclosing.length >= MAX_FACT_DEPTH || enclosing.includes(value)) {
    return { fact, isFunction: classified.isFunction }
  }

  if (classified.kind === "array" && checker.isArrayType(value)) {
    const [element] = checker.getTypeArguments(value as ts.TypeReference)

    if (element) {
      const resolved = resolveTypeFact(
        element,
        checker,
        location,
        [...enclosing, value],
        `${path}[]`,
        onElementFunction,
        onFunction,
      )

      fact.element = resolved.fact

      if (resolved.isFunction) {
        onElementFunction?.(`${path}[]`)
      }
    }
  } else if (classified.kind === "object" && !isLibraryType(value)) {
    fact.members = resolveMembersWithin(value, checker, location, [...enclosing, value], path, onFunction)

    if (hasStringIndex(value, checker)) {
      fact.open = true
    }
  }

  return { fact, isFunction: false }
}

function isLibraryType(type: ts.Type): boolean {
  const declarations = type.symbol?.declarations ?? []

  return declarations.some((declaration) => {
    const source = declaration.getSourceFile()

    return source.hasNoDefaultLib || LIBRARY_FILE.test(source.fileName)
  })
}

function isUnknownFact(fact: ITypeFact): boolean {
  return fact.kind === "unknown" && fact.parameter === undefined
}

function getRole(type: ts.Type): MemberRole | undefined {
  const name = type.aliasSymbol?.getName()

  return name === undefined ? undefined : ROLE_TYPES.get(name)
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

function overlay(base: ts.CompilerHost, modules: ReadonlyMap<string, IModule>): ts.CompilerHost {
  const getSourceFile = base.getSourceFile.bind(base)
  const fileExists = base.fileExists.bind(base)
  const readFile = base.readFile.bind(base)

  return {
    ...base,
    getSourceFile: (fileName, languageVersion, onError, shouldCreate) => {
      const module = modules.get(normalize(fileName))

      if (!module) {
        return getSourceFile(fileName, languageVersion, onError, shouldCreate)
      }

      module.file ??= ts.createSourceFile(fileName, module.text, languageVersion, true)

      return module.file
    },
    fileExists: (fileName) => modules.has(normalize(fileName)) || fileExists(fileName),
    readFile: (fileName) => modules.get(normalize(fileName))?.text ?? readFile(fileName),
  }
}

function normalize(fileName: string): string {
  return path.resolve(fileName).replace(/\\/g, "/").toLowerCase()
}
