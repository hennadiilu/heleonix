import { IDocs, REFERENCE_TYPES, ReferenceType } from "@heleonix/hx-language"
import { joinCompositeKey, splitCompositeKey } from "./joinCompositeKey"
import { IIndexContribution } from "./IIndexContribution"
import { mergeDocs } from "./mergeDocs"

interface ReferenceTable {
  readonly byName: Map<string, Set<string>>

  readonly namesSorted: string[]

  readonly entriesSorted: Map<string, string[]>
}

/**
 * What the workspace's dictionaries, configs, styles and themes define and where each entry is read - for
 * completing, documenting and finding references; what components take and build is the analyzer's.
 */
export class DefinitionIndex {
  private readonly tables: ReadonlyMap<ReferenceType, ReferenceTable>

  private readonly referrersByKind: ReadonlyMap<ReferenceType, Map<string, string[]>>

  private readonly referencedEntriesByKind: ReadonlyMap<ReferenceType, Map<string, string[]>>

  // The tags named controls stand for in each component, for resolving the
  // properties a reference reaches across the workspace.
  private readonly namedControlsSorted: Map<string, string[]>

  private readonly entryDocsByKind: ReadonlyMap<ReferenceType, Map<string, IDocs>>

  public constructor(contributions: readonly IIndexContribution[]) {
    const namedControls = new Map<string, Set<string>>()
    const byKind = new Map<ReferenceType, Map<string, Set<string>>>(
      REFERENCE_TYPES.map((kind) => [kind, new Map<string, Set<string>>()]),
    )
    const referrersByKind = new Map<ReferenceType, Map<string, Set<string>>>(
      REFERENCE_TYPES.map((kind) => [kind, new Map<string, Set<string>>()]),
    )
    const entryDocsByKind = new Map<ReferenceType, Map<string, IDocs>>(
      REFERENCE_TYPES.map((kind) => [kind, new Map<string, IDocs>()]),
    )

    for (const c of contributions) {
      mergeRecord(c.namedControls, namedControls)

      for (const kind of REFERENCE_TYPES) {
        mergeRecord(c.references[kind], byKind.get(kind)!)
        mergeRecord(c.entryReferrers[kind], referrersByKind.get(kind)!)
        mergeDocsRecord(c.entryDocs[kind], entryDocsByKind.get(kind)!)
      }
    }

    this.entryDocsByKind = entryDocsByKind
    this.namedControlsSorted = sortSetValues(namedControls)
    this.tables = new Map(REFERENCE_TYPES.map((kind) => [kind, toTable(byKind.get(kind)!)]))
    this.referrersByKind = new Map(REFERENCE_TYPES.map((kind) => [kind, sortSetValues(referrersByKind.get(kind)!)]))
    this.referencedEntriesByKind = new Map(
      REFERENCE_TYPES.map((kind) => [kind, groupReferencedEntries(referrersByKind.get(kind)!)]),
    )
  }

  public getNames(kind: ReferenceType): readonly string[] {
    return this.getTable(kind).namesSorted
  }

  public getEntries(kind: ReferenceType, name: string): readonly string[] {
    return this.getTable(kind).entriesSorted.get(name) ?? []
  }

  public getEntryReferrers(kind: ReferenceType, name: string, entry: string): readonly string[] {
    return this.referrersByKind.get(kind)!.get(joinCompositeKey(name, entry)) ?? []
  }

  public isEntryUsed(kind: ReferenceType, name: string, entry: string): boolean {
    return (this.referrersByKind.get(kind)!.get(joinCompositeKey(name, entry))?.length ?? 0) > 0
  }

  public getEntryDocs(kind: ReferenceType, name: string, entry: string): IDocs | undefined {
    return this.entryDocsByKind.get(kind)!.get(joinCompositeKey(name, entry))
  }

  public getReferencedEntries(kind: ReferenceType, name: string): readonly string[] {
    return this.referencedEntriesByKind.get(kind)!.get(name) ?? []
  }

  public resolveControlChain(starts: Iterable<string>, segments: readonly string[]): Set<string> {
    let current = new Set<string>(starts)

    for (const segment of segments) {
      const next = new Set<string>()

      for (const component of current) {
        for (const tag of this.namedControlsSorted.get(joinCompositeKey(component, segment)) ?? []) {
          next.add(tag)
        }
      }

      current = next

      if (current.size === 0) {
        break
      }
    }

    return current
  }

  private getTable(kind: ReferenceType): ReferenceTable {
    return this.tables.get(kind)!
  }
}

function groupReferencedEntries(referrers: ReadonlyMap<string, Set<string>>): Map<string, string[]> {
  const byName = new Map<string, Set<string>>()

  for (const key of referrers.keys()) {
    const [name, entry] = splitCompositeKey(key)
    let entries = byName.get(name)

    if (!entries) {
      entries = new Set<string>()
      byName.set(name, entries)
    }

    entries.add(entry)
  }

  return sortSetValues(byName)
}

function toTable(byName: Map<string, Set<string>>): ReferenceTable {
  return { byName, namesSorted: [...byName.keys()].sort(), entriesSorted: sortSetValues(byName) }
}

function mergeDocsRecord(source: Record<string, IDocs>, target: Map<string, IDocs>): void {
  for (const key in source) {
    const existing = target.get(key)
    target.set(key, existing ? mergeDocs(existing, source[key]) : source[key])
  }
}

function mergeRecord(source: Record<string, string[]>, target: Map<string, Set<string>>): void {
  for (const key in source) {
    let set = target.get(key)

    if (!set) {
      set = new Set<string>()
      target.set(key, set)
    }

    for (const value of source[key]) {
      set.add(value)
    }
  }
}

function sortSetValues(source: ReadonlyMap<string, Set<string>>): Map<string, string[]> {
  const result = new Map<string, string[]>()

  for (const [key, set] of source) {
    result.set(key, [...set].sort())
  }

  return result
}
