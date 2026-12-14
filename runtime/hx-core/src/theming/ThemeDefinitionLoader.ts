import { mergeStyleDeclarationRecords, mergeStyleKeyframes } from "@heleonix/hx-language"
import type { DimensionUsage, IDimension, IThemeDefinition } from "@heleonix/hx-language"
import { Merger } from "@heleonix/hx-utils"
import { DefinitionLoader } from "../definitions/DefinitionLoader"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

export class ThemeDefinitionLoader extends DefinitionLoader<IThemeDefinition> {
  protected readonly defaultUsage: DimensionUsage = "extend"

  private readonly themes = new Map<string, Promise<IThemeDefinition | undefined>>()

  private readonly themeNames = new Set<string>()

  // Each theme a load settled with, by name and dimension - `null` for none.
  private readonly loadedThemes = new Map<string, IThemeDefinition | null>()

  public override clear(): void {
    super.clear()

    this.themes.clear()
    this.themeNames.clear()
    this.loadedThemes.clear()
  }

  public override async warm(): Promise<void> {
    await Promise.allSettled([super.warm(), ...[...this.themeNames].map((name) => this.loadTheme(name))])
  }

  // A theme is laid over the whole of its base, and every theme of the chain
  // resolves for the dimension current when the load starts, so a dimension may
  // also pick the base.
  public loadTheme(name: string): Promise<IThemeDefinition | undefined> {
    const dimension = this.dimensions.current
    const dimensionKey = this.dimensions.currentKey

    this.themeNames.add(name)

    const key = `${name}.${dimensionKey}`

    return this.share(this.themes, key, () =>
      this.resolveTheme(name, dimension, dimensionKey, []).then((theme) => {
        if (this.themes.has(key)) {
          this.loadedThemes.set(key, theme ?? null)
        }

        return theme
      }),
    )
  }

  // The theme loaded for the current dimension: `null` for none, `undefined`
  // until it loaded.
  public findLoadedTheme(name: string): IThemeDefinition | null | undefined {
    return this.loadedThemes.get(`${name}.${this.dimensions.currentKey}`)
  }

  protected mergeDeeply(base: IThemeDefinition | undefined, extension: IThemeDefinition): IThemeDefinition {
    const result: IThemeDefinition = base ?? { name: extension.name, dimension: { ...extension.dimension }, tokens: {} }

    if (extension.base !== undefined) {
      result.base = extension.base
    }

    Merger.mergeDeeply(result.tokens, extension.tokens)

    if (extension.keyframes) {
      result.keyframes = mergeStyleKeyframes(result.keyframes, extension.keyframes)
    }

    if (extension.fontFaces) {
      result.fontFaces = mergeStyleDeclarationRecords(result.fontFaces, extension.fontFaces)
    }

    if (extension.counterStyles) {
      result.counterStyles = mergeStyleDeclarationRecords(result.counterStyles, extension.counterStyles)
    }

    return result
  }

  private async resolveTheme(
    name: string,
    dimension: IDimension,
    dimensionKey: string,
    chain: readonly string[],
  ): Promise<IThemeDefinition | undefined> {
    if (chain.includes(name)) {
      throw new HeleonixError(Errors.themeBaseCycle, [...chain, name].join(" -> "))
    }

    const theme = await this.loadDefinitionAt(name, dimension, dimensionKey)

    if (!theme?.base) {
      return theme
    }

    const base = await this.resolveTheme(theme.base, dimension, dimensionKey, [...chain, name])

    if (!base) {
      throw new HeleonixError(Errors.unknownThemeBase, theme.base, name)
    }

    return this.mergeDeeply(this.mergeDeeply({ name, dimension: { ...theme.dimension }, tokens: {} }, base), theme)
  }
}
