import { ReferenceType } from "@heleonix/hx-language"
import { DefinitionIndex } from "./DefinitionIndex"
import { IIndexContribution } from "./IIndexContribution"

/**
 * What a package's files can see - dictionaries and configs of the package and its dependencies - while questions
 * about usage (who references an entry) are answered across the workspace: a package's users are its dependents,
 * outside its own scope.
 */
export class ScopedDefinitionIndex extends DefinitionIndex {
  public constructor(
    visible: readonly IIndexContribution[],
    private readonly workspace: DefinitionIndex,
  ) {
    super(visible)
  }

  public override getEntryReferrers(kind: ReferenceType, name: string, entry: string): readonly string[] {
    return this.workspace.getEntryReferrers(kind, name, entry)
  }

  public override isEntryUsed(kind: ReferenceType, name: string, entry: string): boolean {
    return this.workspace.isEntryUsed(kind, name, entry)
  }

  public override getReferencedEntries(kind: ReferenceType, name: string): readonly string[] {
    return this.workspace.getReferencedEntries(kind, name)
  }

  public override resolveControlChain(starts: Iterable<string>, segments: readonly string[]): Set<string> {
    return this.workspace.resolveControlChain(starts, segments)
  }
}
