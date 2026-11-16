import type { IScheduler, ITheme, IThemeDriver } from "@heleonix/hx-core"
import type { RootElement } from "../elements/RootElement"
import type { StyleSheetElement } from "../elements/StyleSheetElement"
import { composeThemeArtifacts } from "./composeThemeArtifacts"
import { composeThemeVariables } from "./composeThemeVariables"

export class WebThemeDriver<TNode> implements IThemeDriver {
  private artifactSheet: StyleSheetElement | undefined

  private variables = new Set<string>()

  private readonly rootElement: RootElement<TNode>

  private readonly scheduler: IScheduler

  public constructor(rootElement: RootElement<TNode>, scheduler: IScheduler) {
    this.rootElement = rootElement
    this.scheduler = scheduler
  }

  // Written in the commit phase, so a theme lands in the same frame as the
  // styles and properties of the same dimension switch.
  public apply(theme: ITheme): void {
    this.scheduler.scheduleCommit(() => this.write(theme))
  }

  public clear(): void {
    this.artifactSheet = undefined

    this.variables.clear()
  }

  // The theme replaces the previous one: a variable the new theme lacks is
  // unpublished, so a dimension switch leaves nothing of the old theme behind.
  private write(theme: ITheme): void {
    const variables = composeThemeVariables(theme.variables)

    for (const property of this.variables) {
      if (!variables.has(property)) {
        this.rootElement.unpublishVariable(property)
      }
    }

    this.variables = new Set(variables.keys())

    for (const [property, value] of variables) {
      this.rootElement.publishVariable(property, value)
    }

    this.artifactSheet ??= this.rootElement.createSheet()

    this.artifactSheet.textContent = composeThemeArtifacts(theme)
  }
}
