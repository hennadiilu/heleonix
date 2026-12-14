import { DICTIONARY_ENTRY_SEPARATOR } from "@heleonix/hx-language"
import type { BindingType, FQDictionaryEntryName } from "@heleonix/hx-language"
import type { IBindingValueSource } from "../bindings/IBindingValueSource"
import type { MaybePromise } from "../common/MaybePromise"
import { DictionaryDefinitionLoader } from "./DictionaryDefinitionLoader"
import { HeleonixError } from "../errors/HeleonixError"
import { Errors } from "../errors/Errors"

export class DictionaryBindingValueSource implements IBindingValueSource {
  public readonly type: BindingType = "dictionary"

  public constructor(private readonly loader: DictionaryDefinitionLoader) {}

  // An entry of a dictionary loaded for the dimension is read at once.
  public get(fqEntryName: FQDictionaryEntryName): MaybePromise<string | undefined> {
    const splitIndex = fqEntryName.lastIndexOf(DICTIONARY_ENTRY_SEPARATOR)
    const loaded = this.loader.findLoadedDefinition(fqEntryName.slice(0, splitIndex))

    return loaded ? loaded.entries[fqEntryName.slice(splitIndex + 1)] : this.load(fqEntryName, splitIndex)
  }

  private async load(fqEntryName: FQDictionaryEntryName, splitIndex: number): Promise<string | undefined> {
    const name = fqEntryName.slice(0, splitIndex)

    const definition = await this.loader.loadDefinition(name)

    if (!definition) {
      throw new HeleonixError(Errors.dictionaryDefinitionProviding, name)
    }

    return definition.entries[fqEntryName.slice(splitIndex + 1)]
  }
}
