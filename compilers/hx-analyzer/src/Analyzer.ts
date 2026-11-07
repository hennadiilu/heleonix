import path from "node:path"
import { ComponentCompiler } from "@heleonix/hx-compiler-components"
import { ConfigCompiler } from "@heleonix/hx-compiler-configs"
import { DictionaryCompiler } from "@heleonix/hx-compiler-dictionaries"
import { StyleCompiler } from "@heleonix/hx-compiler-styles"
import { ThemeCompiler } from "@heleonix/hx-compiler-themes"
import {
  ACTION_ATTRIBUTE,
  BUILTIN_TAGS,
  EXT_CONFIG,
  EXT_DICTIONARY,
  EXT_STYLE,
  EXT_TEMPLATE,
  EXT_THEME,
  NAME_ATTRIBUTE,
  ROOT_TAG,
  collectControlNames,
  extractParameters,
  flattenThemeTokens,
  parseBindingExpression,
  parseRuleKey,
} from "@heleonix/hx-language"
import type {
  DimensionUsage,
  IBindingExpression,
  IComponentDefinition,
  IComponentHeader,
  IComponentProperty,
  IComponentUsage,
  IConfigEntryDefinition,
  IDictionaryEntryDefinition,
  IDimension,
  IMetaDocument,
  IQualifierDefinition,
  IStyleDefinition,
  IThemeMetaEntry,
} from "@heleonix/hx-language"
import { Diagnostics } from "./Diagnostics"
import type { IAnalyzerFile } from "./IAnalyzerFile"
import type { IComponentInfo } from "./IComponentInfo"
import type { IDiagnostic } from "./IDiagnostic"
import type { IDiscoveredClass } from "./IDiscoveredClass"
import type { IDiscoveredComponent } from "./IDiscoveredComponent"
import type { IDiscoveredQualifier } from "./IDiscoveredQualifier"
import type { IMemberType } from "./IMemberType"
import type { IConverterActionInfo } from "./IConverterActionInfo"
import type { ITypeProgramHost } from "./ITypeProgramHost"
import { TypeResolver } from "./TypeResolver"
import type { ITypeRequest } from "./TypeResolver"

// Namespace separator of dotted reference paths (`Buttons.save`).
const ENTRY_SEPARATOR = "."

// The builtin tag that runs an action; its `action` attribute names the action.
const EXECUTE_TAG = "Execute"

// The owner kind passed for action arguments (mutable params are in-out).
const ACTION_OWNER = "action"

// A static action name (a bare identifier); anything else is a dynamic value.
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

interface IFileState {
  file: IAnalyzerFile
  dirty: boolean
  facts?: IFileFacts
}

interface IFileFacts {
  definition?: IComponentDefinition
  header?: IComponentHeader
  dictionaryEntries?: IDictionaryEntryDefinition
  configEntries?: IConfigEntryDefinition
  theme?: IThemeFacts
  // Style files: every `{...}` binding source in the style, by kind (theme
  // tokens, state reads, dictionary/config references) - collected from rule
  // keys (qualifier args), declaration values and keyframe values.
  styleBindings?: IStyleBindings
  // Style files: the `@hx-style(for: ...)` scope paths (each split into segments).
  scopePaths?: string[][]
  compileError?: IDiagnostic
}

// Theme files: the theme's usage, base and flattened token space (dot-path -> value).
interface IThemeFacts {
  usage?: DimensionUsage
  base?: string
  tokens: Record<string, string>
}

interface IThemeFile extends IThemeFacts {
  // Unset for a file a dependency's meta delivers, which is never diagnosed.
  path?: string
  dimension: IDimension
}

// Dependencies lie below the workspace, as the sources they compile to do.
interface IThemeLayers {
  dependencies: IThemeFile[]
  workspace: IThemeFile[]
}

interface IThemeToken {
  value: string
  file?: string
}

interface IStyleBindings {
  theme: string[]
  state: string[]
  dictionary: string[]
  config: string[]
}

interface IDeclared {
  members: Map<string, IMemberType>
  present: boolean
  resolvable: boolean
  open: boolean
}

interface IIndex {
  components: Set<string>
  declared: Map<string, IDeclared>
  // Hx name -> resolved param members from discovered TS classes. `null`
  // marks a header-declared converter whose params are not type-checked (name
  // resolution only) - it skips argument validation until it migrates to a
  // class. An empty array means a class that genuinely takes no params.
  converters: Map<string, IMemberType[] | null>
  actions: Map<string, IMemberType[] | null>
  dictionaries: Map<string, Set<string>>
  configs: Map<string, IConfigEntryDefinition[]>
  // Every theme's tokens together (workspace + dependency meta): the
  // `{$...}`-addressable dot-path -> leaf value a style may read, since a style
  // does not know which theme will be active.
  themeTokens: Map<string, string>
  // Theme name -> its files, for checking each theme against its own base chain.
  themes: Map<string, IThemeLayers>
  // Component name -> every control name in its workspace definition tree, for
  // resolving `@hx-style(for: ...)` scope segments.
  controlNames: Map<string, Set<string>>
  diagnostics: IDiagnostic[]
}

export class Analyzer {
  private readonly files = new Map<string, IFileState>()

  private readonly metaComponents = new Map<
    string,
    { members: Map<string, IMemberType>; open: boolean; docs?: string }
  >()

  // Control names delivered per component by dependency meta (any source), so
  // scope paths over externally-sourced components validate like workspace ones.
  private readonly metaControlNames = new Map<string, Set<string>>()

  private readonly metaConverters = new Map<string, IMemberType[]>()

  private readonly metaActions = new Map<string, IMemberType[]>()

  // Theme files delivered by dependencies (`hx.meta.json`), by name and dimension.
  private readonly metaThemes = new Map<string, IThemeMetaEntry>()

  // Style-qualifier contracts delivered by dependencies (`hx.meta.json`).
  private readonly metaQualifiers = new Map<string, IQualifierDefinition>()

