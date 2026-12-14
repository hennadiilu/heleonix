import type { DimensionUsage, IDimension } from "@heleonix/hx-language"
import { matchDimension, mergeDimensions } from "@heleonix/hx-language"
import type { IDimensionProvider } from "../dimensions/IDimensionProvider"
import type { DefinitionSource } from "./DefinitionSource"
import { DefinitionSelectionStrategy } from "./DefinitionSelectionStrategy"
import type { IClearable } from "../common/IClearable"

export abstract class DefinitionLoader<
  TDefinition extends { dimension: IDimension; usage?: DimensionUsage },
> implements IClearable {
  protected readonly selectionStrategy: DefinitionSelectionStrategy

  protected readonly definitions = new Map<string, Promise<TDefinition | undefined>>()

  private readonly names = new Set<string>()

  // What each load resolved to, by dimension - `null` for nothing - so what was
  // loaded once is at hand without waiting.
  private readonly resolved = new Map<string, Map<string, TDefinition | null>>()

  protected abstract readonly defaultUsage: DimensionUsage

  public constructor(
    protected readonly dimensions: IDimensionProvider,
    protected readonly sources: readonly DefinitionSource<TDefinition>[],
    selectionStrategy?: DefinitionSelectionStrategy,
  ) {
    this.selectionStrategy = selectionStrategy ?? DefinitionSelectionStrategy.Layered
  }

  public clear(): void {
    this.definitions.clear()
    this.names.clear()
    this.resolved.clear()
  }

  // Loads, for the current dimension, every definition loaded so far, so a
  // dimension switch finds what it re-resolves already cached. A failure is not
  // cached, so the switch's own load retries it.
  public async warm(): Promise<void> {
    await Promise.allSettled([...this.names].map((name) => this.loadDefinition(name)))
  }

  // A load resolves for the dimension current when it starts, even if the
  // dimension changes while a source is still loading.
  public loadDefinition(name: string): Promise<TDefinition | undefined> {
    return this.loadDefinitionAt(name, this.dimensions.current, this.dimensions.currentKey)
  }

  // A definition loaded for the current dimension, `null` when there is none,
  // or `undefined` while it is not loaded yet.
  public findLoadedDefinition(name: string): TDefinition | null | undefined {
    return this.resolved.get(this.dimensions.currentKey)?.get(name)
  }

  protected loadDefinitionAt(
    name: string,
    dimension: IDimension,
    dimensionKey: string,
  ): Promise<TDefinition | undefined> {
    this.names.add(name)

    return this.share(this.definitions, `${name}.${dimensionKey}`, () =>
      this.resolveDefinition(name, dimension).then((definition) => {
        let byName = this.resolved.get(dimensionKey)

        if (!byName) {
          byName = new Map()
          this.resolved.set(dimensionKey, byName)
        }

        byName.set(name, definition ?? null)

        return definition
      }),
    )
  }

  // Concurrent callers share one load; a failed load is not cached, so a later
  // call retries it.
  protected share<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
    const cached = cache.get(key)

    if (cached) {
      return cached
    }

    const loading = load()

    cache.set(key, loading)

    loading.catch(() => {
      if (cache.get(key) === loading) {
        cache.delete(key)
      }
    })

    return loading
  }

  protected async loadApplicableDefinitions(name: string, dimension: IDimension): Promise<readonly TDefinition[]> {
    if (this.selectionStrategy === DefinitionSelectionStrategy.All) {
      const all: TDefinition[] = []

      for (const source of this.sources) {
        all.push(...(await source.loadDefinitions(name, dimension)))
      }

      return all
    }

    const fromLast = this.selectionStrategy === DefinitionSelectionStrategy.Last

    for (let index = 0; index < this.sources.length; index++) {
      const source = this.sources[fromLast ? this.sources.length - 1 - index : index]
      const definitions = await source.loadDefinitions(name, dimension)

      if (definitions.length) {
        return definitions
      }
    }

    return []
  }

  protected async resolveLayeredDefinition(name: string, dimension: IDimension): Promise<TDefinition | undefined> {
    const layers: (readonly TDefinition[])[] = []

    for (let index = this.sources.length - 1; index >= 0; index--) {
      const definitions = await this.sources[index].loadDefinitions(name, dimension)

      layers.push(definitions)

      if (definitions.some((definition) => this.replacesLowerLayers(definition, dimension))) {
        break
      }
    }

    return layers.reduceRight<TDefinition | undefined>(
      (merged, definitions) => this.mergeMatches(definitions, dimension, merged),
      undefined,
    )
  }

  protected resolveDefinitionsAcrossSources(
    definitions: readonly TDefinition[],
    dimension: IDimension,
  ): TDefinition | undefined {
    return this.mergeMatches(definitions, dimension)
  }

  protected mergeMatches(
    definitions: readonly TDefinition[],
    dimension: IDimension,
    base?: TDefinition,
  ): TDefinition | undefined {
    return mergeDimensions(
      definitions,
      dimension,
      this.dimensions.definitions,
      (mergeBase, extension) => this.mergeDeeply(mergeBase, extension),
      this.defaultUsage,
      base,
    )
  }

  protected replacesLowerLayers(definition: TDefinition, dimension: IDimension): boolean {
    return (
      (definition.usage ?? this.defaultUsage) === "override" &&
      matchDimension(definition.dimension, dimension, this.dimensions.definitions) !== undefined
    )
  }

  private async resolveDefinition(name: string, dimension: IDimension): Promise<TDefinition | undefined> {
    return this.selectionStrategy === DefinitionSelectionStrategy.Layered
      ? this.resolveLayeredDefinition(name, dimension)
      : this.resolveDefinitionsAcrossSources(await this.loadApplicableDefinitions(name, dimension), dimension)
  }

  protected abstract mergeDeeply(base: TDefinition | undefined, extension: TDefinition): TDefinition
}
