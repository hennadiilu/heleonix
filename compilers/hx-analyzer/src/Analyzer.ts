import path from "node:path"
import type { INodeLocation } from "@heleonix/hx-compiler-core"
import { ComponentCompiler } from "@heleonix/hx-compiler-components"
import { ConfigCompiler } from "@heleonix/hx-compiler-configs"
import { DictionaryCompiler } from "@heleonix/hx-compiler-dictionaries"
import { StyleCompiler } from "@heleonix/hx-compiler-styles"
import { ThemeCompiler } from "@heleonix/hx-compiler-themes"
import {
  BUILTIN_TAGS,
  COMPONENT_PROPERTY_SEPARATOR,
  EVENT_PATH_PATTERN,
  CONTROL_WILDCARD,
  HANDLED_EVENT_PATTERN,
  HANDLED_PROPERTY_PATTERN,
  EXT_CONFIG,
  EXT_DICTIONARY,
  EXT_STYLE,
  EXT_TEMPLATE,
  EXT_THEME,
  NAME_ATTRIBUTE,
  OVERRIDE_PROPERTY,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  PROPERTY_PATH_PATTERN,
  ROOT_TAG,
  collectComponentParts,
  matchHandledControls,
  splitHandledPath,
  collectControlNames,
  extractParameters,
  flattenThemeTokens,
  parseBindingExpression,
  parseRuleKey,
  formatQualifierName,
  SCOPE_QUALIFIER,
  stringifyQualifierUsage,
  TIMELINE_PROPERTIES,
  TextProperties,
} from "@heleonix/hx-language"
import type {
  IBindingExpression,
  IComponentDefinition,
  IComponentHeader,
  IComponentMetaEntry,
  IComponentOverride,
  IComponentPartMetaEntry,
  IComponentUsage,
  IConfigEntryDefinition,
  IConverterActionMetaEntry,
  IDictionaryEntryDefinition,
  IDocsEntry,
  IMetaDocument,
  IQualifierDefinition,
  IQualifierUsage,
  IStyleDefinition,
  IThemeMetaEntry,
} from "@heleonix/hx-language"
import { Diagnostics } from "./Diagnostics"
import { createDiagnostic } from "./createDiagnostic"
import { diagnoseThemes } from "./diagnoseThemes"
import { formatDimensionKey } from "./formatDimensionKey"
import type { IAnalyzerFile } from "./IAnalyzerFile"
import type { IComponentContract } from "./IComponentContract"
import type { IComponentInfo } from "./IComponentInfo"
import type { IConverterActionInfo } from "./IConverterActionInfo"
import type { IConverterContract } from "./IConverterContract"
import type { IDiagnostic } from "./IDiagnostic"
import type { IDiscoveredComponent } from "./IDiscoveredComponent"
import type { IDiscoveredQualifier } from "./IDiscoveredQualifier"
import type { IManifestEntries } from "./IManifestEntries"
import type { IMemberType } from "./IMemberType"
import type { IResolvedType } from "./IResolvedType"
import type { IStateSlot } from "./IStateSlot"
import type { IThemeFile } from "./IThemeFile"
import type { ITypedStatePath } from "./ITypedStatePath"
import type { IThemeLayers } from "./IThemeLayers"
import type { ITypeProgramHost } from "./ITypeProgramHost"
import type { ITypeRequest } from "./ITypeRequest"
import type { ITypeResolution } from "./ITypeResolution"
import type { IUsageFacts } from "./IUsageFacts"
import { readConverterCall } from "./readConverterCall"
import { StateTyping } from "./StateTyping"
import { TypeResolver } from "./TypeResolver"
import { UsageClassifier } from "./UsageClassifier"

// Namespace separator of dotted reference paths (`Buttons.save`).
const ENTRY_SEPARATOR = "."

// Builtins that render or listen, so they mean nothing among a handler's statements.
const NON_STATEMENT_TAGS: ReadonlySet<string> = new Set(["Content", "Children", "List", "OnAdding", "OnDestroying"])

const EVENT_PATH = new RegExp(`^${EVENT_PATH_PATTERN}$`)

const PROPERTY_PATH = new RegExp(`^${PROPERTY_PATH_PATTERN}$`)

const HANDLED_EVENT = new RegExp(`^${HANDLED_EVENT_PATTERN}$`)

const HANDLED_PROPERTY = new RegExp(`^${HANDLED_PROPERTY_PATTERN}$`)

type LocationPart = "name" | "value" | "nameAttribute"

interface IFileState {
  file: IAnalyzerFile
  dirty: boolean
  facts?: IFileFacts
}

interface IFileFacts {
  docs?: IDocsEntry
  definition?: IComponentDefinition
  header?: IComponentHeader
  dictionaryEntries?: IDictionaryEntryDefinition
  // Dictionary files: the entries their values reference, and each entry's state parameters.
  dictionaryReferences?: string[]
  dictionaryParameters?: Map<string, string[]>
  configEntries?: IConfigEntryDefinition
  theme?: Omit<IThemeFile, "path" | "dimension">
  style?: IStyleFacts
  compileError?: IDiagnostic
}

interface IStyleFacts {
  // Every `{...}` binding source, by kind - from qualifier arguments,
  // declaration values and keyframe values.
  bindings: Record<"theme" | "state" | "dictionary" | "config", string[]>
  // The `@hx-style(for: ...)` scope paths, each split into segments.
  scopePaths: string[][]
  // Each rule key's qualifier usages, and whether its rules start an animation
  // or a transition (a theme group it applies may).
  keys: { usages: IQualifierUsage[]; animates: boolean }[]
  // Whether a rule declares a transition.
  transitions: boolean
}

interface IMetaComponent extends IComponentContract {
  docs?: string
}

interface IHeaderOwner {
  name: string
  kind: "props" | "events"
  file: string
  text: string
}

interface IIndex {
  components: Set<string>
  contracts: Map<string, IComponentContract>
  converters: Map<string, IConverterContract>
  actions: Map<string, IMemberType[]>
  dictionaries: Map<string, Set<string>>
  configs: Map<string, IConfigEntryDefinition[]>
  // Every theme's tokens together (workspace + dependency meta): the
  // `{$...}`-addressable dot-path -> leaf value a style may read, since a style
  // does not know which theme will be active.
  themeTokens: Map<string, string>
  // Theme name -> its files, for checking each theme against its own base chain.
  themes: Map<string, IThemeLayers>
  // Component name -> every control name in its definition tree, for resolving
  // `@hx-style(for: ...)` scope segments.
  controlNames: Map<string, Set<string>>
  // Component name -> what its templates (every dimension's) build in their own
  // scope, for resolving override targets. Absent when unknown.
  parts: Map<string, IComponentPartMetaEntry[]>
  // Dictionary entry (`Name.entry`) -> the templates reading it, by template or style.
  referrers: Map<string, Set<string>>
  diagnostics: IDiagnostic[]
}