  // Style qualifiers found by the most recent class scan, retained for editor queries.
  private discoveredQualifiers: IDiscoveredQualifier[] = []

  // Kept across analyses so each project's incremental `oldProgram` survives -
  // the hot path when the language server re-analyzes on each edit.
  private typeResolver?: TypeResolver

  // The most recent class scan, retained so editor features (completion, hover,
  // go-to-implementation) can query converter/action locations between analyses.
  private discovered: IDiscoveredClass[] = []

  // Programmatic components (classes extending `Component<TProps, TEvents>`) from
  // the most recent scan; their contracts feed the component index.
  private discoveredComponents: IDiscoveredComponent[] = []

  // The most recent component contracts (workspace + native), retained so the
  // editor can offer tag/prop completion and hover between analyses.
  private componentInfos = new Map<string, IComponentInfo>()

  /** @param discoverable The source files whose classes are discovered (every project file by default). */
  public setTypeProgramHosts(hosts: readonly ITypeProgramHost[], discoverable?: (fileName: string) => boolean): void {
    this.typeResolver = hosts.length > 0 ? new TypeResolver(hosts, discoverable) : undefined
  }

  public setFile(file: IAnalyzerFile): void {
    this.files.set(file.path, { file, dirty: true })
  }

  public removeFile(path: string): void {
    this.files.delete(path)
  }

  public addMeta(meta: IMetaDocument): void {
    for (const entry of meta.components ?? []) {
      const existing = this.metaComponents.get(entry.name) ?? { members: new Map<string, IMemberType>(), open: false }

      for (const member of [...(entry.props ?? []), ...(entry.events ?? [])]) {
        existing.members.set(member.name, member)
      }

      existing.open ||= entry.open ?? false
      existing.docs ??= entry.docs
      this.metaComponents.set(entry.name, existing)

      if (entry.controls && entry.controls.length > 0) {
        const controls = this.metaControlNames.get(entry.name) ?? new Set<string>()

        for (const control of entry.controls) {
          controls.add(control)
        }

        this.metaControlNames.set(entry.name, controls)
      }
    }

    for (const entry of meta.converters ?? []) {
      this.metaConverters.set(entry.name, entry.params)
    }

    for (const entry of meta.actions ?? []) {
      this.metaActions.set(entry.name, entry.params)
    }

    for (const entry of meta.themes ?? []) {
      this.metaThemes.set(`${entry.name} ${dimensionKey(entry.dimension)}`, entry)
    }

    for (const entry of meta.qualifiers ?? []) {
      this.metaQualifiers.set(entry.name, entry)
    }
  }

  public getConverters(): IConverterActionInfo[] {
    return this.collectConverterActionInfos("Converter", this.metaConverters)
  }

  public getActions(): IConverterActionInfo[] {
    return this.collectConverterActionInfos("Action", this.metaActions)
  }

