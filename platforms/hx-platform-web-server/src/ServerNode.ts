export class ServerNode {
  public readonly tag: string

  public readonly attributes = new Map<string, string>()

  public readonly classes = new Set<string>()

  public readonly styles = new Map<string, string>()

  public readonly children: (ServerNode | string)[] = []

  public parent: ServerNode | undefined

  public constructor(tag: string) {
    this.tag = tag
  }
}