export class Analyzer {
  private readonly files = new Map<string, IFileState>()

  // Where every compiled template node is written, so findings point at it.
  private readonly locations = new WeakMap<object, INodeLocation>()

  private readonly metaComponents = new Map<string, IMetaComponent>()

  // Control names delivered per component by dependency meta (any source), so
  // scope paths over externally-sourced components validate like workspace ones.
  private readonly metaControlNames = new Map<string, Set<string>>()

  // Parts delivered per component by dependency meta (any source), so override
  // targets into externally-sourced components validate like workspace ones.
  private readonly metaParts = new Map<string, IComponentPartMetaEntry[]>()

  private readonly metaConverters = new Map<string, IConverterContract>()

  private readonly metaActions = new Map<string, IMemberType[]>()

  // Theme files delivered by dependencies (`hx.meta.json`), by name and dimension.
  private readonly metaThemes = new Map<string, IThemeMetaEntry>()

  // Style-qualifier contracts delivered by dependencies (`hx.meta.json`).
  private readonly metaQualifiers = new Map<string, IQualifierDefinition>()

  // Kept across analyses so each project's program and what it resolved
  // survive - the hot path when the language server re-analyzes on each edit.
  private typeResolver?: TypeResolver

  // What the most recent analysis found, kept for editors' and manifests' queries between analyses.
  private resolution?: ITypeResolution

  private typing?: StateTyping

  private stateScopes = new Map<string, IStateSlot[]>()

  private templateParts = new Map<string, IComponentPartMetaEntry[]>()

  private controls = new Map<string, Map<string, string[]>>()

  private tags = new Map<string, string[]>()

  private controlNames = new Map<string, string[]>()

  private themeTokens = new Map<string, string>()

  private components: IComponentInfo[] = []

  private converters: IConverterActionInfo[] = []

  private actions: IConverterActionInfo[] = []

  private qualifiers: IQualifierDefinition[] = []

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
      const existing = this.metaComponents.get(entry.name) ?? createContract()

      for (const member of entry.props ?? []) {
        existing.members.set(member.name, member)
      }

      for (const event of [...(meta.events ?? []), ...(entry.events ?? [])]) {
        existing.members.set(event.name, event)
        existing.events.set(event.name, event)
      }

      existing.open ||= entry.open ?? false
      existing.handler ||= entry.handler ?? false
      existing.statement ||= entry.statement ?? false
      existing.declares ||= entry.props !== undefined || entry.events !== undefined || entry.open === true
      existing.docs ??= entry.docs
      existing.typeParameters ??= entry.typeParameters
      this.metaComponents.set(entry.name, existing)

      if (entry.parts) {
        this.metaParts.set(entry.name, mergeParts(this.metaParts.get(entry.name), entry.parts))
      }