  public getComponents(): IComponentInfo[] {
    return [...this.componentInfos.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  public getQualifiers(): IQualifierDefinition[] {
    const byName = new Map<string, IQualifierDefinition>(this.metaQualifiers)

    for (const found of this.discoveredQualifiers) {
      if (found.hasHxName) {
        byName.set(found.name, { name: found.name, args: found.args })
      }
    }

    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  public getThemeTokens(): Map<string, string> {
    const tokens = new Map<string, string>()

    for (const entry of this.metaThemes.values()) {
      for (const [tokenPath, value] of Object.entries(entry.tokens)) {
        tokens.set(tokenPath, value)
      }
    }

    for (const state of this.files.values()) {
      for (const [tokenPath, value] of Object.entries(state.facts?.theme?.tokens ?? {})) {
        tokens.set(tokenPath, value)
      }
    }

    return tokens
  }

  public getControlNames(): Map<string, string[]> {
    const names = new Map<string, Set<string>>()

    for (const [name, controls] of this.metaControlNames) {
      names.set(name, new Set(controls))
    }

    for (const state of this.files.values()) {
      const definition = state.facts?.definition

      if (!definition) {
        continue
      }

      const controls = names.get(state.file.name) ?? new Set<string>()

      for (const control of collectControlNames(definition.children ?? [])) {
        controls.add(control)
      }

      names.set(state.file.name, controls)
    }

    return new Map([...names].map(([name, controls]) => [name, [...controls]]))
  }

  public async analyze(): Promise<IDiagnostic[]> {
    await this.compileDirty()

    const index = this.buildIndex()

    this.discoverClasses(index)
    this.resolveHeaderTypes(index)

    const diagnostics = [...index.diagnostics]
    const boundAtUsage = this.collectBoundAtUsage()

    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts) {
        continue
      }

      if (facts.compileError) {
        diagnostics.push(facts.compileError)

        continue
      }

      if (facts.definition?.children) {
        this.diagnoseUsages(facts.definition.children, state.file.path, index, diagnostics)
        diagnoseStateInference(facts.definition, index, boundAtUsage, state.file.path, diagnostics)
      }
    }

    this.diagnoseThemeReferences(index, diagnostics)
    this.diagnoseStyleReferences(index, diagnostics)
    this.diagnoseStyleScopes(index, diagnostics)
    this.diagnoseStyleState(index, boundAtUsage, diagnostics)

    this.snapshotComponents(index)

    return diagnostics
  }

  private snapshotComponents(index: IIndex): void {
    const docs = new Map<string, string>()

    for (const [name, contract] of this.metaComponents) {
      if (contract.docs) {
        docs.set(name, contract.docs)
      }
    }

    for (const state of this.files.values()) {
      const summary = state.facts?.header?.docs

      if (summary) {
        docs.set(state.file.name, summary)
      }
    }

    // Programmatic components carry docs and a source location (class file).
    const locations = new Map<string, IDiscoveredComponent>()

    for (const component of this.discoveredComponents) {
      locations.set(component.name, component)

      if (component.docs) {
        docs.set(component.name, component.docs)
      }
    }

    this.componentInfos = new Map()

    for (const name of index.components) {
      const declared = index.declared.get(name)
      const info: IComponentInfo = {
        name,
        open: declared?.open ?? false,
        members: [...(declared?.members.values() ?? [])],
      }

      const summary = docs.get(name)

      if (summary) {
        info.docs = summary
      }

      const location = locations.get(name)

      if (location) {
        info.file = location.file
        info.line = location.line
        info.character = location.character
      }

      this.componentInfos.set(name, info)
    }
  }

  private collectBoundAtUsage(): Map<string, Set<string>> {
    const result = new Map<string, Set<string>>()

    const walk = (usages: readonly IComponentUsage[]): void => {
      for (const usage of usages) {
        for (const property of usage.properties ?? []) {
          if (!property.name.includes(".") && property.name !== NAME_ATTRIBUTE) {
            const slots = result.get(usage.tag) ?? new Set<string>()

            slots.add(property.name)
            result.set(usage.tag, slots)
          }
        }

        if (usage.children) {
          walk(usage.children)
        }

        for (const override of usage.overrides ?? []) {
          if (override.children) {
            walk(override.children)
          }
        }
      }
    }

    for (const state of this.files.values()) {
      if (state.facts?.definition?.children) {
        walk(state.facts.definition.children)
      }
    }

    return result
  }

  private async compileDirty(): Promise<void> {
    for (const state of this.files.values()) {
      if (!state.dirty) {
        continue
      }

      state.dirty = false
      state.facts = await compileFacts(state.file)
    }
  }

  private buildIndex(): IIndex {
    const index: IIndex = {
      components: new Set(),
      declared: new Map(),
      converters: new Map(),
      actions: new Map(),
      dictionaries: new Map(),
      configs: new Map(),
      themeTokens: this.getThemeTokens(),
      themes: this.themeLayers(),
      controlNames: new Map(),
      diagnostics: [],
    }

    // Meta components carry pre-resolved member contracts (from a dependency's
    // build): they are recognized as tags and their props are validated here,
    // without re-resolving the dependency's TypeScript sources.
    for (const [name, contract] of this.metaComponents) {
      index.components.add(name)

      const declared = getDeclared(index, name)

      declared.present = true
      declared.open = contract.open

      for (const [memberName, member] of contract.members) {
        declared.members.set(memberName, member)
      }
    }

    for (const [name, controls] of this.metaControlNames) {
      index.controlNames.set(name, new Set(controls))
    }

    for (const [name, params] of this.metaConverters) {
      index.converters.set(name, params)
    }

    for (const [name, params] of this.metaActions) {
      index.actions.set(name, params)
    }

    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts || facts.compileError) {
        continue
      }

      const name = state.file.name

      if (facts.definition) {
        index.components.add(name)

        const controls = index.controlNames.get(name) ?? new Set<string>()

        for (const control of collectControlNames(facts.definition.children ?? [])) {
          controls.add(control)
        }

        index.controlNames.set(name, controls)
      }

      if (facts.dictionaryEntries) {
        const keys = index.dictionaries.get(name) ?? new Set()

        for (const key of Object.keys(facts.dictionaryEntries)) {
          keys.add(key)
        }

        index.dictionaries.set(name, keys)
      }

      if (facts.configEntries) {
        const entries = index.configs.get(name) ?? []

        entries.push(facts.configEntries)
        index.configs.set(name, entries)
      }
    }

