import { flattenThemeTokens, mapStyleValueSources, parseBindingExpression } from "@heleonix/hx-language"
import type { IStyleDeclarations, IThemeDefinition } from "@heleonix/hx-language"
import type { IClearable } from "../common/IClearable"
import type { ITheme } from "../platform/ITheme"
import type { IThemeDriver } from "../platform/IThemeDriver"
import { mapCounterStyleNames } from "../styling/mapCounterStyleNames"
import { createCounterStyleIds } from "./createCounterStyleIds"
import { ThemeDefinitionLoader } from "./ThemeDefinitionLoader"
import { createThemeVariableId } from "./createThemeVariableId"

const COUNTER_STYLE_DESCRIPTORS = new Set(["system", "fallback", "speak-as"])

export class ThemeManager implements IClearable {
  private latest = 0

  public constructor(
    private readonly name: string,
    private readonly loader: ThemeDefinitionLoader,
    // A thunk for the same reason the style manager takes one: a runtime may
    // rebuild its drivers on every start.
    private readonly driver: () => IThemeDriver,
  ) {}

  public loadTheme(): Promise<IThemeDefinition | undefined> {
    return this.loader.loadTheme(this.name)
  }

  public findLoadedTheme(): IThemeDefinition | null | undefined {
    return this.loader.findLoadedTheme(this.name)
  }

  // Each apply is numbered so a theme that loads slowly for a dimension already
  // switched away from cannot overwrite the newer one. A dimension without a
  // theme publishes an empty one, so nothing of the previous theme lingers.
  public async apply(): Promise<void> {
    const run = ++this.latest
    const theme = await this.loader.loadTheme(this.name)

    if (run !== this.latest) {
      return
    }

    this.driver().apply(this.publish(theme))
  }

  // A theme still loading when the application stops would otherwise publish
  // into a host the runtime has already released.
  public clear(): void {
    this.latest += 1
  }

  // An alias is published as a reference to the token it names, not as that
  // token's value, so a platform can keep the chain and an overlay swaps one link.
  private publish(theme: IThemeDefinition | undefined): ITheme {
    const variables: Record<string, string> = {}

    for (const [path, value] of Object.entries(flattenThemeTokens(theme?.tokens ?? {}))) {
      variables[createThemeVariableId(path)] = this.scopeAliases(value)
    }

    const fontFaces: Record<string, IStyleDeclarations> = {}

    for (const [identity, descriptors] of Object.entries(theme?.fontFaces ?? {})) {
      fontFaces[identity] = this.scopeDescriptors(descriptors)
    }

    const ids = createCounterStyleIds(theme?.counterStyles)
    const counterStyles: Record<string, IStyleDeclarations> = {}

    for (const [name, descriptors] of Object.entries(theme?.counterStyles ?? {})) {
      counterStyles[ids.get(name)!] = this.scopeDescriptors(
        mapCounterStyleNames(descriptors, COUNTER_STYLE_DESCRIPTORS, ids),
      )
    }

    return { variables, fontFaces, counterStyles }
  }

  private scopeDescriptors(descriptors: IStyleDeclarations): IStyleDeclarations {
    const scoped: IStyleDeclarations = new Array<string>(descriptors.length)

    for (let i = 0; i < descriptors.length; i += 2) {
      scoped[i] = descriptors[i]
      scoped[i + 1] = this.scopeAliases(descriptors[i + 1])
    }

    return scoped
  }

  private scopeAliases(value: string): string {
    return mapStyleValueSources(value, (source, text) => {
      const binding = parseBindingExpression(source)

      return !text && binding.type === "theme" ? createThemeVariableId(binding.value) : source
    })
  }
}