      if (entry.controls && entry.controls.length > 0) {
        const controls = this.metaControlNames.get(entry.name) ?? new Set<string>()

        for (const control of entry.controls) {
          controls.add(control)
        }

        this.metaControlNames.set(entry.name, controls)
      }
    }

    for (const entry of meta.converters ?? []) {
      this.metaConverters.set(entry.name, { params: entry.params, value: entry.value, result: entry.result })
    }

    for (const entry of meta.actions ?? []) {
      this.metaActions.set(entry.name, entry.params)
    }

    for (const entry of meta.themes ?? []) {
      this.metaThemes.set(`${entry.name} ${formatDimensionKey(entry.dimension)}`, entry)
    }

    for (const entry of meta.qualifiers ?? []) {
      this.metaQualifiers.set(entry.name, entry)
    }
  }

  public getConverters(): IConverterActionInfo[] {
    return this.converters
  }

  public getActions(): IConverterActionInfo[] {
    return this.actions
  }

  public getComponents(): IComponentInfo[] {
    return this.components
  }

  public getQualifiers(): IQualifierDefinition[] {
    return this.qualifiers
  }

  public getThemeTokens(): Map<string, string> {
    return this.themeTokens
  }

  /**
   * Every template's state, typed - by template name, and by `joinStateScopeKey` for an inline override's template -
   * as of the most recent analysis.
   */
  public getStateScopes(): Map<string, IStateSlot[]> {
    return this.stateScopes
  }

  /** What each template file builds and what each part is given, typed, as of the most recent analysis. */
  public getTemplateParts(): Map<string, IComponentPartMetaEntry[]> {
    return this.templateParts
  }

  public getControlNames(): Map<string, string[]> {
    return this.controlNames
  }

  /**
   * What the package's own sources and classes declare, as its manifest lists it, as of the most recent analysis:
   * every template - contract or not, a declared contract even when empty - with its typed parts, the classes declaring
   * their names, and its themes and docs.
   */
  public collectManifest(): IManifestEntries {
    const manifest: IManifestEntries = {
      docs: [],
      components: [],
      converters: [],
      actions: [],
      themes: [],
      qualifiers: [],
    }

    for (const state of this.files.values()) {
      const { file, facts } = state

      if (facts?.docs) {
        manifest.docs.push(facts.docs)
      }

      if (facts?.definition && !facts.compileError) {
        const entry: IComponentMetaEntry = { name: file.name, dimension: file.dimension }
        const controls = collectControlNames(facts.definition.children ?? [])

        if (facts.header?.docs) {
          entry.docs = facts.header.docs
        }

        for (const kind of ["props", "events"] as const) {
          const type = this.resolution?.types.get(`${file.path}|${kind}`)

          if (type?.resolved) {
            entry[kind] = type.members
          }
        }

        if (controls.length > 0) {
          entry.controls = controls
        }

        entry.parts = this.templateParts.get(file.path) ?? []
        manifest.components.push(entry)
      }

      if (facts?.theme) {
        manifest.themes.push({ name: file.name, dimension: file.dimension, ...facts.theme })
      }
    }

    for (const found of this.resolution?.classes ?? []) {
      if (found.hasHxName) {
        const entry: IConverterActionMetaEntry = { name: found.name, params: found.params }

        if (found.value) {
          entry.value = found.value
        }

        if (found.result) {
          entry.result = found.result
        }

        ;(found.base === "Converter" ? manifest.converters : manifest.actions).push(entry)
      }
    }

    for (const found of this.resolution?.qualifiers ?? []) {
      if (found.hasHxName) {
        manifest.qualifiers.push(formatQualifierEntry(found))
      }
    }

    for (const found of this.resolution?.components ?? []) {
      if (found.hasHxName) {
        manifest.components.push(formatComponentEntry(found))
      }
    }

    return manifest
  }

  /**
   * The named controls each state scope builds (keyed as `getStateScopes`, a component no workspace template defines
   * by its name), with the tags of the components standing there.
   */
  public getControls(): Map<string, Map<string, string[]>> {
    return this.controls
  }

  /** The tags of the components each state scope builds, named or not, keyed as `getControls`. */
  public getTags(): Map<string, string[]> {
    return this.tags
  }

  /**
   * The type of a path read in a state scope - its own state's, member by member, or a control's property
   * (`card:title`) - with its docs and where its state's type comes from; `undefined` when a segment is not known.
   */
  public typeStatePath(key: string, statePath: string): ITypedStatePath | undefined {
    return this.typing?.typePath(key, statePath)
  }

  public async analyze(): Promise<IDiagnostic[]> {
    await this.compileDirty()

    const index = this.buildIndex()

    this.resolveTypes(index)

    const usages = new UsageClassifier(index.contracts)
    const programmatic = new Set(this.resolution?.components.map((component) => component.name))
    const diagnostics = [...index.diagnostics]

    for (const state of this.files.values()) {
      const facts = state.facts

      if (facts?.compileError) {
        diagnostics.push(facts.compileError)

        continue
      }

      const definition = facts?.definition

      if (!definition) {
        continue
      }

      const file = state.file.path
      const children = definition.children ?? []

      if (BUILTIN_TAGS.has(definition.tag)) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.reservedComponentName, file, `<${ROOT_TAG}`, definition.tag),
            definition,
            "name",
          ),
        )
      }

      this.diagnoseUsages(children, state.file.name, file, index, usages, diagnostics)
      this.diagnoseDuplicateNames(children, definition.tag, file, diagnostics)
      this.diagnoseHandlers(children, file, index, usages, programmatic, diagnostics)
    }

    const typing = this.typeState(index, usages)

    diagnoseThemes(index.themes, diagnostics)
    this.diagnoseStyles(index, typing, diagnostics)
    this.diagnoseDictionaries(index, typing, diagnostics)

    diagnostics.push(...typing.diagnose())
    this.keepSnapshot(index, typing)

    return diagnostics
  }

  private typeState(index: IIndex, usages: UsageClassifier): StateTyping {
    const templates: { name: string; file: string; usages: readonly IComponentUsage[] }[] = []

    for (const state of this.files.values()) {
      const definition = state.facts?.compileError ? undefined : state.facts?.definition

      if (definition) {
        templates.push({ name: state.file.name, file: state.file.path, usages: definition.children ?? [] })
      }
    }

    return new StateTyping({
      templates,
      contracts: index.contracts,
      parts: index.parts,
      converters: index.converters,
      actions: index.actions,
      usages,
      readConfigValue: (reference) => resolveConfigValue(reference, index.configs),
      locate: (diagnostic, node, part) => this.locate(diagnostic, node, part),
    })
  }

  private keepSnapshot(index: IIndex, typing: StateTyping): void {
    this.typing = typing
    this.stateScopes = typing.collectScopes()
    this.templateParts = typing.collectTemplateParts()
    this.controls = typing.collectControls()
    this.tags = typing.collectTags()
    this.controlNames = new Map([...index.controlNames].map(([name, controls]) => [name, [...controls]]))
    this.themeTokens = index.themeTokens
    this.components = this.collectComponentInfos(index, typing.collectRaisedEvents())
    this.converters = this.collectConverterActionInfos("Converter", this.metaConverters, (contract) => contract.params)
    this.actions = this.collectConverterActionInfos("Action", this.metaActions, (params) => params)
    this.qualifiers = this.collectQualifiers()
  }

  private collectComponentInfos(index: IIndex, raised: ReadonlyMap<string, IMemberType[]>): IComponentInfo[] {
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
    const located = new Map(this.resolution?.components.map((component) => [component.name, component]))

    for (const component of located.values()) {
      if (component.docs) {
        docs.set(component.name, component.docs)
      }
    }

    const infos: IComponentInfo[] = []

    for (const name of index.components) {
      const contract = index.contracts.get(name)
      const info: IComponentInfo = {
        name,
        open: contract?.open ?? false,
        members: [...(contract?.members.values() ?? [])],
        events: [
          ...(contract?.events.values() ?? []),
          ...(raised.get(name) ?? []).filter((event) => !contract?.events.has(event.name)),
        ],
      }

      const summary = docs.get(name)

      if (summary) {
        info.docs = summary
      }

      const location = located.get(name)

      if (location) {
        info.file = location.file
        info.line = location.line
        info.character = location.character
      }

      infos.push(info)
    }

    return infos.sort((a, b) => a.name.localeCompare(b.name))
  }

  private collectQualifiers(): IQualifierDefinition[] {
    const byName = new Map<string, IQualifierDefinition>(this.metaQualifiers)

    for (const found of this.resolution?.qualifiers ?? []) {
      if (found.hasHxName) {
        byName.set(found.name, formatQualifierEntry(found))
      }
    }

    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  // Discovered classes win over meta entries of the same name and add a source
  // location + docs for go-to-implementation and hover.
  private collectConverterActionInfos<T>(
    base: "Converter" | "Action",
    meta: ReadonlyMap<string, T>,
    readParams: (entry: T) => IMemberType[],
  ): IConverterActionInfo[] {
    const byName = new Map<string, IConverterActionInfo>()

    for (const [name, entry] of meta) {
      byName.set(name, { name, params: readParams(entry) })
    }

    for (const found of this.resolution?.classes ?? []) {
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

  private async compileDirty(): Promise<void> {
    for (const state of this.files.values()) {
      if (!state.dirty) {
        continue
      }

      state.dirty = false
      state.facts = await compileFacts(state.file, this.locations)
    }
  }

  private buildIndex(): IIndex {
    const index: IIndex = {
      components: new Set(),
      contracts: new Map(),
      converters: new Map(this.metaConverters),
      actions: new Map(this.metaActions),
      dictionaries: new Map(),
      configs: new Map(),
      themeTokens: this.collectThemeTokens(),
      themes: this.collectThemeLayers(),
      controlNames: new Map(),
      parts: new Map(),
      referrers: new Map(),
      diagnostics: [],
    }

    // Meta components carry pre-resolved member contracts (from a dependency's
    // build): they are recognized as tags and their props are validated here,
    // without re-resolving the dependency's TypeScript sources.
    for (const [name, meta] of this.metaComponents) {
      const contract = getContract(index, name)

      index.components.add(name)
      contract.declares = meta.declares
      contract.open = meta.open
      contract.handler = meta.handler
      contract.statement = meta.statement
      contract.typeParameters = meta.typeParameters

      for (const [memberName, member] of meta.members) {
        contract.members.set(memberName, member)
      }

      for (const [eventName, event] of meta.events) {
        contract.events.set(eventName, event)
      }
    }

    for (const [name, controls] of this.metaControlNames) {
      index.controlNames.set(name, new Set(controls))
    }

    for (const [name, parts] of this.metaParts) {
      addParts(index, name, parts)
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
        addParts(index, name, collectComponentParts(facts.definition.children ?? []))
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

  private collectThemeTokens(): Map<string, string> {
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

  private collectThemeLayers(): Map<string, IThemeLayers> {
    const themes = new Map<string, IThemeLayers>()

    const layersOf = (name: string): IThemeLayers => {
      let layers = themes.get(name)

      if (!layers) {
        layers = { dependencies: [], workspace: [] }
        themes.set(name, layers)
      }

      return layers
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

  // One resolution per analysis: the classes the projects declare and every
  // template's `props:`/`events:` text, typed by the program of its project.
  private resolveTypes(index: IIndex): void {
    if (!this.typeResolver) {
      this.resolution = undefined

      return
    }

    const requests: ITypeRequest[] = []
    const owners = new Map<string, IHeaderOwner>()

    for (const state of this.files.values()) {
      const header = state.facts?.compileError ? undefined : state.facts?.header

      for (const kind of ["props", "events"] as const) {
        const text = header?.[kind]

        if (text) {
          const id = `${state.file.path}|${kind}`

          requests.push({ id, dir: path.dirname(state.file.path), typeText: text })
          owners.set(id, { name: state.file.name, kind, file: state.file.path, text })
        }
      }
    }

    this.resolution = this.typeResolver.resolve(requests)
    this.registerClasses(this.resolution, index)
    this.registerHeaderTypes(this.resolution.types, owners, index)
  }

  private registerClasses(resolution: ITypeResolution, index: IIndex): void {
    const reportMissingName = (
      found: { file: string; className: string; line: number; character: number },
      kind: string,
    ): void => {
      index.diagnostics.push({
        ...createDiagnostic(Diagnostics.missingHxName, found.file, found.className, found.className, kind),
        line: found.line,
        character: found.character,
      })
    }

    for (const found of resolution.classes) {
      if (!found.hasHxName) {
        reportMissingName(found, found.base.toLowerCase())
      } else if (found.base === "Converter") {
        index.converters.set(found.name, { params: found.params, value: found.value, result: found.result })
      } else {
        index.actions.set(found.name, found.params)
      }
    }

    for (const qualifier of resolution.qualifiers) {
      if (!qualifier.hasHxName) {
        reportMissingName(qualifier, "style qualifier")
      }
    }

    // Programmatic components are recognized tags; their props/events form a
    // closed contract (like a `*.hxm` frontmatter), validated only when declared
    // so a contract-less class stays gradual rather than rejecting every prop.
    for (const component of resolution.components) {
      if (!component.hasHxName) {
        reportMissingName(component, "component")

        continue
      }

      const contract = getContract(index, component.name)

      index.components.add(component.name)
      contract.handler = component.handler
      contract.statement = component.statement

      if (component.parts) {
        addParts(index, component.name, component.parts)
      }

      if (component.typeParameters) {
        contract.typeParameters = component.typeParameters
      }

      for (const member of component.functionProps) {
        index.diagnostics.push({
          ...createDiagnostic(Diagnostics.functionProp, member.file, member.name, member.path, component.name),
          line: member.line,
          character: member.character,
        })
      }

      if (component.props.length === 0 && component.events.length === 0 && !component.open) {
        continue
      }

      contract.declares = true
      contract.open = component.open

      for (const member of [...component.props, ...component.events]) {
        contract.members.set(member.name, member)
      }

      for (const event of component.events) {
        contract.events.set(event.name, event)
      }
    }
  }

  // A header whose text does not resolve leaves its component unchecked rather
  // than every usage reported.
  private registerHeaderTypes(
    types: ReadonlyMap<string, IResolvedType>,
    owners: ReadonlyMap<string, IHeaderOwner>,
    index: IIndex,
  ): void {
    const unresolved = new Set<string>()

    for (const [id, owner] of owners) {
      const contract = getContract(index, owner.name)
      const result = types.get(id)

      if (!result?.resolved) {
        unresolved.add(owner.name)
        index.diagnostics.push(
          this.locateInHeader(
            createDiagnostic(Diagnostics.unresolvedPropsType, owner.file, owner.text, owner.name),
            owner.text,
          ),
        )

        continue
      }

      contract.declares = true

      for (const member of result.members) {
        contract.members.set(member.name, member)

        if (owner.kind === "events") {
          contract.events.set(member.name, member)
        }
      }

      for (const functionPath of owner.kind === "props" ? (result.functions ?? []) : []) {
        const subject = functionPath.split(PROPERTY_NAME_SEGMENT_SEPARATOR)[0].replace(/\[\]$/, "")

        index.diagnostics.push(
          this.locateInHeader(
            createDiagnostic(Diagnostics.functionProp, owner.file, subject, functionPath, owner.name),
            owner.text,
          ),
        )
      }
    }

    for (const name of unresolved) {
      getContract(index, name).declares = false
    }
  }

  // References - components, dictionary and config entries, converters, actions -
  // each resolved by name; what they give and take is the typing's to check.
  private diagnoseUsages(
    usages: readonly IComponentUsage[],
    owner: string,
    file: string,
    index: IIndex,
    classifier: UsageClassifier,
    diagnostics: IDiagnostic[],
  ): void {
    for (const usage of usages) {
      if (!BUILTIN_TAGS.has(usage.tag) && !index.components.has(usage.tag)) {
        diagnostics.push(
          this.locate(createDiagnostic(Diagnostics.unknownComponent, file, usage.tag, usage.tag), usage, "name"),
        )
      }

      for (const property of TextProperties.read(usage)) {
        this.diagnoseReferences(property, property, owner, file, index, diagnostics)
      }

      const call = classifier.classify(usage).call

      if (call?.named && call.action !== undefined && !index.actions.has(call.action)) {
        diagnostics.push(
          this.locate(createDiagnostic(Diagnostics.unknownAction, file, call.action, call.action), call.named, "value"),
        )
      }

      for (const override of usage.overrides ?? []) {
        this.diagnoseOverride(override, owner, file, index, classifier, diagnostics)
      }

      if (usage.children) {
        this.diagnoseUsages(usage.children, owner, file, index, classifier, diagnostics)
      }
    }
  }

  // A name, quoted or bare, resolves directly to a component; dictionary/config
  // forms resolve through their entry values (validated as ordinary references).
  private diagnoseOverride(
    override: IComponentOverride,
    owner: string,
    file: string,
    index: IIndex,
    classifier: UsageClassifier,
    diagnostics: IDiagnostic[],
  ): void {
    const binding = override.binding

    if (binding?.type === "state" || binding?.type === "literal") {
      const name = binding.type === "literal" ? parseJson(binding.value) : binding.value

      if (typeof name === "string" && name && !index.components.has(name)) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.unknownOverrideComponent, file, name, name, override.target),
            override,
            "value",
          ),
        )
      }
    } else if (binding) {
      this.diagnoseReferences(binding, override, owner, file, index, diagnostics)
    }

    if (override.children) {
      this.diagnoseUsages(override.children, owner, file, index, classifier, diagnostics)
    }
  }

  private diagnoseReferences(
    binding: IBindingExpression,
    node: object | undefined,
    owner: string | undefined,
    file: string,
    index: IIndex,
    diagnostics: IDiagnostic[],
  ): void {
    for (const segment of binding.converters ?? []) {
      const call = readConverterCall(segment)

      if ("error" in call) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.invalidConverterCall, file, segment.trim(), call.error),
            node,
            "value",
          ),
        )

        continue
      }

      if (!index.converters.has(call.name)) {
        diagnostics.push(
          this.locate(createDiagnostic(Diagnostics.unknownConverter, file, call.name, call.name), node, "value"),
        )
      }

      for (const argument of Object.values(call.args)) {
        this.diagnoseReferences(argument, node, owner, file, index, diagnostics)
      }
    }

    if (binding.type === "dictionary") {
      if (owner !== undefined) {
        const readers = index.referrers.get(binding.value) ?? new Set<string>()

        readers.add(owner)
        index.referrers.set(binding.value, readers)
      }

      if (!resolveEntryRef(binding.value, index.dictionaries)) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.unknownDictionaryEntry, file, `@${binding.value}`, binding.value),
            node,
            "value",
          ),
        )
      }
    } else if (binding.type === "config" && !resolveConfigRef(binding.value, index.configs)) {
      diagnostics.push(
        this.locate(
          createDiagnostic(Diagnostics.unknownConfigEntry, file, `#${binding.value}`, binding.value),
          node,
          "value",
        ),
      )
    }
  }

  // Every control of a template counts, whatever wraps it - content passed into
  // a component included - except an inline override's, a template of its own.
  private diagnoseDuplicateNames(
    usages: readonly IComponentUsage[],
    owner: string,
    file: string,
    diagnostics: IDiagnostic[],
  ): void {
    const named = new Map<string, IComponentUsage[]>()
    const overrides: IComponentOverride[] = []

    const collect = (list: readonly IComponentUsage[]): void => {
      for (const usage of list) {
        if (usage.name !== undefined) {
          named.set(usage.name, [...(named.get(usage.name) ?? []), usage])
        }

        collect(usage.children ?? [])
        overrides.push(...(usage.overrides ?? []))
      }
    }

    collect(usages)

    for (const [name, uses] of named) {
      for (const usage of uses.length > 1 ? uses : []) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.duplicateControlName, file, `${NAME_ATTRIBUTE}="${name}"`, name, owner),
            usage,
            "nameAttribute",
          ),
        )
      }
    }

    for (const override of overrides) {
      if (override.children) {
        this.diagnoseDuplicateNames(
          override.children,
          `${override.target}${COMPONENT_PROPERTY_SEPARATOR}${OVERRIDE_PROPERTY}`,
          file,
          diagnostics,
        )
      }
    }
  }

  // A programmatic component may act as it is built, like a statement; a
  // template or an element only renders.
  private diagnoseHandlers(
    usages: readonly IComponentUsage[],
    file: string,
    index: IIndex,
    classifier: UsageClassifier,
    programmatic: ReadonlySet<string>,
    diagnostics: IDiagnostic[],
    handler?: string,
  ): void {
    for (const usage of usages) {
      const contract = index.contracts.get(usage.tag)
      const facts = classifier.classify(usage)

      this.diagnoseNamedTexts(usage, facts, file, diagnostics)

      if (contract?.handler) {
        this.diagnoseSelfUpdates(usage, facts, file, index, classifier, diagnostics)
      }

      const isStatement =
        !contract?.handler &&
        !NON_STATEMENT_TAGS.has(usage.tag) &&
        (BUILTIN_TAGS.has(usage.tag) || programmatic.has(usage.tag) || contract?.statement === true)

      if (handler !== undefined && !isStatement) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.nonStatementInHandler, file, usage.tag, usage.tag, handler),
            usage,
            "name",
          ),
        )

        continue
      }

      if (usage.children) {
        this.diagnoseHandlers(
          usage.children,
          file,
          index,
          classifier,
          programmatic,
          diagnostics,
          contract?.handler ? usage.tag : handler,
        )
      }

      for (const override of usage.overrides ?? []) {
        if (override.children) {
          this.diagnoseHandlers(override.children, file, index, classifier, programmatic, diagnostics)
        }
      }
    }
  }

  // Only static text names a path or an event before the template runs.
  private diagnoseNamedTexts(
    usage: IComponentUsage,
    facts: IUsageFacts,
    file: string,
    diagnostics: IDiagnostic[],
  ): void {
    for (const { role, value, property } of facts.roleTexts) {
      const text = String(value)

      if (
        (role === "eventPath" && (typeof value !== "string" || !EVENT_PATH.test(value))) ||
        (role === "eventPattern" && (typeof value !== "string" || !HANDLED_EVENT.test(value)))
      ) {
        diagnostics.push(
          this.locate(createDiagnostic(Diagnostics.invalidHandledEvent, file, text, text), property, "value"),
        )
      } else if (
        ((role === "statePath" || role === "stateTarget") &&
          (typeof value !== "string" || !PROPERTY_PATH.test(value))) ||
        (role === "statePattern" && (typeof value !== "string" || !HANDLED_PROPERTY.test(value)))
      ) {
        diagnostics.push(
          this.locate(
            createDiagnostic(Diagnostics.invalidPropertyPath, file, text, text, `'<${usage.tag}>'`),
            property,
            "value",
          ),
        )
      }
    }
  }

  // A path written inside a handled one, or holding it, changes it - a handled
  // path reaching the written one through its names, tags or wildcards.
  private diagnoseSelfUpdates(
    handler: IComponentUsage,
    facts: IUsageFacts,
    file: string,
    index: IIndex,
    classifier: UsageClassifier,
    diagnostics: IDiagnostic[],
  ): void {
    const watched = readHandledPaths(facts)

    if (watched.length === 0) {
      return
    }

    for (const written of collectWrittenPaths(handler.children ?? [], index, classifier)) {
      for (const handled of watched) {
        if (isWrittenInto(written.path, handled)) {
          diagnostics.push(
            this.locate(
              createDiagnostic(Diagnostics.selfUpdatingHandler, file, written.path, written.path, handled, handler.tag),
              written.node,
              "value",
            ),
          )
        }
      }
    }
  }

  // A style reads its component's state, dictionaries and configs as the
  // component's template does, and a qualifier argument naming a path or an
  // event as static text is checked as a template's own would be.
  private diagnoseStyles(index: IIndex, typing: StateTyping, diagnostics: IDiagnostic[]): void {
    const qualifiers = new Map(this.collectQualifiers().map((qualifier) => [qualifier.name, qualifier]))
    const styles = [...this.files.values()].flatMap(({ file, facts }) =>
      facts?.style && !facts.compileError ? [{ file, style: facts.style }] : [],
    )
    const transitioned = new Set(styles.filter(({ style }) => style.transitions).map(({ file }) => file.name))

    for (const { file, style } of styles) {
      for (const ref of style.bindings.theme) {
        if (!index.themeTokens.has(ref)) {
          diagnostics.push(createDiagnostic(Diagnostics.unknownThemeToken, file.path, `{$${ref}}`, `{$${ref}}`))
        }
      }

      for (const value of style.bindings.dictionary) {
        this.diagnoseReferences({ type: "dictionary", value }, undefined, file.name, file.path, index, diagnostics)
      }

      for (const value of style.bindings.config) {
        this.diagnoseReferences({ type: "config", value }, undefined, undefined, file.path, index, diagnostics)
      }

      for (const statePath of style.bindings.state) {
        this.diagnoseStyleStatePath(typing, file, statePath, diagnostics)
      }

      this.diagnoseStyleScopes(file, style.scopePaths, index, typing, diagnostics)
      this.diagnoseStyleQualifiers(file, style, qualifiers, transitioned.has(file.name), typing, diagnostics)
    }
  }

  // A scope path steps one template level a segment, as names do in a template;
  // a component no workspace template defines is checked against the control
  // names its manifest lists.
  private diagnoseStyleScopes(
    file: IAnalyzerFile,
    scopePaths: readonly string[][],
    index: IIndex,
    typing: StateTyping,
    diagnostics: IDiagnostic[],
  ): void {
    const controls = index.controlNames.get(file.name)
    const isType = (name: string): boolean => index.components.has(name) || BUILTIN_TAGS.has(name)

    for (const scopePath of scopePaths) {
      const unmatched = typing.findUnmatchedScopeSegment(file.name, scopePath, isType)
      const missing =
        unmatched === null
          ? scopePath.filter(
              (segment) => segment !== CONTROL_WILDCARD && controls && !controls.has(segment) && !isType(segment),
            )
          : unmatched === undefined
            ? []
            : [unmatched]

      for (const segment of missing) {
        diagnostics.push(
          createDiagnostic(Diagnostics.unknownScopeSegment, file.path, segment, segment, scopePath.join(".")),
        )
      }
    }
  }

  private diagnoseStyleStatePath(
    typing: StateTyping,
    file: IAnalyzerFile,
    statePath: string,
    diagnostics: IDiagnostic[],
  ): void {
    const unknown = typing.findUnknownState(file.name, statePath)

    if (unknown === "state") {
      diagnostics.push(createDiagnostic(Diagnostics.unknownStateBinding, file.path, statePath, statePath, file.name))
    } else if (unknown) {
      diagnostics.push(createDiagnostic(Diagnostics.unknownControl, file.path, statePath, statePath, unknown.control))
    }
  }

  // A pulse lasts as long as the animations and transitions it starts, so one
  // whose rules start neither - and whose style declares no transition in any
  // of its files - would show for a single frame.
  private diagnoseStyleQualifiers(
    file: IAnalyzerFile,
    style: IStyleFacts,
    qualifiers: ReadonlyMap<string, IQualifierDefinition>,
    isTransitioned: boolean,
    typing: StateTyping,
    diagnostics: IDiagnostic[],
  ): void {
    const used = new Map<string, { usage: IQualifierUsage; qualifier: IQualifierDefinition; animates: boolean }>()

    for (const { usages, animates } of style.keys) {
      for (const usage of usages) {
        const qualifier = qualifiers.get(usage.name)
        const segment = stringifyQualifierUsage(usage)
        const known = used.get(segment)

        if (known) {
          known.animates ||= animates
        } else if (qualifier) {
          used.set(segment, { usage, qualifier, animates })
        }
      }
    }

    for (const { usage, qualifier, animates } of used.values()) {
      this.diagnoseQualifierTexts(usage, qualifier, file, typing, diagnostics)

      if (qualifier.pulse && !animates && !isTransitioned) {
        diagnostics.push(
          createDiagnostic(
            Diagnostics.pulseWithoutAnimation,
            file.path,
            Object.values(usage.args)[0] ?? formatHxQualifier(usage.name),
            formatQualifierUsage(usage),
          ),
        )
      }
    }
  }

  private diagnoseQualifierTexts(
    usage: IQualifierUsage,
    qualifier: IQualifierDefinition,
    file: IAnalyzerFile,
    typing: StateTyping,
    diagnostics: IDiagnostic[],
  ): void {
    for (const arg of qualifier.args) {
      const text = usage.args[arg.name]

      if (text === undefined) {
        continue
      }

      if (arg.role === "eventPath" && !EVENT_PATH.test(text)) {
        diagnostics.push(createDiagnostic(Diagnostics.invalidHandledEvent, file.path, text, text))
      } else if ((arg.role === "statePath" || arg.role === "stateTarget") && !PROPERTY_PATH.test(text)) {
        diagnostics.push(
          createDiagnostic(
            Diagnostics.invalidPropertyPath,
            file.path,
            text,
            text,
            `'${formatHxQualifier(usage.name)}'`,
          ),
        )
      } else if (arg.role === "statePath") {
        this.diagnoseStyleStatePath(typing, file, text, diagnostics)
      }
    }
  }

  // A dictionary's values reference other entries, and read the state of the
  // templates reading them through their parameters: a parameter none of those
  // templates has is reported, a control on its way first.
  private diagnoseDictionaries(index: IIndex, typing: StateTyping, diagnostics: IDiagnostic[]): void {
    for (const state of this.files.values()) {
      const facts = state.facts

      if (!facts || facts.compileError) {
        continue
      }

      for (const reference of facts.dictionaryReferences ?? []) {
        this.diagnoseReferences(
          { type: "dictionary", value: reference },
          undefined,
          undefined,
          state.file.path,
          index,
          diagnostics,
        )
      }

      for (const [key, parameters] of facts.dictionaryParameters ?? []) {
        const entry = `${state.file.name}${ENTRY_SEPARATOR}${key}`
        const readers = [...(index.referrers.get(entry) ?? [])].sort()

        for (const parameter of readers.length > 0 ? parameters : []) {
          const unknown = readers.map((reader) => typing.findUnknownState(reader, parameter))

          if (!unknown.every((found) => found !== undefined)) {
            continue
          }

          const control = unknown.find((found) => found !== "state")

          diagnostics.push(
            control
              ? createDiagnostic(Diagnostics.unknownControl, state.file.path, parameter, parameter, control.control)
              : createDiagnostic(
                  Diagnostics.unknownDictionaryParameter,
                  state.file.path,
                  parameter,
                  parameter,
                  entry,
                  readers.join(", "),
                ),
          )
        }
      }
    }
  }

  private findTextLocation(node: object): INodeLocation | undefined {
    const usage = TextProperties.findUsage(node)

    return usage && this.locations.get(usage)
  }

  // A finding placed where its node is written: its subject within the part
  // named, or the part itself when the subject is not written there as such.
  private locate(diagnostic: IDiagnostic, node: object | undefined, part: LocationPart): IDiagnostic {
    const location = node ? (this.locations.get(node) ?? this.findTextLocation(node)) : undefined
    const span = (part === "name" ? undefined : location?.[part]) ?? location?.name

    if (!span) {
      return diagnostic
    }

    const source = this.files.get(diagnostic.file)?.file.source ?? ""
    const subject = diagnostic.subject
    const at = subject ? source.slice(span.start, span.end).indexOf(subject) : -1

    return at >= 0
      ? { ...diagnostic, start: span.start + at, end: span.start + at + subject!.length }
      : { ...diagnostic, start: span.start, end: span.end }
  }

  // A header's type text is written as is in its frontmatter: a finding about it
  // is placed at its subject there.
  private locateInHeader(diagnostic: IDiagnostic, text: string): IDiagnostic {
    const source = this.files.get(diagnostic.file)?.file.source ?? ""
    const headerAt = source.indexOf(text)
    const subject = diagnostic.subject ?? text
    const at = headerAt < 0 ? -1 : source.slice(headerAt, headerAt + text.length).indexOf(subject)

    return at < 0 ? diagnostic : { ...diagnostic, start: headerAt + at, end: headerAt + at + subject.length }
  }
}

