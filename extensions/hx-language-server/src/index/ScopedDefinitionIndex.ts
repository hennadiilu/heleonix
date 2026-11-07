import { ReferenceType } from "@heleonix/hx-language"
import { DefinitionIndex } from "./DefinitionIndex"
import { IIndexContribution } from "./IIndexContribution"

/**
 * What a package's files can see - components, dictionaries and configs of the package and its dependencies -
 * while questions about usage (who references an entry, which properties a component receives) are answered
 * across the workspace: a package's users are its dependents, outside its own scope.
 */
export class ScopedDefinitionIndex extends DefinitionIndex {
  public constructor(
    visible: readonly IIndexContribution[],
    private readonly workspace: DefinitionIndex,
  ) {
    super(visible)
  }

  public override getTagProperties(tag: string): readonly string[] {
    return this.workspace.getTagProperties(tag)
  }

  public override getEntryReferrers(kind: ReferenceType, name: string, entry: string): readonly string[] {
    return this.workspace.getEntryReferrers(kind, name, entry)
  }

  public override isEntryUsed(kind: ReferenceType, name: string, entry: string): boolean {
    return this.workspace.isEntryUsed(kind, name, entry)
  }

  public override getComponentProperties(component: string): readonly string[] {
    return this.workspace.getComponentProperties(component)
  }

  public override getReferencedEntries(kind: ReferenceType, name: string): readonly string[] {
    return this.workspace.getReferencedEntries(kind, name)
  }

  public override getIncomingProperties(component: string): readonly string[] {
    return this.workspace.getIncomingProperties(component)
  }

  public override getConsumedProperties(component: string): readonly string[] {
    return this.workspace.getConsumedProperties(component)
  }
}