    return index
  }

  private themeLayers(): Map<string, IThemeLayers> {
    const themes = new Map<string, IThemeLayers>()

    const layersOf = (name: string): IThemeLayers => {
      const existing = themes.get(name)

      if (existing) {
        return existing
      }

      const created: IThemeLayers = { dependencies: [], workspace: [] }

      themes.set(name, created)

      return created
    }

    for (const entry of this.metaThemes.values()) {
      layersOf(entry.name).dependencies.push(entry)
    }

    for (const state of this.files.values()) {
      const theme = state.facts?.theme

      if (theme) {
        layersOf(state.file.name).workspace.push({ ...theme, path: state.file.path, dimension: state.file.dimension })
      }
    }

    return themes
  }

  private discoverClasses(index: IIndex): void {
    const resolver = this.typeResolver

    if (!resolver) {
      return
    }

    this.discovered = resolver.discover()
    this.discoveredQualifiers = resolver.getQualifiers()
    this.discoveredComponents = resolver.getComponents()

    for (const found of this.discovered) {
      if (!found.hasHxName) {
        index.diagnostics.push(
          createDiagnostic(
            Diagnostics.missingHxName,
            found.file,
            found.className,
            found.className,
            found.base.toLowerCase(),
          ),
        )

        continue
      }

      const pool = found.base === "Converter" ? index.converters : index.actions

      pool.set(found.name, found.params)
    }

    for (const qualifier of this.discoveredQualifiers) {
      if (!qualifier.hasHxName) {
        index.diagnostics.push(
          createDiagnostic(
            Diagnostics.missingHxName,
            qualifier.file,
            qualifier.className,
            qualifier.className,
            "style qualifier",
          ),
        )
      }
    }

    // Programmatic components are recognized tags; their props/events form a
    // closed contract (like a `*.hxm` frontmatter), validated only when declared
    // so a contract-less class stays gradual rather than rejecting every prop.
    for (const component of this.discoveredComponents) {
      if (!component.hasHxName) {
        index.diagnostics.push(
          createDiagnostic(
            Diagnostics.missingHxName,
            component.file,
            component.className,
            component.className,
            "component",
          ),
        )

        continue
      }

      index.components.add(component.name)

      if (component.props.length === 0 && component.events.length === 0) {
        continue
      }

      const declared = getDeclared(index, component.name)

      declared.present = true
      declared.resolvable = true

      for (const member of [...component.props, ...component.events]) {
        declared.members.set(member.name, member)
      }
    }
  }

  private collectConverterActionInfos(
    base: "Converter" | "Action",
    meta: Map<string, IMemberType[]>,
  ): IConverterActionInfo[] {
    const byName = new Map<string, IConverterActionInfo>()

    for (const [name, params] of meta) {
      byName.set(name, { name, params })
    }

    // Discovered classes win over meta entries of the same name and add a
    // source location + docs for go-to-implementation and hover.
    for (const found of this.discovered) {
      if (found.hasHxName && found.base === base) {
        const info: IConverterActionInfo = {
          name: found.name,
          params: found.params,
          file: found.file,
          line: found.line,
          character: found.character,
        }

        if (found.docs) {
          info.docs = found.docs
        }

        byName.set(found.name, info)
      }
    }

    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  private resolveHeaderTypes(index: IIndex): void {
    const resolver = this.typeResolver

    if (!resolver) {
      return
    }

    const requests: ITypeRequest[] = []
    const owners = new Map<string, { name: string; kind: "props" | "events"; file: string; text: string }>()

    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts || facts.compileError || !facts.header) {
        continue
      }

      const dir = path.dirname(state.file.path)

      for (const kind of ["props", "events"] as const) {
        const text = facts.header[kind]

        if (!text) {
          continue
        }

        const id = `${state.file.path}|${kind}`

        requests.push({ id, dir, typeText: text })
        owners.set(id, { name: state.file.name, kind, file: state.file.path, text })
      }
    }

    if (requests.length === 0) {
      return
    }

    const resolved = resolver.resolve(requests)

    for (const [id, owner] of owners) {
      const declared = getDeclared(index, owner.name)

      declared.present = true

      const result = resolved.get(id)

      if (!result || !result.resolved) {
        declared.resolvable = false
        index.diagnostics.push(createDiagnostic(Diagnostics.unresolvedPropsType, owner.file, owner.text, owner.name))

        continue
      }

      for (const member of result.members) {
        declared.members.set(member.name, member)

        if (member.isFunction && owner.kind === "props") {
          index.diagnostics.push(
            createDiagnostic(Diagnostics.functionProp, owner.file, member.name, member.name, owner.name),
          )
        }
      }
    }
  }

  private diagnoseUsages(
    usages: readonly IComponentUsage[],
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    for (const usage of usages) {
      if (!BUILTIN_TAGS.has(usage.tag) && !index.components.has(usage.tag)) {
        diagnostics.push(createDiagnostic(Diagnostics.unknownComponent, file, usage.tag, usage.tag))
      }

      if (usage.tag === EXECUTE_TAG) {
        this.diagnoseExecute(usage, file, index, diagnostics)
      } else {
        const declared = index.declared.get(usage.tag)

        for (const property of usage.properties ?? []) {
          this.diagnoseBinding(property.binding, file, index, diagnostics)

          if (declared?.present && declared.resolvable) {
            diagnoseProp(property, declared, usage.tag, file, index, diagnostics)
          }
        }
      }

      for (const override of usage.overrides ?? []) {
        this.diagnoseOverride(override, file, index, diagnostics)
      }

      if (usage.children) {
        this.diagnoseUsages(usage.children, file, index, diagnostics)
      }
    }
  }

  private diagnoseOverride(
    override: { target: string; binding?: { type: string; value: string }; children?: IComponentUsage[] },
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    const binding = override.binding

    // A bare name resolves directly to a component; dictionary/config forms
    // resolve through their entry values (validated as ordinary references).
    if (binding) {
      if (binding.type === "state" && binding.value && !index.components.has(binding.value)) {
        diagnostics.push(
          createDiagnostic(Diagnostics.unknownOverrideComponent, file, binding.value, binding.value, override.target),
        )
      } else if (binding.type !== "state") {
        this.diagnoseBinding(binding, file, index, diagnostics)
      }
    }

    if (override.children) {
      this.diagnoseUsages(override.children, file, index, diagnostics)
    }
  }

  private diagnoseBinding(
    binding: { type: string; value: string; converters?: string[] },
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    if (binding.converters) {
      this.diagnoseConverters(binding.converters, file, index, diagnostics)
    }

    switch (binding.type) {
      case "dictionary": {
        if (!resolveEntryRef(binding.value, index.dictionaries)) {
          diagnostics.push(
            createDiagnostic(Diagnostics.unknownDictionaryEntry, file, `@${binding.value}`, binding.value),
          )
        }

        break
      }
      case "config": {
        if (!resolveConfigRef(binding.value, index.configs)) {
          diagnostics.push(createDiagnostic(Diagnostics.unknownConfigEntry, file, `#${binding.value}`, binding.value))
        }

        break
      }
    }
  }

  private diagnoseConverters(
    converters: readonly string[],
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    for (const segment of converters) {
      const match = /^([\w$]+)\s*(?:\(([\s\S]*)\))?\s*$/.exec(segment.trim())

      if (!match) {
        continue
      }

      const name = match[1]

      if (!index.converters.has(name)) {
        diagnostics.push(createDiagnostic(Diagnostics.unknownConverter, file, name, name))

        continue
      }

      this.diagnoseNamedArgs(
        match[2] ?? "",
        index.converters.get(name) ?? null,
        name,
        "converter",
        Diagnostics.unknownConverterArgument,
        Diagnostics.missingConverterArgument,
        file,
        index,
        diagnostics,
      )
    }
  }

  private diagnoseNamedArgs(
    argText: string,
    members: IMemberType[] | null,
    ownerName: string,
    ownerKind: string,
    unknownArg: (typeof Diagnostics)[keyof typeof Diagnostics],
    missingArg: (typeof Diagnostics)[keyof typeof Diagnostics],
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    const pairs = parseNamedArgs(argText).map((argument) => ({
      name: argument.name,
      binding: parseBindingExpression(argument.value),
    }))

    this.diagnoseArgBindings(pairs, members, ownerName, ownerKind, unknownArg, missingArg, file, index, diagnostics)
  }

  private diagnoseArgBindings(
    pairs: readonly { name: string; binding: IBindingExpression }[],
    members: IMemberType[] | null,
    ownerName: string,
    ownerKind: string,
    unknownArg: (typeof Diagnostics)[keyof typeof Diagnostics],
    missingArg: (typeof Diagnostics)[keyof typeof Diagnostics],
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    const byName = members ? new Map(members.map((member) => [member.name, member])) : undefined
    const provided = new Set<string>()
    const ownerDesc = `${ownerKind} '${ownerName}'`

    for (const { name, binding } of pairs) {
      provided.add(name)
      this.diagnoseBinding(binding, file, index, diagnostics)

      if (!byName) {
        continue
      }

      const member = byName.get(name)

      if (!member) {
        diagnostics.push(createDiagnostic(unknownArg, file, name, name, ownerName))

        continue
      }

      // A mutable action parameter is in-out: it writes back, so it must bind a
      // writable state/prop path. `readonly` parameters are inputs (any source).
      if (ownerKind === ACTION_OWNER && !member.readonly) {
        if (binding.type !== "state" || !binding.value) {
          diagnostics.push(
            createDiagnostic(Diagnostics.inOutNotWritable, file, name, name, ownerName, formatSource(binding)),
          )
        }

        continue
      }

      diagnoseMemberValue(binding, member, name, ownerDesc, file, index, diagnostics)
    }

    for (const member of members ?? []) {
      if (!member.optional && !provided.has(member.name)) {
        diagnostics.push(createDiagnostic(missingArg, file, member.name, member.name, ownerName))
      }
    }
  }

  private diagnoseExecute(usage: IComponentUsage, file: string, index: IIndex, diagnostics: IDiagnostic[]): void {
    const properties = usage.properties ?? []
    const actionProp = properties.find((property) => property.name === ACTION_ATTRIBUTE)
    const name = actionProp ? extractStaticName(actionProp.binding) : undefined

    if (!name || !IDENTIFIER.test(name)) {
      return
    }

    if (!index.actions.has(name)) {
      diagnostics.push(createDiagnostic(Diagnostics.unknownAction, file, name, name))

      return
    }

    const pairs = properties
      .filter((property) => property !== actionProp && property.name !== NAME_ATTRIBUTE)
      .map((property) => ({ name: property.name, binding: property.binding }))

    this.diagnoseArgBindings(
      pairs,
      index.actions.get(name) ?? null,
      name,
      ACTION_OWNER,
      Diagnostics.unknownActionArgument,
      Diagnostics.missingActionArgument,
      file,
      index,
      diagnostics,
    )
  }

  private diagnoseThemeReferences(index: IIndex, diagnostics: IDiagnostic[]): void {
    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts || facts.compileError) {
        continue
      }

      for (const ref of facts.styleBindings?.theme ?? []) {
        if (!index.themeTokens.has(ref)) {
          diagnostics.push(createDiagnostic(Diagnostics.unknownThemeToken, state.file.path, `{$${ref}}`, `{$${ref}}`))
        }
      }
    }

    diagnoseThemes(index.themes, diagnostics)
  }

  private diagnoseStyleScopes(index: IIndex, diagnostics: IDiagnostic[]): void {
    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts || facts.compileError || !facts.scopePaths) {
        continue
      }

      const controls = index.controlNames.get(state.file.name)

      if (!controls) {
        continue
      }

      for (const path of facts.scopePaths) {
        for (const segment of path) {
          if (
            segment !== ROOT_TAG &&
            !controls.has(segment) &&
            !index.components.has(segment) &&
            !BUILTIN_TAGS.has(segment)
          ) {
            diagnostics.push(
              createDiagnostic(Diagnostics.unknownScopeSegment, state.file.path, segment, segment, path.join(".")),
            )
          }
        }
      }
    }
  }

  private diagnoseStyleState(index: IIndex, boundAtUsage: Map<string, Set<string>>, diagnostics: IDiagnostic[]): void {
    const definitions = new Map<string, IComponentDefinition>()

    for (const state of this.files.values()) {
      if (state.facts?.definition && !state.facts.compileError) {
        definitions.set(state.file.name, state.facts.definition)
      }
    }

    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts || facts.compileError || !facts.styleBindings) {
        continue
      }

      const definition = definitions.get(state.file.name)

      if (!definition) {
        continue
      }

      const { pool, inferable } = buildComponentPool(definition, index, boundAtUsage)

      if (!inferable) {
        continue
      }

      for (const path of facts.styleBindings.state) {
        if (!pool.has(extractRootSegment(path))) {
          diagnostics.push(
            createDiagnostic(Diagnostics.unknownStateBinding, state.file.path, path, path, state.file.name),
          )
        }
      }
    }
  }

  private diagnoseStyleReferences(index: IIndex, diagnostics: IDiagnostic[]): void {
    for (const state of this.files.values()) {
      const bindings = state.facts?.styleBindings

      if (!bindings || state.facts?.compileError) {
        continue
      }

      for (const value of bindings.dictionary) {
        this.diagnoseBinding({ type: "dictionary", value }, state.file.path, index, diagnostics)
      }

      for (const value of bindings.config) {
        this.diagnoseBinding({ type: "config", value }, state.file.path, index, diagnostics)
      }
    }
  }
}