function createContract(): IMetaComponent {
  return {
    members: new Map(),
    events: new Map(),
    declares: false,
    open: false,
    handler: false,
    statement: false,
  }
}

function getContract(index: IIndex, name: string): IComponentContract {
  let contract = index.contracts.get(name)

  if (!contract) {
    contract = createContract()
    index.contracts.set(name, contract)
  }

  return contract
}

// A nested handler runs on its own, so its statements are its own.
function collectWrittenPaths(
  usages: readonly IComponentUsage[],
  index: IIndex,
  classifier: UsageClassifier,
  paths: { path: string; node: object }[] = [],
): { path: string; node: object }[] {
  for (const usage of usages) {
    const facts = classifier.classify(usage)

    for (const text of facts.roleTexts) {
      if (text.role === "stateTarget" && typeof text.value === "string" && PROPERTY_PATH.test(text.value)) {
        paths.push({ path: text.value, node: text.property })
      }
    }

    const params = facts.call?.action === undefined ? undefined : index.actions.get(facts.call.action)

    for (const argument of facts.call?.args ?? []) {
      const written = params?.some((param) => param.name === argument.name && !param.readonly)

      if (written && argument.type === "state" && argument.value) {
        paths.push({ path: argument.value, node: argument })
      }
    }

    if (usage.children && !index.contracts.get(usage.tag)?.handler) {
      collectWrittenPaths(usage.children, index, classifier, paths)
    }
  }

  return paths
}

