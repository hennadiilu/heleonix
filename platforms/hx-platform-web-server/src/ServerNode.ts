// A node of the markup a server renders. Most elements carry few attributes,
// classes or style declarations, so each collection is made once first written.
export class ServerNode {
  public readonly tag: string

  public readonly children: (ServerNode | string)[] = []

  public parent: ServerNode | undefined

  // A style element's rules, written one at a time, which stand as its text.
  public rules: string[] | undefined

  // What the platform keeps on the node for itself; a clone carries none.
  public data: unknown = undefined

  private _attributes: Map<string, string> | undefined

  private _classes: Set<string> | undefined

  private _styles: Map<string, string> | undefined

  public constructor(tag: string) {
    this.tag = tag
  }

  public get attributes(): Map<string, string> {
    return (this._attributes ??= new Map())
  }

  public get classes(): Set<string> {
    return (this._classes ??= new Set())
  }

  public get styles(): Map<string, string> {
    return (this._styles ??= new Map())
  }

  // A detached copy of the node and everything inside it.
  public clone(): ServerNode {
    const copy = new ServerNode(this.tag)

    copy._attributes = this._attributes && new Map(this._attributes)
    copy._classes = this._classes && new Set(this._classes)
    copy._styles = this._styles && new Map(this._styles)
    copy.rules = this.rules && [...this.rules]

    for (const child of this.children) {
      if (typeof child === "string") {
        copy.children.push(child)
      } else {
        const childCopy = child.clone()

        childCopy.parent = copy
        copy.children.push(childCopy)
      }
    }

    return copy
  }
}
