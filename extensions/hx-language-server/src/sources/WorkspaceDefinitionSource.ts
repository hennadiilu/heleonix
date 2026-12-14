import { promises as fsp } from "node:fs"
import path from "node:path"
import { IJsoncComment, IJsoncEntry, IXmlScan, collectJsoncEntryDocs } from "@heleonix/hx-compiler-core"
import {
  EXT_CONFIG,
  EXT_DICTIONARY,
  EXT_STYLE,
  EXT_TEMPLATE,
  EXT_THEME,
  NAME_ATTRIBUTE,
  REFERENCE_SEPARATORS,
  REFERENCE_TYPES,
  ReferenceType,
  getOverrideTarget,
  isBindingExpression,
  parseBindingExpression,
  parseSoleExpression,
} from "@heleonix/hx-language"
import { collectInlineOverrideScopes, findScopeOwnerAt } from "../references/collectInlineOverrideScopes"
import { scanInterpolations } from "../references/scanInterpolations"
import type { IInterpolationRef } from "../references/IInterpolationRef"
import { collectOccurrences } from "../index/occurrences/collectOccurrences"
import { IIncrementalDefinitionSource } from "./IIncrementalDefinitionSource"
import { IIndexContribution } from "../index/IIndexContribution"
import { joinCompositeKey } from "../index/joinCompositeKey"
import { createEmptyContribution } from "../index/createEmptyContribution"
import { parseFile } from "../index/parseFile"

const HX_EXTS = new Set<string>([EXT_TEMPLATE, EXT_DICTIONARY, EXT_CONFIG, EXT_STYLE, EXT_THEME])

export class WorkspaceDefinitionSource implements IIncrementalDefinitionSource {
  public readonly id = "workspace"

  /** @param accepts Which hx* files to index - those a build compiles. */
  public constructor(
    private readonly roots: readonly string[],
    private readonly exclude: ReadonlySet<string>,
    private readonly accepts: (filePath: string) => boolean = () => true,
  ) {}

  public async load(): Promise<IIndexContribution> {
    const merged = createEmptyContribution()

    for (const contribution of (await this.scanFiles()).values()) {
      mergeInto(merged, contribution)
    }

    return merged
  }

  public async scanFiles(): Promise<Map<string, IIndexContribution>> {
    const result = new Map<string, IIndexContribution>()

    for (const root of this.roots) {
      for await (const file of this.walk(root)) {
        result.set(file, await this.indexFile(file))
      }
    }

    return result
  }

  public canHandle(filePath: string): boolean {
    if (!HX_EXTS.has(path.extname(filePath))) {
      return false
    }

    return (
      !filePath.split(/[\\/]/).some((segment) => segment.startsWith(".") || this.exclude.has(segment)) &&
      this.accepts(filePath)
    )
  }

  public async indexFile(filePath: string, text?: string): Promise<IIndexContribution> {
    const result = createEmptyContribution()

    let source = text

    if (source === undefined) {
      try {
        source = await fsp.readFile(filePath, "utf8")
      } catch {
        return result
      }
    }

    const name = extractBaseName(filePath)
    // Parse the file once; both the flat contribution below and the located
    // occurrences share this single scan rather than re-parsing the source.
    const parsed = parseFile(filePath, source)

    if (parsed.kind === "dictionary") {
      addEntries(result.references.dictionary, name, parsed.entries)
      indexDictionaryReferences(name, parsed.body, result)
      indexEntryDocs("dictionary", name, parsed, result)
    } else if (parsed.kind === "config") {
      addEntries(result.references.config, name, parsed.entries)
      indexEntryDocs("config", name, parsed, result)
    } else if (parsed.kind === "component") {
      indexComponent(name, parsed.scan, result)
    } else if (parsed.kind === "style") {
      indexStyleReferences(name, parsed.references, result)
    }

    result.occurrences = collectOccurrences(filePath, source, parsed)

    return result
  }

  private async *walk(dir: string): AsyncGenerator<string> {
    let entries

    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        continue
      }

      const full = path.join(dir, entry.name)

      if (entry.isDirectory()) {
        if (!this.exclude.has(entry.name)) {
          yield* this.walk(full)
        }
      } else if (HX_EXTS.has(path.extname(entry.name)) && this.accepts(full)) {
        yield full
      }
    }
  }
}