function readHandledPaths(facts: IUsageFacts): string[] {
  return facts.roleTexts
    .filter(
      (text) =>
        typeof text.value === "string" &&
        ((text.role === "statePath" && PROPERTY_PATH.test(text.value)) ||
          (text.role === "statePattern" && HANDLED_PROPERTY.test(text.value))),
    )
    .map((text) => text.value as string)
}

// A written path names its controls by name alone, so a tag of the handled
// path reaches it only where the tag is the name too.
function isWrittenInto(written: string, handled: string): boolean {
  const writes = splitHandledPath(written)
  const watches = splitHandledPath(handled)

  return (
    matchHandledControls(
      watches.controls,
      writes.controls.map((name) => ({ name })),
    ) &&
    (writes.member === watches.member ||
      writes.member.startsWith(`${watches.member}${PROPERTY_NAME_SEGMENT_SEPARATOR}`) ||
      watches.member.startsWith(`${writes.member}${PROPERTY_NAME_SEGMENT_SEPARATOR}`))
  )
}

function addParts(index: IIndex, name: string, parts: readonly IComponentPartMetaEntry[]): void {
  index.parts.set(name, mergeParts(index.parts.get(name), parts))
}

function mergeParts(
  existing: readonly IComponentPartMetaEntry[] | undefined,
  added: readonly IComponentPartMetaEntry[],
): IComponentPartMetaEntry[] {
  const merged = new Map((existing ?? []).map((part) => [JSON.stringify(part), part]))

  for (const part of added) {
    merged.set(JSON.stringify(part), part)
  }

  return [...merged.values()]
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

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

async function compileFacts(file: IAnalyzerFile, locations: WeakMap<object, INodeLocation>): Promise<IFileFacts> {
  try {
    switch (file.ext) {
      case EXT_TEMPLATE: {
        const compiler = new ComponentCompiler()
        const definition = await compiler.compile(file.source, file.dimension, { name: file.name, locations })
        const facts: IFileFacts = { definition, ...readDocs(compiler, file) }
        const header = compiler.compileHeader(file.source)

        if (header) {
          facts.header = header
        }

        return facts
      }
      case EXT_DICTIONARY: {
        const compiler = new DictionaryCompiler()
        const definition = await compiler.compile(file.source, file.dimension, { name: file.name })

        return {
          dictionaryEntries: definition.entries,
          ...collectDictionaryBindings(definition.entries),
          ...readDocs(compiler, file),
        }
      }
      case EXT_CONFIG: {
        const compiler = new ConfigCompiler()
        const definition = await compiler.compile(file.source, file.dimension, { name: file.name })

        return { configEntries: definition.entries, ...readDocs(compiler, file) }
      }
      case EXT_THEME: {
        const compiler = new ThemeCompiler()
        const definition = await compiler.compile(file.source, file.dimension, { name: file.name })
        const theme: NonNullable<IFileFacts["theme"]> = { tokens: flattenThemeTokens(definition.tokens) }

        if (definition.usage) {
          theme.usage = definition.usage
        }

        if (definition.base) {
          theme.base = definition.base
        }

        return { theme, ...readDocs(compiler, file) }
      }
      case EXT_STYLE: {
        const compiler = new StyleCompiler()
        const definition = await compiler.compile(file.source, file.dimension, { name: file.name })

        return {
          style: collectStyleFacts(definition),
          ...readDocs(compiler, file),
        }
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

function readDocs(
  compiler: {
    compileDocs(
      source: string,
      dimension: IAnalyzerFile["dimension"],
      options: { name: string },
    ): IDocsEntry | undefined
  },
  file: IAnalyzerFile,
): Pick<IFileFacts, "docs"> {
  const docs = compiler.compileDocs(file.source, file.dimension, { name: file.name })

  return docs ? { docs } : {}
}

function isAnimating(property: string): boolean {
  return TIMELINE_PROPERTIES.has(property) || isTransitionProperty(property)
}

function isTransitionProperty(property: string): boolean {
  return property === "transition" || property.startsWith("transition-")
}

function formatHxQualifier(name: string): string {
  return `@hx-${formatQualifierName(name)}`
}

function formatQualifierUsage(usage: IQualifierUsage): string {
  const args = Object.entries(usage.args).map(([name, value]) => `${name}: ${value}`)

  return `${formatHxQualifier(usage.name)}(${args.join(", ")})`
}

function formatQualifierEntry(found: IDiscoveredQualifier): IQualifierDefinition {
  return found.pulse ? { name: found.name, args: found.args, pulse: true } : { name: found.name, args: found.args }
}

// A programmatic component's contract, as a manifest ships it so consuming packages check it too.
function formatComponentEntry(found: IDiscoveredComponent): IComponentMetaEntry {
  const entry: IComponentMetaEntry = { name: found.name, dimension: {} }

  if (found.docs) {
    entry.docs = found.docs
  }

  if (found.props.length > 0) {
    entry.props = found.props
  }

  if (found.events.length > 0) {
    entry.events = found.events
  }

  if (found.open) {
    entry.open = true
  }

  if (found.handler) {
    entry.handler = true
  }

  if (found.statement) {
    entry.statement = true
  }

  if (found.typeParameters) {
    entry.typeParameters = found.typeParameters
  }

  if (found.parts) {
    entry.parts = found.parts
  }

  return entry
}

function collectDictionaryBindings(
  entries: IDictionaryEntryDefinition,
): Pick<IFileFacts, "dictionaryReferences" | "dictionaryParameters"> {
  const references = new Set<string>()
  const parameters = new Map<string, string[]>()

  for (const [key, value] of Object.entries(entries)) {
    for (const inner of typeof value === "string" ? extractParameters(value) : []) {
      const binding = parseBindingExpression(inner.trim())

      if (binding.type === "dictionary" && binding.value) {
        references.add(binding.value)
      } else if (binding.type === "state" && binding.value) {
        parameters.set(key, [...(parameters.get(key) ?? []), binding.value])
      }
    }
  }

  return { dictionaryReferences: [...references], dictionaryParameters: parameters }
}

function collectStyleFacts(definition: IStyleDefinition): IStyleFacts {
  const buckets: Record<IBindingExpression["type"], Set<string>> = {
    theme: new Set(),
    state: new Set(),
    dictionary: new Set(),
    config: new Set(),
    literal: new Set(),
  }
  const scopePaths = new Map<string, string[]>()
  const addFrom = (value: string): void => {
    for (const binding of extractParameters(value).map(parseBindingExpression)) {
      if (binding.value) {
        buckets[binding.type].add(binding.value)
      }
    }
  }

  const rules = new Map<string, readonly string[]>()

  for (let i = 0; i < definition.rules.length; i += 2) {
    rules.set(definition.rules[i] as string, definition.rules[i + 1] as readonly string[])
  }

  const readProperties = (declarations: readonly string[]): string[] =>
    declarations.filter((_, index) => index % 2 === 0)
  const readValues = (declarations: readonly string[]): string[] => declarations.filter((_, index) => index % 2 === 1)

  const keys = [...new Set([...rules.keys(), ...Object.keys(definition.applies ?? {})])].map((key) => {
    const usages = parseRuleKey(key)
    const declarations = rules.get(key) ?? []

    for (const usage of usages) {
      Object.values(usage.args).forEach(addFrom)
      addFrom(usage.positional ?? "")

      if (usage.name === SCOPE_QUALIFIER && usage.args["for"]) {
        scopePaths.set(usage.args["for"], usage.args["for"].split("."))
      }
    }

    readValues(declarations).forEach(addFrom)

    return {
      usages,
      animates: (definition.applies?.[key]?.length ?? 0) > 0 || readProperties(declarations).some(isAnimating),
    }
  })

  for (const frames of Object.values(definition.keyframes ?? {})) {
    Object.values(frames).flatMap(readValues).forEach(addFrom)
  }

  return {
    bindings: {
      theme: [...buckets.theme],
      state: [...buckets.state],
      dictionary: [...buckets.dictionary],
      config: [...buckets.config],
    },
    scopePaths: [...scopePaths.values()],
    keys,
    transitions: [...rules.values()].some((declarations) => readProperties(declarations).some(isTransitionProperty)),
  }
}