// Each theme is checked against its own base chain under every dimension its
// files name, since a dimension may change a token or the base itself: where a
// theme applies, its aliases must resolve without cycles, and its base must
// exist without leading back to it.
function diagnoseThemes(themes: ReadonlyMap<string, IThemeLayers>, diagnostics: IDiagnostic[]): void {
  const reported = new Set<string>()

  const report = (found: IDiagnostic): void => {
    const key = `${found.code} ${found.file} ${found.subject ?? ""}`

    if (!reported.has(key)) {
      reported.add(key)
      diagnostics.push(found)
    }
  }

  for (const [name, layers] of themes) {
    diagnoseDuplicateThemeFiles(name, layers.workspace, report)

    const own = new Set(layers.workspace.map((file) => file.path))

    if (own.size === 0) {
      continue
    }

    for (const dimension of themeDimensions(layers)) {
      const tokens = resolveThemeChain(name, dimension, themes, [], report)
      const aliasGraph = new Map<string, string[]>()

      for (const [tokenPath, token] of tokens) {
        const refs = collectThemeRefs(token.value)

        aliasGraph.set(
          tokenPath,
          refs.filter((ref) => tokens.has(ref)),
        )

        if (!own.has(token.file)) {
          continue
        }

        for (const ref of refs) {
          if (!tokens.has(ref)) {
            report(createDiagnostic(Diagnostics.unknownThemeToken, token.file!, `{$${ref}}`, `{$${ref}}`))
          }
        }
      }

      for (const tokenPath of findAliasCycles(aliasGraph)) {
        const file = tokens.get(tokenPath)?.file

        if (own.has(file)) {
          report(createDiagnostic(Diagnostics.themeAliasCycle, file!, tokenPath, tokenPath))
        }
      }
    }
  }
}