// The entries a template references and the controls it names: an inline
// `<target:Component>` override's are its own scope's, not the template's.
function indexComponent(fileName: string, scan: IXmlScan, result: IIndexContribution): void {
  const scopes = collectInlineOverrideScopes(scan, fileName)
  const resolveOwnerAt = (offset: number): string => findScopeOwnerAt(offset, scopes) ?? fileName

  for (const tag of scan.tags) {
    if (tag.closing || getOverrideTarget(tag.name) !== undefined) {
      continue
    }

    const owner = resolveOwnerAt(tag.nameStart)

    for (const attr of tag.attrs) {
      if (attr.name === NAME_ATTRIBUTE) {
        if (attr.kind === "literal" && attr.value) {
          pushUnique((result.namedControls[joinCompositeKey(owner, attr.value)] ??= []), tag.name)
        }
      } else if (attr.name && attr.kind === "expression" && attr.value) {
        indexReference(attr.value, owner, result)
      }
    }
  }

  // Static text references nothing; only a run that is one `{...}` expression does.
  for (const text of scan.texts) {
    const expression = parseSoleExpression(text.value)

    if (expression) {
      indexReference(expression.text, resolveOwnerAt(text.start + expression.start), result)
    }
  }
}

function indexReference(raw: string, owner: string, result: IIndexContribution): void {
  const value = raw.trim()

  if (!value || !isBindingExpression(value)) {
    return
  }

  const expression = parseBindingExpression(value)

  if (expression.type !== "dictionary" && expression.type !== "config") {
    return
  }

  const split = expression.value.lastIndexOf(REFERENCE_SEPARATORS[expression.type])

  if (split > 0) {
    const key = joinCompositeKey(expression.value.slice(0, split), expression.value.slice(split + 1))

    pushUnique((result.entryReferrers[expression.type][key] ??= []), owner)
  }
}

// A style is its component's presentation, so the component is the referrer: a
// `{param}` inside a referenced dictionary entry resolves against its state.
function indexStyleReferences(
  componentName: string,
  references: readonly IInterpolationRef[],
  result: IIndexContribution,
): void {
  for (const ref of references) {
    if ((ref.kind === "dictionary" || ref.kind === "config") && ref.name && ref.entry) {
      pushUnique((result.entryReferrers[ref.kind][joinCompositeKey(ref.name, ref.entry)] ??= []), componentName)
    }
  }
}

function indexDictionaryReferences(dictName: string, body: string, result: IIndexContribution): void {
  for (const ref of scanInterpolations(body)) {
    if (ref.kind === "dictionary" && ref.name && ref.entry) {
      pushUnique((result.entryReferrers.dictionary[joinCompositeKey(ref.name, ref.entry)] ??= []), dictName)
    }
  }
}

function indexEntryDocs(
  kind: ReferenceType,
  name: string,
  parsed: { body: string; entries: readonly IJsoncEntry[]; comments: readonly IJsoncComment[] },
  result: IIndexContribution,
): void {
  const docs = collectJsoncEntryDocs(parsed.entries, parsed.comments, parsed.body)

  for (const key in docs) {
    result.entryDocs[kind][joinCompositeKey(name, key)] = docs[key]
  }
}

function pushUnique(target: string[], value: string): void {
  if (!target.includes(value)) {
    target.push(value)
  }
}

function extractBaseName(file: string): string {
  const stem = path.basename(file, path.extname(file))
  // Strip dimension suffixes (e.g. "Greeting.fr-FR" -> "Greeting").
  return stem.split(".")[0]
}

function addEntries(target: Record<string, string[]>, name: string, entries: readonly IJsoncEntry[]): void {
  if (entries.length > 0) {
    target[name] = (target[name] ?? []).concat(entries.map((entry) => entry.key))
  }
}

function mergeInto(target: IIndexContribution, source: IIndexContribution): void {
  mergeRecords(target.namedControls, source.namedControls)

  for (const kind of REFERENCE_TYPES) {
    mergeRecords(target.references[kind], source.references[kind])
    mergeRecords(target.entryReferrers[kind], source.entryReferrers[kind])
    Object.assign(target.entryDocs[kind], source.entryDocs[kind])
  }
}

function mergeRecords(target: Record<string, string[]>, source: Record<string, string[]>): void {
  for (const key in source) {
    target[key] = (target[key] ?? []).concat(source[key])
  }
}
