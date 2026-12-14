import type { BindingType } from "@heleonix/hx-language"
import type { IBindingValueSource } from "../bindings/IBindingValueSource"
import type { MaybePromise } from "../common/MaybePromise"
import type { ConfigDefinitionLoader } from "./ConfigDefinitionLoader"
import { CONFIG_ENTRY_SEPARATOR } from "@heleonix/hx-language"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

export class ConfigBindingValueSource implements IBindingValueSource {
  public readonly type: BindingType = "config"

  public constructor(private readonly loader: ConfigDefinitionLoader) {}

  // An entry of a config loaded for the dimension is read at once.
  public get(path: string): MaybePromise<unknown> {
    const splitIndex = path.lastIndexOf(CONFIG_ENTRY_SEPARATOR)
    const loaded = this.loader.findLoadedDefinition(path.slice(0, splitIndex))

    return loaded ? loaded.entries[path.slice(splitIndex + 1)] : this.load(path, splitIndex)
  }

  private async load(path: string, splitIndex: number): Promise<unknown> {
    const name = path.slice(0, splitIndex)

    const definition = await this.loader.loadDefinition(name)

    if (!definition) {
      throw new HeleonixError(Errors.configDefinitionProviding, name)
    }

    return definition.entries[path.slice(splitIndex + 1)]
  }
}