// The tokens of a theme laid over its whole base chain under one dimension,
// each with the file it comes from.
function resolveThemeChain(
  name: string,
  dimension: IDimension,
  themes: ReadonlyMap<string, IThemeLayers>,
  chain: readonly string[],
  report: (found: IDiagnostic) => void,
): Map<string, IThemeToken> {
  const tokens = new Map<string, IThemeToken>()
  const layers = themes.get(name)

  if (!layers) {
    return tokens
  }

  const files = applyingThemeFiles(layers, dimension)
  const based = files.findLast((file) => file.base !== undefined)
  const base = based?.base

  if (based && base !== undefined) {
    if (base === name || chain.includes(base)) {
      if (based.path) {
        report(
          createDiagnostic(Diagnostics.themeBaseCycle, based.path, base, base, [...chain, name, base].join(" -> ")),
        )
      }
    } else if (!themes.has(base)) {
      if (based.path) {
        report(createDiagnostic(Diagnostics.unknownThemeBase, based.path, base, base, name))
      }
    } else {
      for (const [tokenPath, token] of resolveThemeChain(base, dimension, themes, [...chain, name], report)) {
        tokens.set(tokenPath, token)
      }
    }
  }

  for (const file of files) {
    for (const [tokenPath, value] of Object.entries(file.tokens)) {
      tokens.set(tokenPath, { value, file: file.path })
    }
  }

  return tokens
}

// The files of a theme that apply under a dimension, in the order the runtime
// loader merges them: dependencies below the workspace, each by specificity,
// with an overriding file starting the theme over.
function applyingThemeFiles(layers: IThemeLayers, dimension: IDimension): IThemeFile[] {
  let files: IThemeFile[] = []

  for (const layer of [layers.dependencies, layers.workspace]) {
    const matching = layer
      .filter((file) => Object.keys(file.dimension).every((key) => file.dimension[key] === dimension[key]))
      .sort((left, right) => Object.keys(left.dimension).length - Object.keys(right.dimension).length)

    for (const file of matching) {
      if (file.usage === "override") {
        files = []
      }

      files.push(file)
    }
  }

  return files
}

// The no-dimension case and every dimension a theme's files name.
function themeDimensions(layers: IThemeLayers): IDimension[] {
  const dimensions = new Map<string, IDimension>([["", {}]])

  for (const file of [...layers.dependencies, ...layers.workspace]) {
    dimensions.set(dimensionKey(file.dimension), file.dimension)
  }

  return [...dimensions.values()]
}

function diagnoseDuplicateThemeFiles(
  name: string,
  files: readonly IThemeFile[],
  report: (found: IDiagnostic) => void,
): void {
  const byDimension = new Map<string, IThemeFile[]>()

  for (const file of files) {
    const key = dimensionKey(file.dimension)

    byDimension.set(key, [...(byDimension.get(key) ?? []), file])
  }

  for (const [key, same] of byDimension) {
    if (same.length < 2) {
      continue
    }

    for (const file of same) {
      report(createDiagnostic(Diagnostics.duplicateThemeFile, file.path!, undefined, name, key || "no dimension"))
    }
  }
}

function dimensionKey(dimension: IDimension): string {
  return Object.keys(dimension)
    .sort()
    .map((name) => `${name}=${dimension[name]}`)
    .join(", ")
}

function collectThemeRefs(value: string): string[] {
  const refs: string[] = []

  for (const inner of extractParameters(value)) {
    const binding = parseBindingExpression(inner)

    if (binding.type === "theme") {
      refs.push(binding.value)
    }
  }

  return refs
}

function findAliasCycles(graph: Map<string, string[]>): Set<string> {
  const onCycle = new Set<string>()
  const state = new Map<string, "visiting" | "done">()
  const stack: string[] = []

  const visit = (node: string): void => {
    state.set(node, "visiting")
    stack.push(node)

    for (const next of graph.get(node) ?? []) {
      const seen = state.get(next)

      if (seen === undefined) {
        visit(next)
      } else if (seen === "visiting") {
        for (let i = stack.lastIndexOf(next); i >= 0 && i < stack.length; i++) {
          onCycle.add(stack[i])
        }
      }
    }

    stack.pop()
    state.set(node, "done")
  }

  for (const node of graph.keys()) {
    if (!state.has(node)) {
      visit(node)
    }
  }

  return onCycle
}

function diagnoseStateInference(
  definition: IComponentDefinition,
  index: IIndex,
  boundAtUsage: Map<string, Set<string>>,
  file: string,
  diagnostics: IDiagnostic[],
): void {
  const { pool, inferable, reads } = buildComponentPool(definition, index, boundAtUsage)

  if (!inferable) {
    return
  }

  for (const path of reads) {
    if (!pool.has(extractRootSegment(path))) {
      diagnostics.push(createDiagnostic(Diagnostics.unknownStateBinding, file, path, path, definition.tag))
    }
  }
}

function buildComponentPool(
  definition: IComponentDefinition,
  index: IIndex,
  boundAtUsage: Map<string, Set<string>>,
): { pool: Set<string>; inferable: boolean; reads: string[] } {
  const declared = index.declared.get(definition.tag)?.members
  const pool = new Set<string>()
  const writes = new Set<string>()
  const reads: string[] = []

  collectState(definition.children ?? [], pool, writes, reads)

  const inferable = (declared?.size ?? 0) > 0 || writes.size > 0

  for (const name of declared?.keys() ?? []) {
    pool.add(name)
  }

  for (const slot of boundAtUsage.get(definition.tag) ?? []) {
    pool.add(slot)
  }

  for (const slot of writes) {
    pool.add(slot)
  }

  return { pool, inferable, reads }
}

function collectState(
  usages: readonly IComponentUsage[],
  pool: Set<string>,
  writes: Set<string>,
  reads: string[],
): void {
  for (const usage of usages) {
    if (usage.name) {
      pool.add(usage.name)
    }

    for (const property of usage.properties ?? []) {
      const binding = property.binding

      if (binding.type !== "state" || !binding.value) {
        continue
      }

      if (property.name.includes(".") || property.name.includes(":")) {
        // Dotted/control-addressed names (event captures, remote captures) are
        // not data reads: their value is a state slot the component writes.
        writes.add(extractRootSegment(binding.value))
      } else if (property.name !== NAME_ATTRIBUTE) {
        reads.push(binding.value)
      }
    }

    if (usage.children) {
      collectState(usage.children, pool, writes, reads)
    }

    for (const override of usage.overrides ?? []) {
      if (override.children) {
        collectState(override.children, pool, writes, reads)
      }
    }
  }
}

function extractRootSegment(path: string): string {
  const match = /^[^.:]+/.exec(path)

  return match ? match[0] : path
}

function diagnoseProp(
  property: IComponentProperty,
  declared: IDeclared,
  tag: string,
  file: string,
  index: IIndex,
  diagnostics: IDiagnostic[],
): void {
  const name = property.name

  // Control-addressed (`ctrl:prop`), dotted event captures (`click.type`) and
  // the framework `name` attribute are not component props.
  if (name === NAME_ATTRIBUTE || name.includes(":") || name.includes(".")) {
    return
  }

  const member = declared.members.get(name)

  if (!member) {
    // Open components (native elements) allow attributes beyond their
    // enumerated contract (`class`, `data-*`, `aria-*`, ...).
    if (!declared.open) {
      diagnostics.push(createDiagnostic(Diagnostics.unknownProp, file, name, name, tag))
    }

    return
  }

  diagnoseMemberValue(property.binding, member, name, `<${tag}>`, file, index, diagnostics)
}

function diagnoseMemberValue(
  binding: IBindingExpression,
  member: IMemberType,
  memberName: string,
  ownerDesc: string,
  file: string,
  index: IIndex,
  diagnostics: IDiagnostic[],
): void {
  if (binding.converters?.length) {
    return
  }

  const expected = member.kind === "enum" ? "string" : member.kind

  if (expected === "string" || expected === "number" || expected === "boolean") {
    const source = inferSourceScalarKind(binding, index)

    if (source !== undefined && source !== expected) {
      diagnostics.push(
        createDiagnostic(
          Diagnostics.valueKindMismatch,
          file,
          extractSourceSubject(binding),
          formatSource(binding),
          memberName,
          ownerDesc,
          expected,
          source,
        ),
      )

      return
    }
  }

  const bad = findOutOfEnumValue(binding, member)

  if (bad !== undefined) {
    diagnostics.push(
      createDiagnostic(
        Diagnostics.propTypeMismatch,
        file,
        bad,
        bad,
        memberName,
        ownerDesc,
        member.enumValues!.join(" | "),
      ),
    )
  }
}

function extractStaticName(binding: IBindingExpression): string | undefined {
  if (binding.type !== "literal") {
    return undefined
  }

  const value: unknown = tryParseJson(binding.value)

  return typeof value === "string" ? value.trim() : undefined
}

function findOutOfEnumValue(binding: IBindingExpression, member: IMemberType): string | undefined {
  if (member.kind !== "enum" || !member.enumValues || binding.type !== "literal") {
    return undefined
  }

  const value: unknown = tryParseJson(binding.value)

  return typeof value === "string" && !member.enumValues.includes(value) ? value : undefined
}

function inferSourceScalarKind(
  binding: IBindingExpression,
  index: IIndex,
): "string" | "number" | "boolean" | undefined {
  switch (binding.type) {
    case "literal":
      return inferScalarKind(tryParseJson(binding.value))
    case "dictionary":
      return "string"
    case "config":
      return inferScalarKind(resolveConfigValue(binding.value, index.configs))
    default:
      return undefined
  }
}

function inferScalarKind(value: unknown): "string" | "number" | "boolean" | undefined {
  const type = typeof value

  return type === "string" || type === "number" || type === "boolean" ? type : undefined
}

function resolveConfigValue(ref: string, index: Map<string, IConfigEntryDefinition[]>): unknown {
  const splitIndex = ref.lastIndexOf(ENTRY_SEPARATOR)

  if (splitIndex <= 0) {
    return undefined
  }

  const key = ref.slice(splitIndex + 1)

  for (const object of index.get(ref.slice(0, splitIndex)) ?? []) {
    if (key in object) {
      return object[key]
    }
  }

  return undefined
}

function extractSourceSubject(binding: IBindingExpression): string {
  if (binding.type === "literal") {
    const value: unknown = tryParseJson(binding.value)

    return typeof value === "string" ? value : binding.value
  }

  return formatSource(binding)
}

function formatSource(binding: IBindingExpression): string {
  switch (binding.type) {
    case "literal": {
      const value: unknown = tryParseJson(binding.value)

      return typeof value === "string" ? `'${value}'` : binding.value
    }
    case "dictionary":
      return `@${binding.value}`
    case "config":
      return `#${binding.value}`
    default:
      return binding.value
  }
}

function parseNamedArgs(input: string): { name: string; value: string }[] {
  const result: { name: string; value: string }[] = []

  for (const argument of splitArguments(input)) {
    const colon = argument.indexOf(":")

    if (colon > 0) {
      result.push({ name: argument.slice(0, colon).trim(), value: argument.slice(colon + 1).trim() })
    }
  }

  return result
}

async function compileFacts(file: IAnalyzerFile): Promise<IFileFacts> {
  try {
    switch (file.ext) {
      case EXT_TEMPLATE: {
        const compiler = new ComponentCompiler()
        const definition = await compiler.compile(file.source, file.dimension, { name: file.name })

        const facts: IFileFacts = { definition }
        const header = compiler.compileHeader(file.source)

        if (header) {
          facts.header = header
        }

        return facts
      }
      case EXT_DICTIONARY: {
        const definition = await new DictionaryCompiler().compile(file.source, file.dimension, { name: file.name })

        return { dictionaryEntries: definition.entries }
      }
      case EXT_CONFIG: {
        const definition = await new ConfigCompiler().compile(file.source, file.dimension, { name: file.name })

        return { configEntries: definition.entries }
      }
      case EXT_THEME: {
        const definition = await new ThemeCompiler().compile(file.source, file.dimension, { name: file.name })
        const theme: IThemeFacts = { tokens: flattenThemeTokens(definition.tokens) }

        if (definition.usage) {
          theme.usage = definition.usage
        }

        if (definition.base) {
          theme.base = definition.base
        }

        return { theme }
      }
      case EXT_STYLE: {
        const definition = await new StyleCompiler().compile(file.source, file.dimension, { name: file.name })

        return { styleBindings: collectStyleBindings(definition), scopePaths: collectScopePaths(definition) }
      }
      default:
        return {}
    }
  } catch (error) {
    const code = (error as { code?: string }).code ?? "HX_ANALYZER_0000"

    return {
      compileError: {
        code,
        severity: "error",
        message: (error as Error).message || code,
        file: file.path,
      },
    }
  }
}

function collectScopePaths(definition: IStyleDefinition): string[][] {
  const seen = new Set<string>()
  const paths: string[][] = []

  for (const key of Object.keys(definition.rules)) {
    for (const usage of parseRuleKey(key)) {
      const forPath = usage.name === "Style" ? usage.args["for"] : undefined

      if (forPath && !seen.has(forPath)) {
        seen.add(forPath)
        paths.push(forPath.split("."))
      }
    }
  }

  return paths
}

function collectStyleBindings(definition: IStyleDefinition): IStyleBindings {
  const buckets: Record<IBindingExpression["type"], Set<string>> = {
    theme: new Set(),
    state: new Set(),
    dictionary: new Set(),
    config: new Set(),
    literal: new Set(),
  }

  const addFrom = (value: string): void => {
    for (const inner of extractParameters(value)) {
      const binding = parseBindingExpression(inner)

      if (binding.value) {
        buckets[binding.type].add(binding.value)
      }
    }
  }

  for (const [key, declarations] of Object.entries(definition.rules)) {
    for (const usage of parseRuleKey(key)) {
      for (const argValue of Object.values(usage.args)) {
        addFrom(argValue)
      }

      if (usage.positional) {
        addFrom(usage.positional)
      }
    }

    for (const value of Object.values(declarations)) {
      addFrom(value)
    }
  }

  for (const frames of Object.values(definition.keyframes ?? {})) {
    for (const declarations of Object.values(frames)) {
      for (const value of Object.values(declarations)) {
        addFrom(value)
      }
    }
  }

  return {
    theme: [...buckets.theme],
    state: [...buckets.state],
    dictionary: [...buckets.dictionary],
    config: [...buckets.config],
  }
}

function getDeclared(index: IIndex, name: string): IDeclared {
  let declared = index.declared.get(name)

  if (!declared) {
    declared = { members: new Map(), present: false, resolvable: true, open: false }
    index.declared.set(name, declared)
  }

  return declared
}

function resolveEntryRef(ref: string, index: Map<string, Set<string>>): boolean {
  const splitIndex = ref.lastIndexOf(ENTRY_SEPARATOR)

  if (splitIndex <= 0) {
    return false
  }

  return index.get(ref.slice(0, splitIndex))?.has(ref.slice(splitIndex + 1)) ?? false
}

function resolveConfigRef(ref: string, index: Map<string, IConfigEntryDefinition[]>): boolean {
  const splitIndex = ref.lastIndexOf(ENTRY_SEPARATOR)

  if (splitIndex <= 0) {
    return false
  }

  const entries = index.get(ref.slice(0, splitIndex))
  const key = ref.slice(splitIndex + 1)

  return entries?.some((object) => key in object) ?? false
}

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function createDiagnostic(
  template: { code: string; severity: IDiagnostic["severity"]; message: string },
  file: string,
  subject: string | undefined,
  ...args: string[]
): IDiagnostic {
  let message = template.message

  args.forEach((arg, index) => {
    message = message.replaceAll(`{${index}}`, arg)
  })

  const result: IDiagnostic = { code: template.code, severity: template.severity, message, file }

  if (subject) {
    result.subject = subject
  }

  return result
}

function splitArguments(input: string): string[] {
  const result: string[] = []
  let depth = 0
  let quoted = false
  let start = 0

  for (let i = 0; i < input.length; i++) {
    const ch = input.charAt(i)

    if (ch === "'") {
      quoted = !quoted
    } else if (!quoted && ch === "(") {
      depth++
    } else if (!quoted && ch === ")") {
      if (depth > 0) {
        depth--
      }
    } else if (!quoted && depth === 0 && ch === ",") {
      result.push(input.slice(start, i))
      start = i + 1
    }
  }

  result.push(input.slice(start))

  return result.map((part) => part.trim()).filter(Boolean)
}
